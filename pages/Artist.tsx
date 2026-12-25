import { playFrom, seedRadio, working } from "../components/PlayFrom";
import { count as digits } from "./admin/format";
import { ItemMenu } from "./admin/ItemMenu";
import { computed, signal, Text, untracked, View, type ViewRef } from "nsh";
import {
  albumQueue,
  count,
  longDate,
  minutes,
  type Playable,
  shortDate,
  trackQuality,
} from "../library";
import type { Album, Artist, ArtistRef, Rating } from "../model";
import { artists, hydrate, resolve } from "../api/catalog";
import { describe, failure, fixtures, sessionVersion } from "../api/client";
import {
  type ArtistCatalog,
  artistCatalog,
  type ArtistCredit,
  artistCredits,
  similar,
  type SonicMatch,
} from "../api/music";
import {
  current,
  isLovedAlbum,
  isLovedArtist,
  openAlbum,
  openSection,
  openTitle,
  queueSourceForPage,
  saved,
  selectFilter,
  start,
  toggleLovedAlbum,
  toggleLovedArtist,
  trackId,
} from "../store";
import {
  cardWidth,
  center,
  compact,
  fill,
  gap,
  headline,
  ink,
  inset,
  low,
  mainWidth,
  radius,
  row,
  type,
} from "../theme";
import { ArtView, Button, Circle, Tap } from "../components/Controls";
import { Enlarge } from "../components/Enlarge";
import { type Cell, initials, Ledger, LinkChip, Section } from "../components/Details";
import { type AlbumEdition, editionKey, Editions, editionTracks } from "../components/Editions";
import { FilterBar, Rail } from "../components/Layout";
import { CollapsingPage } from "../components/Hero";
import { Path, PathBar, type PathPart } from "../components/Path";
import { AlbumCredits, trackNotes, useMusicDetail } from "../components/MusicCredits";
import { notify } from "../components/Toast";
import { printedNumbers, TrackRow, Tracks } from "../components/Tracks";
import {
  Action,
  addNext,
  addSongs,
  addToQueue,
  ArtistActions,
  lift,
  motion,
  PlaylistActions,
  tell,
  toggleList,
} from "../components/Cards";
import {
  artistQueue,
  artistSongs,
  Frame,
  ReleaseRail,
  releasesOf,
  serverShuffle,
  shuffle,
  tracksIn,
} from "./Music";
import { Band, MusicVideos, Rate } from "./ArtistExtras";
import { Retry } from "../components/Retry";

const fiveStar = (r: Rating) => r.value.toFixed(1) + " / 5";
const tracksOf = (a: Artist) => a.albums.flatMap((album) => albumQueue(a, album));
const runtime = (items: Playable[]) =>
  minutes(Math.round(items.reduce((s, t) => s + t.duration, 0) / 60));

// Popular songs from the metadata service, limited to the ones you own.
function popular(a: Artist) {
  const owned = tracksOf(a);
  const picks = (a.popular ?? []).flatMap((name) => {
    const hit = owned.find((t) => t.title.toLowerCase() === name.toLowerCase());
    return hit ? [hit] : [];
  });
  return (picks.length >= 3 ? picks : owned).slice(0, 5);
}

function popularFirst(a: Artist) {
  const first = popular(a);
  return [...first, ...tracksOf(a).filter((t) => !first.some((f) => f.id === t.id))];
}

// The artist's popular songs and releases, matched to the library, with the
// owned ones ready to play or open.
function useCatalog(id: string) {
  const catalog = signal<ArtistCatalog | null>(null);
  const songs = signal(new Map<string, Playable>());
  const albums = signal(new Map<string, { artist: Artist; album: Album }>());
  async function load() {
    const version = sessionVersion();
    const page = await artistCatalog(id);
    const tracks = [
      ...page.top_tracks.flatMap((t) => t.track_id ?? []),
      ...page.played.map((t) => t.track_id),
    ];
    const releases = page.discography.flatMap((g) => g.items.flatMap((r) => r.album_id ?? []));
    const ids = [...new Set([...tracks, ...releases])];
    for (let at = 0; at < ids.length; at += 100) {
      const model = await hydrate(ids.slice(at, at + 100));
      if (version !== sessionVersion()) return;
      songs.update((m) =>
        new Map([
          ...m,
          ...model.tracksOn("results").map((t) => [t.serverAudio!.id, t] as const),
        ])
      );
      albums.update((m) =>
        new Map([...m, ...model.albumsOn("results").map((a) => [a.album.id, a] as const)])
      );
    }
    if (version === sessionVersion()) catalog.set(page);
  }
  // The page is complete without it: a server without the route shows none.
  if (!untracked(fixtures)) untracked(() => void load().catch(() => {}));
  const known = (ids: (string | null | undefined)[]) =>
    [...new Set(ids)].flatMap((id) => (id ? songs().get(id) : undefined) ?? []);
  const chart = computed(() => known((catalog()?.top_tracks ?? []).map((t) => t.track_id)));
  const played = computed(() => known((catalog()?.played ?? []).map((t) => t.track_id)));
  return { catalog, songs, albums, chart, played };
}

