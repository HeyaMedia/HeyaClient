import { ranges } from "../library";
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { capitals, inside, plural, t, tx } from "../i18n";
import { type Schema, sessionVersion } from "../api/client";
import { serverDetail } from "../api/library";
import type { Playable } from "../library";
import { openSection, trackId } from "../store";
import { compact, curve, ink, row, type } from "../theme";
import { Button, Tap } from "./Controls";
import { Section } from "./Details";

export type MusicDetail = Schema["MusicDetail"];
export type Contributor = Schema["Contributor"];
export type MusicRole = Schema["MusicRole"];

/** Each role by its name for one person and for several, in the order a sleeve prints them. */
export const roles = (): Record<MusicRole, [one: string, many: string]> => ({
  composer: [t("Composer"), t("Composers")],
  lyricist: [t("Lyricist"), t("Lyricists")],
  conductor: [t("Conductor"), t("Conductors")],
  orchestra: [t("Orchestra"), t("Orchestras")],
  ensemble: [t("Ensemble"), t("Ensembles")],
  performer: [t("Performer"), t("Performers")],
  featured: [
    tx("an artist on the song of another", "Guest"),
    tx("artists on the song of another", "Guests"),
  ],
  arranger: [t("Arranger"), t("Arrangers")],
  remixer: [t("Remixer"), t("Remixers")],
  producer: [t("Producer"), t("Producers")],
  engineer: [t("Engineer"), t("Engineers")],
  mixer: [t("Mixer"), t("Mixers")],
  other: [t("Other credit"), t("Other credits")],
});
export const roleOrder: readonly MusicRole[] = [
  "composer",
  "lyricist",
  "conductor",
  "orchestra",
  "ensemble",
  "performer",
  "featured",
  "arranger",
  "remixer",
  "producer",
  "engineer",
  "mixer",
  "other",
];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A tag often names several people in one text. The catalog's own list replaces it. */
const listed = (credits: Contributor[]) =>
  credits.filter((c) =>
    c.source !== "local" || !credits.some((x) => x.source !== "local" && x.role === c.role)
  );

/** The address of a contributor's page. A person without a MusicBrainz ID goes by name. */
const personKey = (c: { mbid?: string | null; name: string }) =>
  c.mbid ? "mbid:" + c.mbid : "name:" + c.name.trim().toLowerCase();
export const personArea = (key: string) => "person/" + encodeURIComponent(key);

/** An album's printed credits and works. Undefined until they load, or if they cannot. */
export function useMusicDetail(id: string) {
  const music = signal<MusicDetail>();
  effect(() => {
    const version = sessionVersion();
    let live = true;
    void serverDetail(id).then((detail) => {
      if (live && version === untracked(sessionVersion)) music.set(detail.music ?? undefined);
    }, () => {/* The page stands without its credits. */});
    return () => {
      live = false;
    };
  });
  return music;
}

interface Person {
  key: string;
  name: string;
  note: string;
}
export interface RoleCredits {
  role: MusicRole;
  people: Person[];
}

/** People by role. Those not on every track say which; the album's own artist is left out as performer. */
export function creditsByRole(music: MusicDetail, tracks: string[], artist: string): RoleCredits[] {
  const found = new Map<
    MusicRole,
    Map<string, { name: string; numbers: Set<number>; instruments: Set<string> }>
  >();
  const add = (credit: Contributor, numbers: number[]) => {
    if (credit.role === "performer" && same(credit.name, artist)) return;
    const people = found.get(credit.role) ?? new Map();
    found.set(credit.role, people);
    const key = personKey(credit);
    const person = people.get(key) ??
      { name: credit.name, numbers: new Set<number>(), instruments: new Set<string>() };
    people.set(key, person);
    for (const n of numbers) person.numbers.add(n);
    if (credit.instrument) person.instruments.add(credit.instrument);
  };
  const every = tracks.map((_, i) => i + 1);
  for (const credit of listed(music.credits)) add(credit, every);
  tracks.forEach((id, i) => {
    for (const credit of listed(music.tracks[id]?.credits ?? [])) add(credit, [i + 1]);
  });
  return roleOrder.flatMap((role) => {
    const people = found.get(role);
    if (!people) return [];
    return [{
      role,
      people: [...people].map(([key, person]) => ({
        key,
        name: person.name,
        note: [
          [...person.instruments].join(", "),
          person.numbers.size && person.numbers.size < tracks.length
            ? plural(person.numbers.size, "track {ranges}", "tracks {ranges}", {
              ranges: ranges([...person.numbers]),
            })
            : "",
        ].filter(Boolean).join(" · "),
      })),
    }];
  });
}

