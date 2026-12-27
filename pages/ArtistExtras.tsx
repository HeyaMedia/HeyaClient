// What the metadata service knows about an artist beyond their releases: who is
// or was in a band, the bands a person plays in, and their official videos.
// The server asks on first use, so these arrive after the page.
import { readPending } from "../api/pending";
import { cleanup, signal, Text, untracked, View } from "nsh";
import { t } from "../i18n";
import { hydrate } from "../api/catalog";
import { request, type Schema, sessionVersion } from "../api/client";
import { ArtView, Circle, Tap } from "../components/Controls";
import { ClipCard, initials, Section } from "../components/Details";
import { Rail } from "../components/Layout";
import type { Artist } from "../model";
import { openTitle, react, reactions } from "../store";
import {
  cardWidth,
  center,
  compact,
  curve,
  ink,
  roomWidth,
  rounding,
  row,
  slab,
  type,
} from "../theme";

type BandArtist = Schema["BandArtist"];

/** Reads an answer that the server may still be waiting for. */
function useAnswer<T extends { state: string }>(read: () => Promise<T>) {
  const answer = signal<T | undefined>(undefined);
  const version = untracked(sessionVersion);
  // The page is complete without it.
  cleanup(untracked(() =>
    readPending(read, (next) => {
      if (next.state !== "pending" && version === untracked(sessionVersion)) {
        answer.set(next);
      }
    })
  ));
  return answer;
}

const years = (a: BandArtist) => {
  const from = a.began?.slice(0, 4);
  const to = a.ended?.slice(0, 4);
  if (a.current) return from ? t("Since {from}", { from }) : "";
  if (from && to) return from === to ? from : from + "–" + to;
  return to ? t("Until {to}", { to }) : from ? t("From {from}", { from }) : "";
};

/** The members of a band, or the bands of a person. */
export function Band(p: { id: string }) {
  const band = useAnswer(() =>
    request("GET", "/v1/music/artists/{id}/members", { path: { id: p.id } })
  );
  const owned = signal<Artist[]>([]);
  const members = () => band()?.members ?? [];
  const groups = () => band()?.groups ?? [];
  async function open(id: string) {
    const known = untracked(owned).find((a) => a.id === id);
    const found = known ??
      (await hydrate([id])).titlesOn("results").find((item): item is Artist =>
        item.kind === "artist"
      );
    if (!found) return;
    owned.update((all) => [...all, found]);
    openTitle(found);
  }
  const current = () => members().filter((m) => m.current !== false);
  const past = () => members().filter((m) => m.current === false);
  return (
    <>
      <People title={t("Members")} people={current()} open={open} />
      <People title={t("Past members")} people={past()} open={open} />
      <People title={t("Member of")} people={groups()} open={open} />
    </>
  );
}

function People(
  p: { title: string; people: BandArtist[]; open: (id: string) => Promise<void> },
) {
  return (
    <>
      {p.people.length
        ? (
          <Section mono title={p.title} count={p.people.length}>
            <View style={[row, { flexWrap: "wrap", gap: 10 }]}>
              <Each of={p.people} key={(person) => person.id}>
                {(person) => <Person person={person()} open={p.open} />}
              </Each>
            </View>
          </Section>
        )
        : null}
    </>
  );
}

function Person(p: { person: BandArtist; open: (id: string) => Promise<void> }) {
  const note = () =>
    [p.person.instruments.slice(0, 3).join(", "), years(p.person)].filter(Boolean).join("  ·  ");
  const body = () => (
    <>
      <View
        style={[center, {
          width: 44,
          height: 44,
          borderRadius: 22,
          borderCurve: curve(),
          overflow: "hidden",
          backgroundColor: ink.raised,
        }]}
      >
        {p.person.owned
          ? <ArtView src={`/v1/items/${p.person.owned}/artwork/portrait?w=320`} />
          : (
            <Text style={[type.label, { fontSize: 14, color: ink.muted }]}>
              {initials(p.person.name)}
            </Text>
          )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{p.person.name}</Text>
        {note()
          ? <Text style={[type.meta, { fontSize: 12, numberOfLines: 2 }]}>{note()}</Text>
          : null}
      </View>
    </>
  );
  const card = [row, {
    width: compact() ? "100%" as const : 268,
    gap: 12,
    padding: 10,
    ...rounding.card,
    backgroundColor: ink.surface,
    ...slab(),
  }];
  return (
    <>
      {p.person.owned
        ? (
          <Tap
            id={"member-" + p.person.id}
            label={t("Open {name}", { name: p.person.name })}
            press={() => void p.open(p.person.owned!).catch(() => {})}
            style={card}
          >
            {body()}
          </Tap>
        )
        : (
          <View
            accessible
            accessibilityLabel={[p.person.name, note()].filter(Boolean).join(", ")}
            style={card}
          >
            {body()}
          </View>
        )}
    </>
  );
}

/** Official videos, which open on YouTube as trailers do. */
export function MusicVideos(p: { id: string }) {
  const answer = useAnswer(() =>
    request("GET", "/v1/music/artists/{id}/videos", { path: { id: p.id } })
  );
  const videos = () => answer()?.videos ?? [];
  return (
    <>
      {videos().length
        ? (
          <View style={{ marginTop: -20 }}>
            <Rail
              id="music-videos"
              title={t("Music videos")}
              note={String(videos().length)}
              items={videos()}
              itemWidth={Math.max(210, cardWidth(roomWidth()) * 1.4)}
              keyOf={(v) => v.id}
              cell={(v) => <ClipCard clip={v} />}
            />
          </View>
        )
        : null}
    </>
  );
}

/** Thumbs for a whole artist or album: what mixes and radio pick from. */
export function Rate(p: { id: string; what: "artist" | "album" }) {
  const thumb = (value: 1 | -1) => {
    const on = () => reactions()[p.id] === value;
    return (
      <Circle
        filled
        id={(value > 0 ? "like-" : "dislike-") + p.what}
        icon={value > 0 ? "thumbUp" : "thumbDown"}
        selected={on()}
        color={on() ? ink.accent : undefined}
        label={value > 0
          ? on()
            ? t("Remove like")
            : p.what === "artist"
            ? t("Play more from this artist in mixes")
            : t("Play more from this album in mixes")
          : on()
          ? t("Allow in mixes and radio again")
          : p.what === "artist"
          ? t("Keep this artist out of mixes and radio")
          : t("Keep this album out of mixes and radio")}
        press={() => react(p.id, value)}
      />
    );
  };
  return (
    <>
      <>
        {thumb(1)}
        {thumb(-1)}
      </>
    </>
  );
}