const songViews = ["Popular", "Your most played"];
/** Popular songs in the chart's order, and what this listener plays most. */
function TopSongs(p: { artist: Artist; from: ReturnType<typeof useCatalog> }) {
  const { chart, played } = p.from;
  const plays = (id?: string) =>
    p.from.catalog()?.played.find((t) => t.track_id === id)?.plays ?? 0;
  const picked = signal("");
  const views = computed(() => songViews.filter((_, i) => (i ? played() : chart()).length > 0));
  const view = () => views().includes(picked()) ? picked() : views()[0];
  const all = signal(false);
  const songs = () => view() === songViews[1] ? played() : chart();
  const shown = () => songs().slice(0, all() ? 20 : 5);
  const some = computed(() => views().length > 0);
  return (
    <>
      {some()
        ? (
          <Section
            mono
            title={view() === songViews[1] ? "Your most played" : "Popular songs"}
            note={view() === songViews[1] ? "by your plays" : "in your library"}
          >
            <View style={{ gap: 6 }}>
              {views().length > 1
                ? (
                  <View style={{ marginHorizontal: -5 }}>
                    <FilterBar items={views()} active={view()} choose={(v) => picked.set(v)} />
                  </View>
                )
                : null}
              <View>
                <Each of={shown()} key={(t) => t.id}>
                  {(t, i) => (
                    <TrackRow
                      number={i() + 1}
                      item={t()}
                      showArt
                      columns
                      quality
                      note={view() === songViews[1]
                        ? count(plays(t().serverAudio?.id)) +
                          (plays(t().serverAudio?.id) === 1 ? " play" : " plays")
                        : undefined}
                      press={() =>
                        start(songs(), i(), true, {
                          source: queueSourceForPage(p.artist.title),
                        })}
                    />
                  )}
                </Each>
              </View>
              {songs().length > 5
                ? (
                  <View style={{ alignItems: "flex-start" }}>
                    <Button
                      small
                      quiet
                      id="more-top-songs"
                      label={all() ? "Show fewer" : "Show all " + Math.min(20, songs().length)}
                      press={() => all.update((v) => !v)}
                    />
                  </View>
                )
                : null}
            </View>
          </Section>
        )
        : null}
    </>
  );
}

function Similar(p: { item: ArtistRef; library?: Artist[] }) {
  const owned = p.item.owned
    ? (p.library ?? artists()).find((a) => a.id === p.item.owned)
    : undefined;
  const face = (
    <View style={{ gap: 10, alignItems: "center" }}>
      <View
        style={[center, { width: "100%", aspectRatio: 1, borderRadius: 500, overflow: "hidden" }]}
      >
        {(owned?.portrait ?? p.item.photo)
          ? <ArtView src={owned?.portrait ?? p.item.photo} />
          : (
            <View style={[fill, center, { backgroundColor: ink.raised }]}>
              <Text style={[type.section, { color: ink.muted }]}>{initials(p.item.name)}</Text>
            </View>
          )}
      </View>
      <View style={{ gap: 3, alignItems: "center" }}>
        <Text style={[type.title, { fontSize: 14, numberOfLines: 1, textAlign: "center" }]}>
          {p.item.name}
        </Text>
        <Text style={[type.meta, { fontSize: 12 }]}>
          {owned ? "In your library" : "Not in library"}
        </Text>
      </View>
    </View>
  );
  let main: ViewRef | undefined;
  return owned
    ? (
      <ArtistActions
        artist={owned}
        refocus={() => main?.focus()}
        trigger={
          <Tap
            id={"similar-" + p.item.id}
            label={p.item.name}
            press={() => openTitle(owned)}
            node={(node) => {
              main = node;
            }}
            hover={lift()}
            style={motion}
          >
            {face}
          </Tap>
        }
      />
    )
    : (
      <View
        accessible
        accessibilityLabel={p.item.name + ", not in your library"}
        style={{ opacity: 0.62 }}
      >
        {face}
      </View>
    );
}

