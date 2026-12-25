// The artist page's releases as grids, and the artists who are like this one.
import { computed, effect, signal, Text, untracked, View, type ViewRef } from "nsh";
import { hydrate } from "../../api/catalog";
import { fixtures, sessionVersion } from "../../api/client";
import { similar } from "../../api/music";
import { ArtistActions, lift, motion } from "../../components/Cards";
import { ArtView, Button, Tap } from "../../components/Controls";
import { initials, Section } from "../../components/Details";
import { FilterBar, FoldButton, isFolded, Rail } from "../../components/Layout";
import type { Album, Artist } from "../../model";
import { current, openTitle } from "../../store";
import {
  center,
  columns,
  compact,
  fill,
  gap,
  ink,
  inset,
  mainWidth,
  tileWidth,
  type,
} from "../../theme";
import { AlbumCard } from "../Music";

const firstRows = 3;
const batch = 40;
/** An artist's releases of one kind. A long list starts with three rows. */
export function ReleaseGrid(p: {
  id: string;
  title: string;
  items: { artist: Artist; album: Album }[];
}) {
  const page = untracked(current);
  const key = "all-" + untracked(() => p.id);
  const room = () => mainWidth() - inset() * 2;
  const across = computed(() => compact() ? 2 : columns(room(), 186));
  const start = () => across() * firstRows;
  // Whoever opens an album and comes back finds the same rows.
  const drawn = signal(page.offsets[key] ?? 0);
  const all = computed(() => drawn() > 0);
  const shown = computed(() => p.items.slice(0, Math.max(start(), drawn())));
  const long = computed(() => p.items.length > start());
  // Hundreds of covers come in parts, so the page answers meanwhile.
  function grow() {
    const next = Math.min(p.items.length, Math.max(start(), untracked(drawn)) + batch);
    drawn.set(next);
    page.offsets[key] = p.items.length;
    if (next < p.items.length) setTimeout(() => untracked(all) && grow(), 30);
  }
  function toggle() {
    if (!untracked(all)) return grow();
    drawn.set(0);
    delete page.offsets[key];
  }
  const open = computed(() => !isFolded(p.id));
  return (
    <Section
      mono
      title={p.title}
      count={p.items.length}
      extra={<FoldButton id={p.id} title={p.title} />}
    >
      {open()
        ? (
          <View style={{ gap: 14 }}>
            <View
              testID={p.id}
              style={{ flexDirection: "row", flexWrap: "wrap", gap: gap() }}
            >
              <Each of={shown()} key={(t) => t.album.id}>
                {(t) => (
                  <View style={{ width: tileWidth(room(), across()) }}>
                    <AlbumCard album={t().album} artist={t().artist} />
                  </View>
                )}
              </Each>
            </View>
            {long()
              ? (
                <View style={{ alignItems: "flex-start" }}>
                  <Button
                    small
                    quiet
                    id={p.id + "-all"}
                    label={all() ? "Show fewer" : "Show all " + p.items.length}
                    press={toggle}
                  />
                </View>
              )
              : null}
          </View>
        )
        : <View />}
    </Section>
  );
}

const views = ["Mix", "By sound", "By listeners"];
interface Like {
  artist: Artist;
  sound: boolean;
  listeners: boolean;
}
/** Artists of the library who are like this one: by the sound of their songs,
 * and by what the metadata services know from listeners. */