/** What an album's rows show beside each title, and the headings between them. */
export function trackNotes(music: MusicDetail, tracks: string[], artist: string) {
  const all = Object.values(music.tracks);
  // A work heads its movements where at least two follow each other, as in classical music. The
  // catalog links a work to most pop songs too, and two recordings of one song are no movements.
  const parts = new Set<string>();
  for (let from = 0; from < tracks.length;) {
    const at = (i: number) => music.tracks[tracks[i]]?.works[0];
    const title = at(from)?.title;
    let to = from + 1;
    while (title && to < tracks.length && at(to)?.title === title) to++;
    const run = tracks.slice(from, to);
    const movements = new Set(
      run.map((_, i) => at(from + i)).map((w) => w?.movement || w?.number).filter(Boolean),
    );
    if (movements.size > 1) run.forEach((id) => parts.add(id));
    from = to;
  }
  // Pop songs name their writers in Credits only; a classical row needs its composer.
  const classical = parts.size > 0 ||
    [...music.credits, ...all.flatMap((item) => item.credits)].some((c) =>
      c.role === "conductor" || c.role === "orchestra"
    );
  const names = (credits: Contributor[], wanted: MusicRole[]) =>
    credits.filter((c) => wanted.includes(c.role) && !same(c.name, artist)).map((c) => c.name);
  const notes: Record<string, string> = {};
  const headings: Record<string, string> = {};
  let work = "";
  let disc = "";
  // The piece after a work gets its own heading, or it would stand below the work's.
  let before = "";
  for (const id of tracks) {
    const track = music.tracks[id];
    const credits = listed(track?.credits ?? []);
    // A singer or player from the catalog belongs in Credits; one from the tags is the artist.
    const people = names(
      classical ? credits : credits.filter((c) => c.role === "featured" || c.source === "local"),
      ["performer", "featured"],
    );
    if (classical) people.unshift(...names(credits, ["composer"]));
    notes[id] = [...new Set(people)].join(", ");
    const part = track?.disc_subtitle ?? "";
    const title = parts.has(id) || parts.has(before) ? track?.works[0]?.title ?? "" : "";
    const heading = [part !== disc ? part : "", title !== work ? title : ""]
      .filter(Boolean).join("  ·  ");
    if (heading) headings[id] = heading;
    disc = part;
    work = title;
    before = id;
  }
  return { notes, headings };
}

const shownPeople = 12;

export function AlbumCredits(p: { music: MusicDetail; tracks: Playable[]; artist: string }) {
  const groups = computed(() => creditsByRole(p.music, p.tracks.map(trackId), p.artist));
  const open = signal<Partial<Record<MusicRole, boolean>>>({});
  const some = computed(() => groups().length > 0);
  return some()
    ? (
      <Section mono title={t("Credits")}>
        <View testID="album-credits" style={{ gap: 14 }}>
          <Each of={groups()} key={(g) => g.role}>
            {(group) => {
              const role = untracked(group).role;
              const people = () =>
                open()[role] ? group().people : group().people.slice(0, shownPeople);
              const more = computed(() => group().people.length > shownPeople && !open()[role]);
              return (
                <View
                  style={compact() ? { gap: 4 } : [row, { gap: 14, alignItems: "flex-start" }]}
                >
                  <Text style={[type.mono, { width: 128, paddingTop: compact() ? 0 : 9 }]}>
                    {capitals(roles()[role][group().people.length > 1 ? 1 : 0])}
                  </Text>
                  <View
                    style={[row, { flex: compact() ? undefined : 1, flexWrap: "wrap", gap: 4 }]}
                  >
                    <Each of={people()} key={(person) => person.key}>
                      {(person) => (
                        <Tap
                          id={"credit-" + role + "-" + person().key}
                          label={person().name + ", " + inside(roles()[role][0]) +
                            (person().note ? ", " + person().note : "")}
                          press={() => openSection("Music", personArea(person().key))}
                          hover={{ backgroundColor: ink.hover }}
                          style={[row, {
                            minHeight: 34,
                            gap: 7,
                            paddingHorizontal: 9,
                            marginLeft: -9,
                            marginRight: 9,
                            borderRadius: 8,
                            borderCurve: curve(),
                          }]}
                        >
                          <Text style={[type.label, { color: ink.text, flexShrink: 1 }]}>
                            {person().name}
                          </Text>
                          {person().note ? <Text style={type.meta}>{person().note}</Text> : null}
                        </Tap>
                      )}
                    </Each>
                    {more()
                      ? (
                        <Button
                          small
                          quiet
                          id={"credits-more-" + role}
                          label={t("Show all {people}", { people: group().people.length })}
                          press={() => open.update((all) => ({ ...all, [role]: true }))}
                        />
                      )
                      : null}
                  </View>
                </View>
              );
            }}
          </Each>
        </View>
      </Section>
    )
    : null;
}