// Catalog credits and sampled sound are independent evidence. A missing
// analysis must not hide guests on an album or make names into links.
function Connections(p: { id: string; name?: string; album?: boolean }) {
  const credits = signal<ArtistCredit[]>([]);
  const neighbors = signal<SonicMatch[]>([]);
  // An album's sound neighbours are albums; their cards come from the catalog.
  const albums = signal<{ artist: Artist; album: Album }[]>([]);
  const owned = signal<Artist[]>([]);
  const problem = signal("");
  const loading = signal(false);
  async function load() {
    const version = sessionVersion();
    const id = p.id;
    const current = () => version === sessionVersion() && id === p.id;
    loading.set(true);
    problem.set("");
    try {
      const [people, sound] = await Promise.all([
        p.album ? [] : artistCredits(id).catch((e) => {
          if (current()) problem.set(describe(e));
          return [] as ArtistCredit[];
        }),
        similar(id).catch((e) => {
          if (current() && failure(e).status !== 404) problem.set(describe(e));
          return [] as SonicMatch[];
        }),
      ]);
      if (!current()) return;
      const ids = [...new Set([...people, ...(p.album ? [] : sound)].map((item) => item.id))];
      const artists = ids.length
        ? (await hydrate(ids)).titlesOn("results").filter((t): t is Artist => t.kind === "artist")
        : [];
      if (!current()) return;
      owned.set(artists);
      // The same artist can be in two libraries. That is no collaboration.
      const self = p.name?.toLowerCase();
      credits.set(
        people.filter((item) =>
          artists.some((a) => a.id === item.id) && item.title.toLowerCase() !== self
        ),
      );
      neighbors.set(sound.slice(0, 12));
      if (p.album && sound.length) {
        const found = (await hydrate(sound.slice(0, 12).map((item) => item.id))).albumsOn(
          "results",
        );
        if (current()) albums.set(found);
      }
    } catch (e) {
      if (current()) problem.set(describe(e));
    } finally {
      if (current()) loading.set(false);
    }
  }
  untracked(() => void load());
  return (
    <>
      {!p.album && credits().length
        ? (
          <Section mono title="Credited together">
            <View style={{ gap: 8 }}>
              <Each of={credits()} key={(credit) => credit.id}>
                {(credit) => (
                  <View style={[row, { flexWrap: "wrap", gap: 8 }]}>
                    <Button
                      small
                      quiet
                      icon="user"
                      label={credit().title}
                      press={() => {
                        const artist = owned().find((a) => a.id === credit().id);
                        if (artist) openTitle(artist);
                      }}
                    />
                    <Text style={type.meta}>
                      {credit().role + " · " + credit().album}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </Section>
        )
        : null}
      {/* Sound neighbours show as artwork rails, as Hibiki shows them. */}
      {p.album && albums().length > 0
        ? (
          <View style={{ marginTop: -20 }}>
            <ReleaseRail
              name="Albums with a similar sound"
              note="by sound"
              items={albums()}
              available={mainWidth()}
            />
          </View>
        )
        : null}
      {!p.album && neighbors().length > 0
        ? (
          <View style={{ marginTop: -20 }}>
            <Rail
              mono
              id="similar-sound"
              title="Artists with a similar sound"
              note="by sound"
              items={neighbors()}
              keyOf={(n) => n.id}
              itemWidth={compact() ? 112 : 136}
              cell={(n) => {
                const artist = owned().find((a) => a.id === n.id);
                return (
                  <Similar
                    item={{ id: n.id, name: n.title, owned: artist?.id, photo: artist?.portrait }}
                    library={owned()}
                  />
                );
              }}
            />
          </View>
        )
        : null}
      {loading() || problem()
        ? (
          <View style={[row, { paddingHorizontal: inset(), gap: 8 }]}>
            <Text style={[type.meta, { flex: 1 }]}>
              {loading() ? "Finding related music…" : problem()}
            </Text>
            {!loading() ? <Retry small label="Retry" press={() => void load()} /> : null}
          </View>
        )
        : null}
    </>
  );
}

function Discography(p: { artist: Artist; from: ReturnType<typeof useCatalog> }) {
  const page = untracked(current);
  // The matched list names a release once; the catalogue can have one per store.
  const matched = (name: string) =>
    p.from.catalog()?.discography.find((g) => g.type === name)?.items;
  const groups = (p.artist.discography ?? []).filter((g) => g.items.length);
  const mine = (id: string) => {
    for (const g of p.from.catalog()?.discography ?? []) {
      const album = g.items.find((r) => r.id === id)?.album_id;
      if (album) return p.from.albums().get(album);
    }
  };
  const have = () => releases().filter((r) => mine(r.id)).length;
  const names = groups.map((g) => g.type);
  const chosen = () => names.includes(page.filter) ? page.filter : names[0];
  const group = () => groups.find((g) => g.type === chosen())!;
  const releases = computed(() =>
    (matched(chosen()) ?? group().items).map((r) => ({ ...r, cover: r.cover ?? undefined }))
  );
  const total = (p.artist.discography ?? []).reduce((s, g) => s + g.total, 0);
  const size = () => cardWidth(mainWidth(), true);
  return (
    <Section mono title="Discography" count={total} note="from the catalogue">
      <View style={{ marginHorizontal: -5 }}>
        <FilterBar
          items={names}
          active={chosen()}
          choose={(name) => {
            if (name !== chosen()) selectFilter(name, names[0]);
          }}
        />
      </View>
      <Text style={type.meta}>
        {group().total} {(group().type === "Album" ? "album" : group().type) +
          (group().total === 1 ? "" : "s")}
        {" in the catalogue. " +
          (have()
            ? "You have " + have() + " of the " + releases().length + " newest."
            : "None of the newest are in your library.")}
      </Text>
      <View style={[row, { flexWrap: "wrap", gap: gap(), rowGap: 22, alignItems: "flex-start" }]}>
        <Each of={releases()} key={(r) => r.id}>
          {(r) => {
            const owned = computed(() => mine(r().id));
            const isOwned = computed(() => !!owned());
            const face = () => (
              <>
                <View style={{ width: "100%", aspectRatio: 1 }}>
                  <ArtView src={r().cover} radius={radius.art} fallback={r().title} />
                </View>
                <View style={{ gap: 3 }}>
                  <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{r().title}</Text>
                  <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                    {isOwned() ? r().date.slice(0, 4) + " · In your library" : shortDate(r().date)}
                  </Text>
                </View>
              </>
            );
            return (
              <View style={{ width: size() }}>
                {isOwned()
                  ? (
                    <Tap
                      id={"release-" + r().id}
                      label={r().title + ", " + r().date.slice(0, 4) + ", in your library"}
                      press={() => {
                        const found = owned();
                        if (found) openAlbum(found.artist, found.album);
                      }}
                      hover={lift()}
                      style={[motion, { gap: 9 }]}
                    >
                      {face()}
                    </Tap>
                  )
                  : (
                    <View
                      accessible
                      accessibilityLabel={r().title + ", " + r().date.slice(0, 4) +
                        ", not in your library"}
                      style={{ gap: 9, opacity: 0.6 }}
                    >
                      {face()}
                    </View>
                  )}
              </View>
            );
          }}
        </Each>
      </View>
    </Section>
  );
}

export function ArtistPage(p: { artist: Artist; library?: Artist[] }) {
  // The page stays while new copies of the artist arrive.
  const artist = computed(() => resolve(p.artist));
  const matched = useCatalog(untracked(artist).id);
  const owned = computed(() => tracksOf(artist()));
  // A server page holds one preview song per release: counts come from the
  // server, and Play, Shuffle, Play next and Add to queue ask it for the
  // artist's songs.
  const sample = untracked(fixtures);
  const songCount = computed(() =>
    sample ? owned().length : artist().albums.reduce((n, album) => n + tracksIn(album), 0)
  );
  const play = () => {
    const source = queueSourceForPage(artist().title);
    if (sample) start(popularFirst(artist()), 0, true, { source });
    else {void playFrom("artist", () =>
        artistQueue(artist().id, untracked(matched.chart)), (items) =>
        start(items, 0, true, { source }));}
  };
  const mix = () => {
    const source = queueSourceForPage(artist().title);
    if (sample) shuffle(owned(), source);
    else void playFrom("artist-shuffle", () => serverShuffle(artist().id), source);
  };
  const queue =
    () => (sample
      ? addToQueue(owned())
      : void playFrom("artist-queue", () => artistSongs(artist().id), addToQueue));
  const next =
    () => (sample
      ? addNext(owned())
      : void playFrom("artist-next", () => artistSongs(artist().id), addNext));
  const albums = computed(() =>
    artist().albums.filter((a) => a.type === "Album").map((album) => ({ artist: artist(), album }))
  );
  const singles = computed(() =>
    artist().albums.filter((a) => a.type !== "Album").map((album) => ({ artist: artist(), album }))
  );
  const cells = computed(() => {
    const cells: Cell[] = [];
    const releases = (artist().discography ?? []).reduce((s, g) => s + g.total, 0);
    if (artist().fans) cells.push({ label: "Deezer fans", value: count(artist().fans!) });
    if (artist().listeners) {
      cells.push({
        label: "Last.fm",
        value: count(artist().listeners!),
        note: count(artist().plays ?? 0) + " plays",
      });
    }
    if (artist().server?.play_count) {
      const last = artist().server!.last_played_at;
      cells.push({
        label: "Your plays",
        value: count(artist().server!.play_count!),
        note: last ? longDate(last.slice(0, 10)) : undefined,
      });
    }
    cells.push({
      label: "In library",
      value: releasesOf(artist()) + (releasesOf(artist()) === 1 ? " release" : " releases"),
      note: sample
        ? owned().length + " tracks  ·  " + runtime(owned())
        : songCount() + (songCount() === 1 ? " track" : " tracks"),
    });
    if (releases) {
      cells.push({
        label: "Discography",
        value: digits(releases) + " releases",
        note: "MusicBrainz",
      });
    }
    if (artist().area) {
      cells.push({ label: "From", value: artist().area!, note: artist().category });
    }
    if (artist().rating) {
      cells.push({
        label: "Rating",
        value: fiveStar(artist().rating!),
        note: count(artist().rating!.votes ?? 0) + " votes",
      });
    }
    return cells;
  });
  const since = computed(() => {
    const person = artist().category === "Person";
    const began = person
      ? longDate(artist().begin ?? "")
      : /^\d{4}/.exec(artist().begin ?? "")?.[0];
    return began ? (person ? "Born " : "Formed ") + began : "";
  });
  const backdrop = computed(() => artist().backdrop ?? artist().portrait);
  const framed = computed(() => !!artist().portrait && !compact());
  const described = computed(() => !!(since() || artist().genres.length));
  const summary = computed(() => artist().summary);
  const playable = computed(() => songCount() > 0);
  const hasAlbums = computed(() => albums().length > 0);
  const hasSingles = computed(() => singles().length > 0);
  const discography = computed(() => !!artist().discography?.some((g) => g.items.length));
  const related = computed(() => !!artist().similar?.length);
  const linked = computed(() => !!artist().sites?.length);
  const parts = (): PathPart[] => [
    { id: "go-to-music", label: "Music", open: () => openSection("Music") },
    { id: "go-to-artist", label: artist().title },
  ];
  const love = () => (
    <Circle
      filled
      id="love-artist"
      icon={isLovedArtist(artist().id) ? "heartFilled" : "heart"}
      color={isLovedArtist(artist().id) ? ink.accent : undefined}
      label={isLovedArtist(artist().id) ? "Remove from loved artists" : "Add to loved artists"}
      press={() => void toggleLovedArtist(artist().id).then((failed) => tell(failed))}
    />
  );
  const menu = () => (
    <ItemMenu
      id={artist().id}
      library={artist().server?.library_id}
      kind="artist"
      title={artist().title}
    >
      {playable()
        ? (
          <>
            <Action icon="playNext" label="Play next" run={next} />
            <Action icon="queue" label="Add to queue" run={queue} />
          </>
        )
        : null}
      <Action
        icon={saved().includes(artist().id) ? "bookmark" : "plus"}
        label={saved().includes(artist().id) ? "Remove from my list" : "Add to my list"}
        run={() => toggleList(artist().id)}
      />
    </ItemMenu>
  );
  return (
    <Frame active="Artists" art={backdrop()}>
      <CollapsingPage
        at={360}
        bar={
          <>
            <PathBar parts={parts()} art={artist().portrait} shape="round" />
            {playable()
              ? <Button small primary icon="play" label="Play artist" press={play} />
              : null}
            {love()}
            {menu()}
          </>
        }
      >
        <View style={{ minHeight: low() ? 0 : 360, justifyContent: "flex-end" }}>
          <View style={[fill, { left: compact() ? 0 : "14%" }]}>
            <ArtView src={backdrop()} position="50% 30%" />
          </View>
          <View style={[fill, { backgroundImage: ink.shade }]} />
          <View style={[fill, { backgroundImage: ink.fade }]} />
          <View
            style={{
              paddingHorizontal: inset(),
              gap: 13,
              paddingBottom: low() ? 12 : 22,
              paddingTop: low() ? 14 : 60,
            }}
          >
            {/* The portrait sits beside the name, as Hibiki shows it. */}
            <View style={[row, { gap: 26, alignItems: "flex-end" }]}>
              {framed()
                ? (
                  <View
                    style={{
                      width: low() ? 104 : 168,
                      aspectRatio: 1,
                      flexShrink: 0,
                      borderRadius: radius.card,
                      overflow: "hidden",
                    }}
                  >
                    <Enlarge src={artist().portrait!} name={artist().title} radius={radius.card} />
                  </View>
                )
                : null}
              <View style={{ flex: 1, minWidth: 0, gap: low() ? 6 : 13 }}>
                <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
                  <Path parts={parts().slice(0, 1)} accent={ink.accent} />
                  <Text style={[type.mono, { fontSize: 10 }]}>
                    {["Artist", artist().category, artist().area].filter(Boolean).join("  ·  ")
                      .toUpperCase()}
                  </Text>
                </View>
                <Text role="header" style={headline(artist().title, type.page)}>
                  {artist().title}
                </Text>
                {described()
                  ? (
                    <Text style={type.label}>
                      {[since(), ...artist().genres.slice(0, 2)].filter(Boolean).join("  ·  ")}
                    </Text>
                  )
                  : null}
                {summary()
                  ? (
                    <Text style={[type.body, { maxWidth: 540, numberOfLines: low() ? 1 : 3 }]}>
                      {summary()}
                    </Text>
                  )
                  : null}
              </View>
            </View>
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              {playable()
                ? (
                  <>
                    <Button
                      primary
                      icon="play"
                      id="play-artist"
                      label={working("artist") ? "Starting…" : "Play"}
                      detail={songCount() + " TRACKS"}
                      press={play}
                    />
                    <Button
                      id="shuffle-artist"
                      icon="shuffle"
                      label={working("artist-shuffle") ? "Shuffling…" : "Shuffle"}
                      press={mix}
                    />
                    {!sample
                      ? (
                        <Button
                          icon="radio"
                          label="Radio"
                          press={() =>
                            seedRadio(artist().id, queueSourceForPage(artist().title + " radio"))}
                        />
                      )
                      : null}
                  </>
                )
                : null}
              {love()}
              <Rate id={artist().id} what="artist" />
              {menu()}
            </View>
          </View>
        </View>
        <Ledger cells={cells()} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          {sample && owned().length
            ? (
              <Section mono title="Popular" note="by plays">
                <View>
                  <Each of={popular(artist())} key={(t) => t.id}>
                    {(t, i) => (
                      <TrackRow
                        number={i() + 1}
                        item={t()}
                        showArt
                        columns
                        // On the artist's own page, its quality says more than its name.
                        quality
                        press={() =>
                          start(popular(artist()), i(), true, {
                            source: queueSourceForPage(artist().title),
                          })}
                      />
                    )}
                  </Each>
                </View>
              </Section>
            )
            : null}
          {!sample ? <TopSongs artist={artist()} from={matched} /> : null}
          <View style={{ marginTop: -20 }}>
            {hasAlbums()
              ? (
                <ReleaseRail
                  name="Albums"
                  note={String(albums().length)}
                  items={albums()}
                  available={mainWidth()}
                />
              )
              : null}
            {hasSingles()
              ? (
                <ReleaseRail
                  id="singles"
                  name="Singles and EPs"
                  note={String(singles().length)}
                  items={singles()}
                  available={mainWidth()}
                />
              )
              : null}
          </View>
          <MusicVideos id={artist().id} />
          <Band id={artist().id} />
          {!sample ? <Connections id={artist().id} name={artist().title} /> : null}
          {discography() ? <Discography artist={artist()} from={matched} /> : null}
          {related()
            ? (
              <View style={{ marginTop: -20 }}>
                <Rail
                  mono
                  id="similar"
                  title="Similar artists"
                  items={artist().similar ?? []}
                  itemWidth={compact() ? 112 : 136}
                  keyOf={(a) => a.id}
                  cell={(a) => <Similar item={a} library={p.library} />}
                />
              </View>
            )
            : null}
          {linked()
            ? (
              <Section mono title="Listen elsewhere">
                <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                  <Each of={artist().sites} key={(s) => s.name}>
                    {(s) => <LinkChip name={s().name} url={s().url} />}
                  </Each>
                </View>
              </Section>
            )
            : null}
        </View>
      </CollapsingPage>
    </Frame>
  );
}

export function AlbumPage(p: { artist: Artist; album: Album }) {
  // The page stays while new copies of the album arrive.
  const artist = computed(() => resolve(p.artist));
  const album = computed(() => artist().albums.find((a) => a.id === p.album.id) ?? p.album);
  const own = computed(() => albumQueue(artist(), album()));
  const others = computed(() =>
    artist().albums.filter((a) => a.id !== album().id).map((a) => ({ artist: artist(), album: a }))
  );
  const music = fixtures() ? undefined : useMusicDetail(untracked(album).id);
  // The page shows the whole album until someone chooses an edition. An album
  // that is exactly its preferred edition counts as that one.
  const editions = () => music?.()?.editions ?? [];
  const chosen = signal<{ key: string; tracks: Playable[] } | null>(null);
  const tracks = () => chosen()?.tracks ?? own();
  const plain = computed(() => {
    const first = editions().find((e) => e.preferred);
    const ids = new Set(own().map(trackId));
    return first && first.tracks.length === ids.size &&
        first.tracks.every((t) => ids.has(t.track_id))
      ? editionKey(first)
      : "";
  });
  const shownEdition = () => chosen()?.key ?? plain();
  const wanted = { turn: 0 };
  async function choose(edition?: AlbumEdition) {
    const turn = ++wanted.turn;
    if (!edition) return chosen.set(null);
    if (editionKey(edition) === untracked(shownEdition)) return;
    try {
      const items = await editionTracks(edition, own());
      if (turn === wanted.turn && items.length) {
        chosen.set({ key: editionKey(edition), tracks: items });
      }
    } catch {
      if (turn === wanted.turn) notify("Could not load this edition.", { tone: "poor" });
    }
  }
  const notes = computed(() => {
    const detail = music?.();
    return detail && trackNotes(detail, tracks().map(trackId), artist().title);
  });
  const credited = computed(() => !!music?.());
  const backdrop = computed(() => artist().backdrop ?? artist().portrait);
  // Another edition has its own order, so its rows count from one.
  const printed = computed(() =>
    printedNumbers(
      chosen() ? [] : album().tracks.map((t) => ({
        id: t.id,
        number: t.server?.number ?? undefined,
        disc: t.server?.disc ?? undefined,
      })),
    )
  );
  const headings = computed(() => {
    const works = notes()?.headings ?? {};
    const { discs } = printed();
    const all = { ...works };
    for (const [id, disc] of Object.entries(discs)) {
      all[id] = [disc, works[id]].filter(Boolean).join("  ·  ");
    }
    return all;
  });
  const linked = computed(() => !!album().sites?.length);
  const more = computed(() => others().length > 0);
  const several = computed(() => tracks().length > 1);
  const cells = () => {
    const list: Cell[] = [];
    if (album().released || album().year) {
      list.push({
        label: "Released",
        value: album().released ? longDate(album().released!) : String(album().year),
      });
    }
    list.push({ label: "Tracks", value: String(tracks().length), note: runtime(tracks()) });
    if (album().quality) {
      list.push({
        label: "Quality",
        value: album().quality!,
        color: ink.accent,
        note: "Best file",
      });
    }
    if (album().server?.play_count) {
      const last = album().server!.last_played_at;
      list.push({
        label: "Your plays",
        value: count(album().server!.play_count!),
        note: last ? longDate(last.slice(0, 10)) : undefined,
      });
    }
    if (album().rating) {
      list.push({
        label: "Rating",
        value: fiveStar(album().rating!),
        note: "MusicBrainz  ·  " + album().rating!.votes + " votes",
      });
    }
    return list;
  };
  /** Beside the cover, smaller buttons keep the row in one line. */
  const tight = () => compact() || low() || mainWidth() < 760;
  const parts = (): PathPart[] => [
    { id: "go-to-music", label: "Music", open: () => openSection("Music") },
    { id: "go-to-artist", label: artist().title, open: () => openTitle(artist()) },
    {
      id: "go-to-album",
      label: album().title,
      what: "album",
      places: artist().albums.map((a) => ({
        id: a.id,
        label: [a.title, a.year].filter(Boolean).join("  ·  "),
        current: a.id === album().id,
      })),
      choose: (id) => {
        const chosen = artist().albums.find((a) => a.id === id);
        if (chosen && id !== album().id) openAlbum(artist(), chosen);
      },
    },
  ];
  const love = () => (
    <Circle
      filled
      id="love-album"
      icon={isLovedAlbum(album().id) ? "heartFilled" : "heart"}
      color={isLovedAlbum(album().id) ? ink.accent : undefined}
      label={isLovedAlbum(album().id) ? "Remove from loved albums" : "Add to loved albums"}
      press={() => void toggleLovedAlbum(album().id).then((failed) => tell(failed))}
    />
  );
  const menu = () => (
    <ItemMenu
      id={album().id}
      library={album().server?.library_id}
      kind="album"
      title={album().title}
    >
      <Action icon="playNext" label="Play next" run={() => addNext(tracks())} />
      <Action icon="queue" label="Add to queue" run={() => addToQueue(tracks())} />
      <PlaylistActions add={(list) => void addSongs(list, tracks().map(trackId))} />
    </ItemMenu>
  );
  return (
    <Frame active="Albums" art={album().cover}>
      <CollapsingPage
        at={300}
        bar={
          <>
            <PathBar parts={parts()} art={album().cover} shape="square" />
            <Button
              small
              primary
              icon="play"
              label="Play"
              press={() =>
                start(tracks(), 0, true, {
                  album: album().id,
                  source: queueSourceForPage(album().title),
                })}
            />
            {love()}
            {menu()}
          </>
        }
      >
        {/* The artist's photo stays behind the album, faded, as Hibiki shows it. */}
        <View>
          {backdrop()
            ? (
              <>
                <View
                  style={[fill, {
                    left: compact() ? 0 : "30%",
                    opacity: 0.6,
                    maskImage: compact()
                      ? undefined
                      : "linear-gradient(to right, #00000000 0%, #000000 45%)",
                  }]}
                >
                  <ArtView
                    src={backdrop()}
                    position="50% 25%"
                    transparent
                  />
                </View>
                <View style={[fill, { backgroundImage: ink.shade }]} />
                <View style={[fill, { backgroundImage: ink.fade }]} />
              </>
            )
            : null}
          <View
            style={[
              row,
              {
                gap: compact() ? 17 : 33,
                paddingHorizontal: inset(),
                paddingTop: low() ? 14 : compact() ? 22 : 34,
                paddingBottom: low() ? 12 : 26,
              },
            ]}
          >
            <View style={{ width: low() || compact() ? 118 : 224, aspectRatio: 1 }}>
              <Enlarge
                src={album().cover}
                name={album().title}
                radius={radius.card}
                fallback={album().title}
              />
            </View>
            <View style={{ gap: low() ? 5 : 12, flex: 1, alignItems: "flex-start" }}>
              <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
                <Path parts={parts().slice(0, 2)} accent={ink.accent} />
                <Text style={[type.mono, { fontSize: 10 }]}>{album().type.toUpperCase()}</Text>
              </View>
              <Text role="header" style={headline(album().title, low() ? type.page : undefined)}>
                {album().title}
              </Text>
              <Text style={type.meta}>
                {[
                  album().year,
                  tracks().length + (tracks().length === 1 ? " track" : " tracks"),
                  runtime(tracks()),
                  album().quality,
                ]
                  .filter(Boolean)
                  .join("  ·  ")}
              </Text>
              <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                <Button
                  id="album-play"
                  label="Play"
                  detail={tracks().length + (tracks().length === 1 ? " TRACK" : " TRACKS")}
                  primary
                  small={tight()}
                  icon="play"
                  press={() =>
                    start(tracks(), 0, true, {
                      album: album().id,
                      source: queueSourceForPage(album().title),
                    })}
                />
                {several()
                  ? (
                    <Button
                      label="Shuffle"
                      small={tight()}
                      icon="shuffle"
                      press={() => shuffle(tracks(), queueSourceForPage(album().title))}
                    />
                  )
                  : null}
                {!fixtures()
                  ? (
                    <Button
                      small={compact()}
                      icon="radio"
                      label="Radio"
                      press={() =>
                        seedRadio(album().id, queueSourceForPage(album().title + " radio"))}
                    />
                  )
                  : null}
                {love()}
                <Rate id={album().id} what="album" />
                {menu()}
              </View>
            </View>
          </View>
        </View>
        <Ledger cells={cells()} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          {/* The edition decides which songs show, so it stands before them. */}
          {credited()
            ? (
              <Editions
                whole={plain() ? 0 : own().length}
                editions={editions()}
                shown={shownEdition()}
                choose={(e) => void choose(e)}
              />
            )
            : null}
          <Section mono title="Tracks" count={tracks().length}>
            <View>
              {
                /* The header and Quality cell already give one quality; rows name
                  theirs only where the files differ. */
              }
              <Tracks
                items={tracks()}
                quality={new Set(tracks().map(trackQuality)).size > 1}
                album={album().id}
                notes={notes()?.notes}
                headings={headings()}
                numbers={printed().numbers}
              />
            </View>
          </Section>
          {credited()
            ? <AlbumCredits music={music!()!} tracks={tracks()} artist={artist().title} />
            : null}
          {!fixtures() ? <Connections id={album().id} album /> : null}
          {linked()
            ? (
              <Section mono title="Listen elsewhere">
                <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                  <Each of={album().sites} key={(s) => s.name}>
                    {(s) => <LinkChip name={s().name} url={s().url} />}
                  </Each>
                </View>
              </Section>
            )
            : null}
          {more()
            ? (
              <View style={{ marginTop: -20 }}>
                <ReleaseRail
                  name={"More by " + artist().title}
                  note={String(others().length)}
                  items={others()}
                  available={mainWidth()}
                />
              </View>
            )
            : null}
        </View>
      </CollapsingPage>
    </Frame>
  );
}