export function SimilarArtists(p: { artist: Artist; library?: Artist[] }) {
  const sound = signal<string[]>([]);
  const found = signal(new Map<string, Artist>());
  const picked = signal("");
  // The services can name one artist of the library twice.
  const listeners = computed(() => [
    ...new Set((p.artist.similar ?? []).flatMap((a) => a.owned ?? [])),
  ]);
  const asked = new Set<string>();
  async function fetch(ids: string[]) {
    const version = sessionVersion();
    const missing = ids.filter((id) => !asked.has(id)).slice(0, 100);
    if (!missing.length) return;
    for (const id of missing) asked.add(id);
    const titles = (await hydrate(missing)).titlesOn("results");
    if (version !== sessionVersion()) return;
    found.update((known) =>
      new Map([
        ...known,
        ...titles.flatMap((t) => t.kind === "artist" ? [[t.id, t] as const] : []),
      ])
    );
  }
  if (untracked(fixtures)) {
    found.set(new Map(untracked(() => p.library ?? []).map((a) => [a.id, a])));
  } else {
    void similar(untracked(() => p.artist.id))
      .then((matches) => sound.set(matches.map((match) => match.id)))
      .catch(() => {});
    // What listeners know can arrive after the page has opened from a card.
    effect(() => {
      const ids = [...sound(), ...listeners()];
      untracked(() => void fetch(ids).catch(() => {}));
    });
  }
  const like = (ids: string[]): Like[] =>
    ids.flatMap((id) => {
      const artist = found().get(id);
      return artist && id !== p.artist.id
        ? [{ artist, sound: sound().includes(id), listeners: listeners().includes(id) }]
        : [];
    });
  const heard = computed(() => like(sound()));
  const liked = computed(() => like(listeners()));
  const mix = computed(() => {
    const both = heard().filter((a) => a.listeners);
    const rest = [heard().filter((a) => !a.listeners), liked().filter((a) => !a.sound)];
    const turns = Array.from(
      { length: Math.max(rest[0].length, rest[1].length) },
      (_, i) => [rest[0][i], rest[1][i]],
    );
    return [...both, ...turns.flat().filter((a) => !!a)];
  });
  // One source alone needs no choice.
  const choice = computed(() => heard().length > 0 && liked().length > 0);
  const view = () => choice() && views.includes(picked()) ? picked() : views[0];
  const shown = computed(() =>
    view() === views[1] ? heard() : view() === views[2] ? liked() : mix()
  );
  const any = computed(() => mix().length > 0);
  return (
    <View>
      {any()
        ? (
          <View style={{ marginTop: -20 }}>
            <Rail
              mono
              foldable
              id="similar"
              title="Similar artists"
              note={choice() ? undefined : heard().length ? "by sound" : "by listeners"}
              extra={choice()
                ? <FilterBar items={views} active={view()} choose={(v) => picked.set(v)} />
                : undefined}
              items={shown()}
              itemWidth={compact() ? 112 : 136}
              keyOf={(a) => a.artist.id}
              cell={(a) => <Face like={a} source={view() === views[0] && choice()} />}
            />
          </View>
        )
        : null}
    </View>
  );
}

function Face(p: { like: Like; source: boolean }) {
  let main: ViewRef | undefined;
  const artist = p.like.artist;
  return (
    <ArtistActions
      artist={artist}
      refocus={() => main?.focus()}
      trigger={
        <Tap
          id={"similar-" + artist.id}
          label={artist.title}
          press={() => openTitle(artist)}
          node={(node) => {
            main = node;
          }}
          hover={lift()}
          style={motion}
        >
          <View style={{ gap: 10, alignItems: "center" }}>
            <View
              style={[center, {
                width: "100%",
                aspectRatio: 1,
                borderRadius: 500,
                overflow: "hidden",
              }]}
            >
              {artist.portrait
                ? <ArtView src={artist.portrait} />
                : (
                  <View style={[fill, center, { backgroundColor: ink.raised }]}>
                    <Text style={[type.section, { color: ink.muted }]}>
                      {initials(artist.title)}
                    </Text>
                  </View>
                )}
            </View>
            <View style={{ gap: 3, alignItems: "center" }}>
              <Text style={[type.title, { fontSize: 14, numberOfLines: 1, textAlign: "center" }]}>
                {artist.title}
              </Text>
              {p.source
                ? (
                  <Text style={[type.meta, { fontSize: 12 }]}>
                    {p.like.sound
                      ? p.like.listeners ? "Sound and listeners" : "Sound"
                      : "Listeners"}
                  </Text>
                )
                : null}
            </View>
          </View>
        </Tap>
      }
    />
  );
}
