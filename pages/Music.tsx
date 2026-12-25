import {
  cleanup,
  computed,
  effect,
  type JSX,
  List,
  type ListRef,
  signal,
  Text,
  untracked,
  View,
} from "nsh";
import { useBrowsePart, useBrowseRecords } from "../api/browseList";
import {
  albums,
  artists,
  hydrate,
  type PageModel,
  songs as libraryTracks,
  total,
} from "../api/catalog";
import { describe, fixtures, type Schema, sessionVersion } from "../api/client";
import {
  createPlaylist,
  newPlaylistName,
  playlistArea,
  playlists,
  playlistSection,
} from "../api/playlists";
import { sectionPage, useSectionPages } from "../api/sectionPages";
import {
  autoArea,
  autoAt,
  autoLists,
  autoListsRead,
  loadAutoLists,
  sampleAuto,
  smartQuery,
  soundAt,
} from "../api/smart";
import { BrowseLoadState, RailPart } from "../components/BrowseLoadState";
import { addSongs, tell } from "../components/Cards";
import { ColumnsButton } from "../components/Columns";
import { ArtView, Button, Empty } from "../components/Controls";
import { Page, Rail } from "../components/Layout";
import { TileSkeleton } from "../components/LibraryViews";
import { busy, mixQueue, playFrom, problem, working } from "../components/PlayFrom";
import { pickedSongs, PlaylistArt } from "../components/PlaylistArt";
import { ImportFromListenBrainz } from "../components/PlaylistDetails";
import { Retry } from "../components/Retry";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import { TrackSelectionBar, useTrackSelection } from "../components/TrackSelection";
import { TrackRow, type TrackSort } from "../components/Tracks";
import { noLibrary } from "../components/noLibrary";
import { rowsInTurn } from "../components/rowsInTurn";
import { hoursOf, type Playable } from "../library";
import { type Art, type Artist } from "../model";
import {
  audioActive,
  current,
  loved,
  lovedAlbums,
  lovedAlbumsSection,
  lovedArtists,
  lovedArtistsSection,
  lovedSection,
  openLibrary,
  openSection,
  playing,
  queueSourceForPage,
  start,
} from "../store";
import { cardWidth, compact, gap, ink, inset, mainWidth, row, type } from "../theme";
import { MusicStats } from "./Stats";
import { AlbumCard, ArtistTile, count, ReleaseRail } from "./music/Cards";
import { importPlaylist } from "./music/Files";
import { Genre, Genres } from "./music/Genres";
import { LibraryHub, YourLibraryHub } from "./music/Hubs";
import { mixIn } from "./music/Mix";
import { MixBuilder } from "./music/MixBuilder";
import {
  DiscoverMusic,
  loadMixes,
  MixAt,
  mixCount,
  Mixes,
  mixes,
  MixRow,
  serverMixes,
} from "./music/Mixes";
import { Moods } from "./music/Moods";
import { People, PersonPage, WorkPage } from "./music/People";
import { playlistEditor, PlaylistHeader, PlaylistMenu, PlaylistRow } from "./music/PlaylistEdit";
import { PlaylistHero } from "./music/PlaylistHero";
import { MusicSearch } from "./music/Search";
import { ProfileProblem, ServerTracks, useSongSort } from "./music/ServerTracks";
import { MusicShelf, musicShelf, type ShelfItem } from "./music/Shelves";
import { smartArea, SmartPlaylists } from "./music/Smart";
import { LibrarySongs } from "./music/Songs";
import { BuildMix, LibraryStations } from "./music/Stations";
import { shuffle, shuffleLibrary } from "./music/play";
import {
  artId,
  lovedSongs,
  playlistAt,
  PlaylistCard,
  playlistItems,
  shelfPlaylists,
  trackCover,
} from "./music/shelf";

// The dashboard owns the library summary. Detail screens also have Home's sidebar.
const totals = (model?: PageModel) =>
  fixtures()
    ? { artists: artists().length, albums: albums().length, songs: libraryTracks().length }
    : model?.page?.music ??
      { artists: total("artist", 0), albums: total("album", 0), songs: total("track", 0) };
/** Music's own pages, which a playlist's name never replaces. */
const pages = [
  "Home",
  "Search",
  "Artists",
  "Albums",
  "Songs",
  "Genres",
  "Moods",
  "Credits",
  "Stations",
  "Playlists",
  "Library",
  "Your library",
  "Loved songs",
  "Loved albums",
  "Loved artists",
  "Create playlist",
  "Smart playlist",
  "Mix builder",
  "My sound",
];

// A playlist page before the playlists arrive.
function LoadingPlaylists() {
  if (!untracked(playlistSection.ready)) void playlistSection.load();
  return (
    <View style={{ padding: inset(), gap: 16, alignItems: "flex-start" }}>
      {playlistSection.problem()
        ? (
          <ProfileProblem
            problem={playlistSection.problem()}
            retry={() => void playlistSection.load()}
          />
        )
        : (
          <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
            LOADING PLAYLIST…
          </Text>
        )}
    </View>
  );
}
// A playlist page whose playlist was deleted, here or on another device.
function MissingPlaylist() {
  return (
    <Page flush>
      <View
        style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 12, alignItems: "flex-start" }}
      >
        <Text style={type.page}>Playlist not found</Text>
        <Text style={type.body}>This playlist was deleted.</Text>
        <Button label="Go to Music" press={() => openSection("Music")} />
      </View>
    </Page>
  );
}
/** The backdrop of an artist played lately, behind music pages without their own art. */
const lately = signal<{ session: number; art?: Art }>({ session: -1 });
const latelyArt = () =>
  fixtures()
    ? artists()[1]?.backdrop
    : lately().session === sessionVersion()
    ? lately().art
    : undefined;
function noteLately(model: PageModel) {
  const artist = model.titlesOn("sidebar_artists")
    .find((t): t is Artist => t.kind === "artist" && !!t.backdrop);
  if (artist) lately.set({ session: untracked(sessionVersion), art: artist.backdrop });
}
const lovedCount = () =>
  fixtures() ? lovedSongs().length : lovedSection.ready() ? loved().length : undefined;
const lovedAlbumCount = () =>
  fixtures() || lovedAlbumsSection.ready() ? lovedAlbums().length : undefined;
const lovedArtistCount = () =>
  fixtures() || lovedArtistsSection.ready() ? lovedArtists().length : undefined;
// The built-in playlists and the listener's own, below the library links, as Hibiki lists them.
const sidePlaylists = () =>
  shelfPlaylists()
    .map((p) => ({
      name: p.name,
      id: p.area,
      cover: p.picture ?? p.cover,
      icon: "queue" as const,
      liquid: p.mark ? { id: artId(p.area), covers: p.collage ?? [], mark: p.mark } : undefined,
      // Your library has a link to Loved songs too.
      again: p.area === "Loved songs",
      note: p.size === undefined ? "" : count(p.size, "song"),
      drop: p.own ? (ids: string[]) => void addSongs(p.own, ids) : undefined,
    }));
export const sections = (model?: PageModel): SideGroup[] =>
  (
    [
      { links: [{ name: "Home", icon: "home" }, { name: "Search", icon: "search" }] },
      {
        heading: "Library",
        page: true,
        icon: "music",
        links: [
          { name: "Artists", icon: "user", count: totals(model).artists },
          { name: "Albums", icon: "grid", count: totals(model).albums },
          { name: "Songs", icon: "music", count: totals(model).songs },
          { name: "Genres", icon: "grid" },
          ...(fixtures() ? [] : [
            { name: "Moods", icon: "equalizer" as const },
            { name: "Credits", icon: "user" as const },
          ]),
        ],
      },
      {
        heading: "Your library",
        page: true,
        icon: "libraryList",
        links: [
          { name: "Playlists", count: shelfPlaylists().length },
          { name: "Loved songs", count: lovedCount() },
          { name: "Loved albums", count: lovedAlbumCount() },
          { name: "Loved artists", count: lovedArtistCount() },
          ...(fixtures() ? [] : [{ name: "My sound" }]),
        ],
      },
      // Stations holds the mixes and Find a sound.
      { links: [{ name: "Stations", icon: "radio", count: mixCount() || undefined }] },
      { links: [{ name: "Create playlist", icon: "plus" }] },
      {
        heading: "Playlists",
        count: shelfPlaylists().length,
        links: sidePlaylists(),
      },
    ] satisfies SideGroup[]
  ).filter((group) => group.links.length);
/** Makes an empty playlist and opens it, where the listener renames it and adds songs. */
export async function newPlaylist() {
  const made = await createPlaylist(newPlaylistName() || undefined, []);
  tell(made.failure, "Could not create a playlist. ", () => {
    if (made.id) openSection("Music", playlistArea(made.id));
  });
}

/** Loved albums or artists, newest first, `step` more at a time. The profile
 * keeps the order; the catalog supplies the records. */
function useLoved<T>(p: {
  step: number;
  ids: () => string[];
  section: { ready: () => boolean; problem: () => string; load: () => Promise<unknown> };
  read: (ids: string[]) => Promise<T[]>;
  sample: () => T[];
  key: (item: T) => string;
}) {
  const limit = signal(p.step);
  const found = signal<ReadonlyMap<string, T>>(new Map());
  const failure = signal("");
  const reading = signal(0);
  const turn = signal(0);
  const asked = new Set<string>();
  let alive = true;
  cleanup(() => {
    alive = false;
  });
  if (!untracked(fixtures) && !untracked(p.section.ready)) void p.section.load();
  const total = () => p.ids().length;
  const ready = () => fixtures() || p.section.ready();
  effect(() => {
    turn();
    const ids = p.ids().slice(0, limit());
    if (fixtures()) return;
    const missing = ids.filter((id) => !asked.has(id));
    if (!missing.length) return;
    for (const id of missing) asked.add(id);
    untracked(() => {
      reading.update((n) => n + 1);
      p.read(missing).then(
        (list) => {
          if (!alive) return;
          failure.set("");
          if (list.length) {
            found.update((all) => new Map([...all, ...list.map((x) => [p.key(x), x] as const)]));
          } // None of these are in the listener's libraries now: look further.
          else if (untracked(limit) < untracked(total)) limit.update((n) => n + p.step);
        },
        (e) => {
          if (!alive) return;
          for (const id of missing) asked.delete(id);
          failure.set(describe(e));
        },
      ).finally(() => {
        if (alive) reading.update((n) => n - 1);
      });
    });
  });
  const rows = computed(() => {
    const all = fixtures() ? new Map(p.sample().map((x) => [p.key(x), x])) : found();
    return p.ids().slice(0, limit()).flatMap((id) => all.get(id) ?? []);
  });
  const problem = () => failure() || (ready() ? "" : p.section.problem());
  return {
    rows,
    total,
    ready,
    problem,
    /** Every loved item has been read. */
    done: () => ready() && !failure() && !reading() && limit() >= total(),
    more: () => {
      if (untracked(() => ready() && !problem() && !reading() && limit() < total())) {
        limit.update((n) => n + p.step);
      }
    },
    retry: () => {
      if (!untracked(ready)) void p.section.load();
      failure.set("");
      turn.update((n) => n + 1);
    },
  };
}
export const useLovedAlbums = (step: number) =>
  useLoved({
    step,
    ids: lovedAlbums,
    section: lovedAlbumsSection,
    read: async (ids) => (await hydrate(ids)).albumsOn("results"),
    sample: sampleAlbums,
    key: (x) => x.album.id,
  });
export const useLovedArtists = (step: number) =>
  useLoved({
    step,
    ids: lovedArtists,
    section: lovedArtistsSection,
    read: async (ids) => (await hydrate(ids)).music.filter((artist) => ids.includes(artist.id)),
    sample: artists,
    key: (artist) => artist.id,
  });

/** Loved albums or artists as a grid, sixty at a time. */
function LovedGrid<T>(p: {
  title: string;
  noun: string;
  list: ReturnType<typeof useLoved<T>>;
  key: (item: T) => string;
  cell: (item: T) => JSX.Element;
  empty: string;
}) {
  const { rows: items, total, ready, problem } = p.list;
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
        <Text style={type.page}>{p.title}</Text>
        <Text style={type.mono}>
          {ready() ? count(total(), p.noun).toUpperCase() : "LOADING…"}
        </Text>
      </View>
      {problem()
        ? (
          <View
            style={[row, { gap: 12, flexWrap: "wrap", paddingHorizontal: inset(), paddingTop: 18 }]}
          >
            <Text style={type.body}>{problem()}</Text>
            <Retry small label="Try again" press={p.list.retry} />
          </View>
        )
        : null}
      {ready() && !total()
        ? <Text style={[type.body, { paddingHorizontal: inset(), paddingTop: 18 }]}>{p.empty}</Text>
        : null}
      <View
        style={[row, {
          flexWrap: "wrap",
          alignItems: "flex-start",
          gap: 18,
          paddingHorizontal: inset(),
          paddingVertical: 22,
        }]}
      >
        <Each of={items()} key={p.key}>
          {(item) => <View style={{ width: cardWidth(mainWidth(), true) }}>{p.cell(item())}</View>}
        </Each>
      </View>
      {ready() && !problem() && !p.list.done()
        ? (
          <View style={{ paddingHorizontal: inset(), paddingBottom: 30 }}>
            <Button label="Show more" press={p.list.more} />
          </View>
        )
        : null}
    </Page>
  );
}

const sampleAlbums = () =>
  artists().flatMap((artist) => artist.albums.map((album) => ({ artist, album })));
function LovedAlbumsPage() {
  return (
    <LovedGrid
      title="Loved albums"
      noun="album"
      list={useLovedAlbums(60)}
      key={(x) => x.album.id}
      cell={(x) => <AlbumCard artist={x.artist} album={x.album} credits />}
      empty="Albums you love show here. Use the heart on an album's page."
    />
  );
}
function LovedArtistsPage() {
  return (
    <LovedGrid
      title="Loved artists"
      noun="artist"
      list={useLovedArtists(60)}
      key={(a) => a.id}
      cell={(a) => <ArtistTile artist={a} />}
      empty="Artists you love show here. Use the heart on an artist's page."
    />
  );
}

/** Every playlist as a grid of covers, Loved songs first. */
function PlaylistsPage() {
  const bringing = signal(false);
  loadAutoLists();
  return (
    <Page flush>
      <View
        style={[row, {
          paddingHorizontal: inset(),
          paddingTop: 26,
          gap: 15,
          justifyContent: "space-between",
          alignItems: "flex-end",
        }]}
      >
        <View style={{ gap: 6, flex: 1, minWidth: 0 }}>
          <Text style={type.page}>Playlists</Text>
          <Text style={type.mono}>{count(shelfPlaylists().length, "playlist").toUpperCase()}</Text>
        </View>
        {fixtures() ? null : (
          <Button
            small
            id="new-smart-playlist"
            icon="equalizer"
            label="Smart playlist"
            press={() => openSection("Music", "Smart playlist")}
          />
        )}
        {fixtures() ? null : (
          <Button
            small
            id="new-mix"
            icon="shuffle"
            label="Mix builder"
            press={() => openSection("Music", "Mix builder")}
          />
        )}
        {fixtures() ? null : (
          <Button
            small
            id="import-playlist"
            label="Import"
            press={() => void importPlaylist()}
          />
        )}
        {fixtures() ? null : (
          <Button
            small
            id="remote-playlists"
            label="From ListenBrainz"
            press={() => bringing.set(true)}
          />
        )}
        {bringing() ? <ImportFromListenBrainz close={() => bringing.set(false)} /> : null}
        <Button
          small
          id="new-playlist"
          icon="plus"
          label="New playlist"
          press={() => void newPlaylist()}
        />
      </View>
      <View
        style={[row, {
          flexWrap: "wrap",
          alignItems: "flex-start",
          gap: 18,
          paddingHorizontal: inset(),
          paddingVertical: 22,
        }]}
      >
        <Each of={shelfPlaylists()} key={(p) => p.area}>
          {(p) => (
            <View style={{ width: cardWidth(mainWidth(), true) }}>
              <PlaylistCard list={p()} />
            </View>
          )}
        </Each>
      </View>
    </Page>
  );
}

export function Frame(p: { active: string; art?: Art; model?: PageModel; children: JSX.Element }) {
  return (
    <Sidebar
      active={p.active}
      tab="Music"
      art={p.art ?? (audioActive() ? playing()?.image : undefined) ??
        latelyArt()}
      groups={sections(p.model)}
      onSelect={(name, id) => {
        const auto = id ? autoAt(id) : autoLists.find((list) => list.name === name);
        if (auto) return openSection("Music", autoArea(auto));
        // A chip on narrow windows gives only the name.
        const list = id
          ? playlistAt(id)
          : pages.includes(name)
          ? undefined
          : playlists().find((l) => l.name === name);
        if (name === "Create playlist") void newPlaylist();
        else if (list) openSection("Music", playlistArea(list.id));
        else openSection("Music", name === "Home" ? "" : name);
      }}
    >
      <View style={{ flex: 1, minHeight: 0 }}>
        {problem()
          ? (
            <View
              style={[row, {
                gap: 10,
                paddingHorizontal: inset(),
                paddingVertical: 10,
                backgroundColor: ink.poorWash,
              }]}
            >
              <Text testID="music-problem" style={[type.label, { flex: 1, color: ink.text }]}>
                {problem()}
              </Text>
              <Button
                small
                quiet
                label="Dismiss"
                press={() => problem.set("")}
              />
            </View>
          )
          : null}
        {p.children}
      </View>
    </Sidebar>
  );
}

/** One of the server's shelves of albums or artists. It starts with the items
 * the Music page lists and reads the rest as it scrolls. */
function ServerShelf(p: { shelf: Schema["MediaShelf"]; model?: PageModel }) {
  const page = untracked(current);
  const group = () => (p.shelf.more.group === "albums" ? "albums" : "music");
  const isAlbums = () => group() === "albums";
  const pages = useSectionPages<ShelfItem>({
    query: () => ({
      view: "music",
      section: p.shelf.shelf,
      library_id: page.browse?.library_id,
      limit: sectionPage,
    }),
    head: () => (p.model ? musicShelf(p.model, group(), p.shelf.shelf) : []),
    page: () => p.model?.page,
    total: () => p.shelf.total,
    pick: (model) => musicShelf(model, group()),
    key: (item) => item.album?.id ?? item.artist.id,
    place: page,
  });
  const tile = () =>
    isAlbums() ? cardWidth(mainWidth(), true) : Math.min(155, cardWidth(mainWidth()));
  return (
    <Rail
      foldable
      mono
      id={p.shelf.shelf}
      title={p.shelf.title}
      note={count(p.shelf.total, isAlbums() ? "release" : "artist")}
      items={pages.rows()}
      keyOf={(item) => item.album?.id ?? item.artist.id}
      itemWidth={tile()}
      more={() =>
        openLibrary({
          ...p.shelf.more,
          library_id: p.shelf.more.library_id ?? undefined,
          sort_label: p.shelf.title,
        })}
      onEnd={pages.more}
      end={pages.done() ? undefined : (
        <TileSkeleton
          testID={p.shelf.shelf + "-loading"}
          width={tile()}
          height={tile()}
          label={"Loading more " + p.shelf.title.toLowerCase()}
        />
      )}
      cell={(item) =>
        item.album
          ? <AlbumCard artist={item.artist} album={item.album} credits />
          : <ArtistTile artist={item.artist} played={p.shelf.more.sort === "plays"} />}
    />
  );
}
/** A row of the outline, which reads its items by itself. One without items stays away. */
function ShelfPart(p: { shelf: Schema["MediaShelf"] }) {
  const { shelf, title } = untracked(() => p.shelf);
  const page = untracked(current);
  const part = useBrowsePart(
    { view: "music", part: shelf, library_id: page.browse?.library_id },
    page,
  );
  if (shelf === "artists") {
    effect(() => {
      const model = part.model();
      if (model) queueMicrotask(() => noteLately(model));
    });
  }
  const found = () => part.model()?.page?.music?.sections[0];
  const state = computed(() => found() ? "ready" : part.model() ? "none" : "waiting");
  // Its own view keeps a change in here. Without one, the list makes every row
  // again when one arrives, and rows still on the way are asked for once more.
  return (
    <View>
      {state() === "ready"
        ? <ServerShelf shelf={found()!} model={part.model()} />
        : state() === "none"
        ? null
        : (
          <RailPart
            id={shelf}
            title={title}
            square
            available={mainWidth()}
            problem={part.problem()}
            retry={part.retry}
          />
        )}
    </View>
  );
}

function MusicRow(p: { shelf: Schema["MediaShelf"]; model?: PageModel }) {
  // A refresh of the page brings new copies of its rows. The row stays.
  const pending = computed(() => p.shelf.pending);
  return (
    // Native Shell loses the first change inside a component that is a branch at the
    // root of a fragment, so a view holds the branches.
    <View>
      {pending() ? <ShelfPart shelf={p.shelf} /> : <ServerShelf shelf={p.shelf} model={p.model} />}
    </View>
  );
}

/** The rows have a view of their own. Straight in a branch, each row that joins makes the
 * ones before it again, and they ask the server again too. */
function ServerShelves(p: { model?: PageModel }) {
  const rows = rowsInTurn(() => p.model?.page?.music?.sections ?? [], 1);
  return (
    <View>
      <Each of={rows()} key={(s) => s.shelf}>
        {(s) => <MusicRow shelf={s()} model={p.model} />}
      </Each>
    </View>
  );
}

function MusicShelves(p: { model?: PageModel }) {
  return (
    <>
      {fixtures()
        ? (
          <>
            <ReleaseRail
              name="Recently added"
              note={count(albums().length, "release")}
              items={albums()}
              available={mainWidth()}
              credits
            />
            <Rail
              foldable
              mono
              title="Recently played"
              id="artists"
              items={artists()}
              more={() => openSection("Music", "Artists")}
              keyOf={(a) => a.id}
              itemWidth={Math.min(155, cardWidth(mainWidth()))}
              cell={(a) => <ArtistTile artist={a} />}
            />
          </>
        )
        : <ServerShelves model={p.model} />}
    </>
  );
}

// The sample dashboard uses bundled artist totals. Server play counts are per track.
const plays: Record<string, number> = {
  ado: 42,
  "9lana": 27,
  "taylor-swift": 18,
  "pink-floyd": 11,
};
const favourite = computed(() =>
  fixtures()
    ? artists()
      .filter((a) => plays[a.id])
      .sort((a, b) => plays[b.id] - plays[a.id])[0]
    : undefined
);
function MusicHome(p: { model?: PageModel }) {
  const view = () => p.model?.page?.music;
  const summary = () => totals(p.model);
  if (!untracked(fixtures) && !untracked(lovedSection.ready)) void lovedSection.load();
  loadAutoLists();
  const now = new Date();
  const day =
    ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][now.getDay()];
  const period = now.getHours() < 12 ? "morning" : now.getHours() < 18 ? "afternoon" : "evening";
  // Genres in rotation need the whole library, which only the sample keeps.
  const genres = computed(() => (fixtures() ? artists().flatMap((a) => a.genres) : []));
  const rotation = computed(() => {
    const all = genres();
    return [...new Set(all)].sort(
      (x, y) => all.filter((g) => g === y).length - all.filter((g) => g === x).length,
    )[0];
  });
  const similar = () => (favourite()?.similar ?? []).filter((s) => !s.owned);
  const none = computed(() => !summary().artists && !summary().songs);
  const mixed = computed(() => !none() && !!(mixCount() || summary().songs));
  const shuffles = computed(() => !!(fixtures() ? summary().songs : view()?.shuffle));
  const seeded = computed(() => !!view()?.radio_seed);
  const rotationArtists = computed(() => {
    if (!fixtures()) return [];
    const genre = rotation();
    return genre ? artists().filter((a) => a.genres.includes(genre)) : [];
  });
  return (
    <Page flush>
      <View
        style={{
          paddingHorizontal: inset(),
          // The first rail brings the space below.
          paddingTop: 26,
          flexDirection: compact() ? "column" : "row",
          // The buttons go below the greeting where both do not fit.
          flexWrap: compact() ? "nowrap" : "wrap",
          gap: 15,
          justifyContent: "space-between",
          alignItems: compact() ? "flex-start" : "flex-end",
        }}
      >
        <View style={{ gap: 8 }}>
          <Text style={[type.mono, { color: ink.accent }]}>
            MUSIC · {day.toUpperCase()} {period.toUpperCase()}
          </Text>
          <Text style={compact() ? type.page : type.display}>Good {period}</Text>
          <Text style={type.body}>
            A familiar favorite, a new release, or something made for you.
          </Text>
        </View>
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Button
            small
            id="explore-stations"
            label="Explore stations"
            icon="radio"
            press={() => openSection("Music", "Stations")}
          />
          {shuffles()
            ? (
              <Button
                small
                id="shuffle-library"
                label={working("shuffle") ? "Shuffling…" : "Shuffle library"}
                icon="shuffle"
                disabled={!!busy()}
                press={shuffleLibrary}
              />
            )
            : null}
          {fixtures() && mixes().length
            ? (
              <Button
                small
                label="My Radio"
                id="my-radio"
                icon="radio"
                press={() =>
                  shuffle(mixes().flatMap((m) => m.items), {
                    name: "Library Radio",
                    open: () => openSection("Music", "Stations"),
                  })}
              />
            )
            : seeded()
            ? (
              // A radio of songs like the one played last.
              <Button
                small
                label={working("radio") ? "Starting…" : "My Radio"}
                id="my-radio"
                icon="radio"
                disabled={!!busy()}
                press={() =>
                  void playFrom("radio", () => mixQueue("radio", view()!.radio_seed!), {
                    name: "Library Radio",
                    open: () => openSection("Music", "Stations"),
                  })}
              />
            )
            : null}
        </View>
      </View>
      {none()
        ? (
          <Empty
            {...noLibrary("music", () => openSection("Radio"), "Listen to the radio")}
          />
        )
        : null}
      {mixed() ? <Mixes /> : null}
      <Rail
        foldable
        mono
        id="playlists"
        title="Your playlists"
        more={() => openSection("Music", "Playlists")}
        items={shelfPlaylists()}
        keyOf={(p) => p.area}
        itemWidth={cardWidth(mainWidth(), true)}
        cell={(p) => <PlaylistCard list={p} />}
      />
      <MusicShelves model={p.model} />
      {favourite()?.albums.length
        ? (
          <ReleaseRail
            id="more-by"
            name={"More by " + favourite()!.title}
            items={favourite()!.albums.map((album) => ({ artist: favourite()!, album }))}
            available={mainWidth()}
          />
        )
        : null}
      {rotationArtists().length > 1
        ? (
          <Rail
            foldable
            mono
            id="rotation"
            title={"More in " + rotation()}
            items={rotationArtists()}
            keyOf={(a) => a.id}
            itemWidth={Math.min(155, cardWidth(mainWidth()))}
            cell={(a) => <ArtistTile artist={a} />}
          />
        )
        : null}
      {similar().length
        ? (
          <Rail
            foldable
            mono
            id="similar-home"
            title={"Similar to " + favourite()!.title}
            items={similar()}
            keyOf={(a) => a.id}
            itemWidth={compact() ? 112 : 136}
            cell={(a) => (
              <View
                accessible
                accessibilityLabel={a.name + ", not in your library"}
                style={{ gap: 9, alignItems: "center", opacity: 0.7 }}
              >
                <View style={{ width: "100%", aspectRatio: 1 }}>
                  <ArtView src={a.photo} radius={500} fallback={a.name} />
                </View>
                <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{a.name}</Text>
                <Text style={[type.meta, { fontSize: 12 }]}>Not in library</Text>
              </View>
            )}
          />
        )
        : null}
    </Page>
  );
}
export function Music() {
  const page = untracked(current);
  const areas: Record<string, string> = { music: "Artists", albums: "Albums", songs: "Songs" };
  const active = page.area.startsWith("library:")
    ? areas[page.browse?.group ?? ""] ?? "Library"
    : page.area || "Home";
  const [, genreId, genreGroup] = active.startsWith("genre/") ? active.split("/") : [];
  const genre = genreId ? decodeURIComponent(genreId) : undefined;
  const after = (area: string) =>
    active.startsWith(area) ? decodeURIComponent(active.slice(area.length)) : undefined;
  const person = after("person/");
  const work = after("work/");
  const mix = mixIn(active);
  const dashboard = useBrowseRecords(() =>
    active === "Home" || active === "Library"
      ? { view: "music", library_id: page.browse?.library_id, part: "outline" }
      : undefined
  );
  if (!untracked(fixtures)) {
    loadMixes();
    // The sidebar counts loved albums and artists.
    for (const section of [lovedAlbumsSection, lovedArtistsSection]) {
      if (!untracked(section.ready)) void section.load();
    }
  }
  const waiting = computed(() =>
    !fixtures() && (active === "Home" || active === "Library") && !dashboard.first()
  );
  const auto = autoAt(active) ?? soundAt(active);
  // Home and Playlists read these cards again on each visit. Other pages need them once, for the sidebar.
  if (active !== "Home" && active !== "Playlists" && !untracked(autoListsRead)) loadAutoLists();
  const own = () => playlistAt(active);
  /** The smart playlist whose rules this page edits. */
  const editing = () => playlists().find((list) => smartArea(list.id) === active);
  const editable = computed(() => !!editing()?.rules);
  // The page stays while the server sends new copies of its playlist.
  const found = computed(() => !!own());
  const listed = active.startsWith("playlist/") || active.startsWith(smartArea(""));
  /** The server list behind a playlist page: Loved songs or one of the listener's. */
  const list = computed(
    () => (fixtures() ? undefined : active === "Loved songs" ? "loved" : own()?.id),
  );
  /** A playlist page's backdrop comes from one of the songs that color its artwork. */
  const backdrop = computed((): Art | undefined => {
    const playlist = own();
    if (!playlist && active !== "Loved songs") return undefined;
    if (fixtures()) return (playlist ? playlistItems(playlist) : lovedSongs())[0]?.image;
    const [song] = pickedSongs(playlist?.id ?? "loved", playlist?.tracks ?? loved(), 1);
    return song ? trackCover(song) : undefined;
  });
  return (
    <Frame
      active={own()?.name ?? editing()?.name ?? (auto && "rules" in auto ? "Moods" : auto?.name) ??
        (genre ? "Genres" : person || work ? "Credits" : mix ? "Stations" : active)}
      art={backdrop()}
      model={dashboard.model()}
    >
      {waiting()
        ? (
          <BrowseLoadState
            state={dashboard}
            kind="grid"
            columns={3}
            tileWidth={cardWidth(mainWidth(), true)}
            square
          />
        )
        : active === "Home"
        ? <MusicHome model={dashboard.model()} />
        : active === "Search"
        ? (
          <MusicSearch
            samplePlaylists={() =>
              shelfPlaylists().flatMap((list) =>
                list.area.startsWith("playlist/")
                  ? [{
                    id: list.area.slice("playlist/".length),
                    name: list.name,
                    count: list.size ?? 0,
                    cover: list.cover,
                  }]
                  : []
              )}
          />
        )
        : active === "Genres"
        ? <Genres />
        : active === "Moods" && !fixtures()
        ? <Moods />
        : active === "Credits" && !fixtures()
        ? <People />
        : person
        ? <PersonPage person={person} />
        : work
        ? <WorkPage work={work} />
        : mix
        ? <MixAt id={mix} />
        : genre
        ? (genreGroup === "music" || genreGroup === "albums"
          ? <MusicShelf genre={genre} group={genreGroup} />
          : genreGroup === "songs"
          ? (fixtures() ? <SampleMusic active="Songs" genre={genre} /> : (
            <LibrarySongs
              title={genre + " songs"}
              query={{
                view: "library",
                group: "songs",
                library_id: page.browse?.library_id,
                genre,
                limit: 60,
              }}
              sortKind="genre"
            />
          ))
          : <Genre genre={genre} />)
        : active === "Library"
        ? <LibraryHub model={dashboard.model()} />
        : active === "Your library"
        ? <YourLibraryHub />
        : active === "My sound" && !fixtures()
        ? <MusicStats />
        : active === "Playlists"
        ? <PlaylistsPage />
        : active === "Loved albums"
        ? <LovedAlbumsPage />
        : active === "Loved artists"
        ? <LovedArtistsPage />
        : editable()
        ? <SmartPlaylists list={untracked(editing)} />
        : listed && !found() && !fixtures() && !playlistSection.ready()
        ? <LoadingPlaylists />
        : listed && !found()
        ? <MissingPlaylist />
        : !fixtures() && auto
        ? (
          <ServerTracks
            title={auto.name}
            query={"rules" in auto
              ? smartQuery(auto.rules)
              : { view: "smart", list: auto.id, limit: 60 }}
            size={0}
            auto={auto}
          />
        )
        : !fixtures() && active === "Mix builder"
        ? <MixBuilder />
        : !fixtures() && active === "Smart playlist"
        ? <SmartPlaylists />
        : !fixtures() && (active === "Songs" || list())
        ? (
          active === "Songs"
            ? (
              <LibrarySongs
                title="All songs"
                query={{
                  view: "library",
                  group: "songs",
                  library_id: page.browse?.library_id,
                  sort: page.browse?.sort,
                  limit: 60,
                }}
                sortKind="all"
              />
            )
            : (
              <ServerTracks
                title={own()?.name ?? active}
                query={{ view: own()?.rules ? "smart" : "playlist", list: list(), limit: 60 }}
                size={own()?.count ?? loved().length}
                list={own}
                loved={active === "Loved songs"}
                sortKind={active === "Loved songs" ? "loved" : undefined}
              />
            )
        )
        : active === "Artists" || active === "Albums"
        ? <MusicShelf group={active === "Artists" ? "music" : "albums"} />
        : !fixtures() && active === "Stations"
        ? (
          <Page flush>
            <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
              <Text style={type.page}>Stations</Text>
              <Text style={type.mono}>
                {serverMixes().length + (serverMixes().length === 1 ? " MIX" : " MIXES")}
              </Text>
            </View>
            <MixRow />
            <LibraryStations />
            <BuildMix />
            <DiscoverMusic />
          </Page>
        )
        : <SampleMusic active={active} />}
    </Frame>
  );
}

function orderSampleSongs(items: Playable[], sort: TrackSort) {
  // The bundled library has no import times. Its catalog order supplies the fixture import sequence.
  const added = sort.key === "added"
    ? new Map(libraryTracks().map((song, i) => [song.id, i]))
    : undefined;
  const value = (song: Playable): string | number | undefined => {
    switch (sort.key) {
      case "title":
        return song.title;
      case "artist":
        return song.subtitle;
      case "album":
        return song.album?.title;
      case "year":
        return song.album?.year || undefined;
      case "duration":
        return song.duration || undefined;
      case "added":
        return added?.get(song.id);
    }
  };
  const sign = sort.order === "asc" ? 1 : -1;
  return items.map((song) => ({ song, key: value(song) })).sort((a, b) => {
    if (a.key === undefined && b.key !== undefined) return 1;
    if (b.key === undefined && a.key !== undefined) return -1;
    const key = typeof a.key === "number" && typeof b.key === "number"
      ? a.key - b.key
      : String(a.key ?? "").localeCompare(String(b.key ?? ""), undefined, { sensitivity: "base" });
    return sign * (key || a.song.id.localeCompare(b.song.id));
  }).map(({ song }) => song);
}

function SampleMusic(p: { active: string; genre?: string }) {
  const page = untracked(current);
  const active = p.active;
  const own = () => playlistAt(active);
  const mine = computed(() => !!own());
  const auto = autoAt(active);
  const tile = () => cardWidth(mainWidth(), true);
  const kind = p.genre
    ? "genre"
    : active === "Songs"
    ? "all"
    : active === "Loved songs"
    ? "loved"
    : undefined;
  let list: ListRef | undefined;
  const sort = kind && useSongSort(kind, () => {
    page.offsets.songs = 0;
    list?.scrollToOffset({ offset: 0, animated: false });
  });
  const songs = computed(() => {
    const items = auto
      ? sampleAuto(auto.id)
      : own()
      ? playlistItems(own()!)
      : active === "Loved songs"
      ? lovedSongs()
      : libraryTracks();
    const shown = p.genre ? items.filter((song) => song.artist?.genres.includes(p.genre!)) : items;
    const picked = sort?.picked();
    return picked ? orderSampleSongs(shown, picked) : shown;
  });
  const typed = signal("");
  const found = computed(() => {
    const words = typed().toLowerCase().split(" ").filter(Boolean);
    return words.length
      ? songs().filter((song) => {
        const text = [song.title, song.artist?.title, song.album?.title].join(" ").toLowerCase();
        return words.every((word) => text.includes(word));
      })
      : songs();
  });
  const actions = () => (
    <>
      {songs().length
        ? (
          <>
            <Button
              primary
              icon="play"
              label="Play all"
              press={() => start(found(), 0, true, { source: source() })}
            />
            <Button icon="shuffle" label="Shuffle" press={() => shuffle(songs(), source())} />
          </>
        )
        : null}
    </>
  );
  const edit = playlistEditor(own, found);
  const selection = useTrackSelection(found);
  const title = () =>
    auto?.name ?? own()?.name ??
      (p.genre ? p.genre + " songs" : active === "Songs" ? "All songs" : active);
  const source = () => queueSourceForPage(title());
  const covers = computed(() => songs().slice(0, 4).flatMap((song) => song.image ?? []));
  return (
    <>
      {active === "Songs" || active === "Loved songs" || auto || mine()
        ? (
          <View style={{ flex: 1, minHeight: 0 }}>
            <List
              testID="songs"
              ref={(node) => {
                list = node;
              }}
              each={found()}
              keyExtractor={(song) => song.id}
              estimatedItemSize={62}
              style={{ flex: 1 }}
              contentOffset={{ y: page.offsets.songs ?? 0 }}
              onScroll={(e) => {
                page.offsets.songs = e.offset.y;
              }}
              contentStyle={{ paddingBottom: 30 }}
              header={
                <View>
                  {active === "Songs"
                    ? (
                      <View
                        style={[row, {
                          paddingHorizontal: inset(),
                          paddingTop: 24,
                          paddingBottom: 14,
                          gap: 16,
                        }]}
                      >
                        <View style={{ flex: 1, gap: 6 }}>
                          <Text role="header" style={type.page}>{title()}</Text>
                          <Text style={type.mono}>
                            {songs().length}
                            {" SONGS · "}
                            {Math.round(songs().reduce((t, x) => t + x.duration, 0) / 60)} MIN
                          </Text>
                        </View>
                        {actions()}
                      </View>
                    )
                    : (
                      <PlaylistHero
                        title={title()}
                        eyebrow={auto
                          ? auto.text.toUpperCase()
                          : mine()
                          ? "PLAYLIST"
                          : "LOVED SONGS"}
                        backdrop={songs().find((song) => song.artist?.backdrop)?.artist?.backdrop}
                        cover={covers()[0]}
                        art={
                          <PlaylistArt
                            id={auto ? autoArea(auto) : own()?.id ?? "loved"}
                            covers={covers()}
                            collage={covers()}
                            mark={auto?.mark ?? (active === "Loved songs" ? "heart" : undefined)}
                            size={compact() ? 104 : 224}
                          />
                        }
                        facts={[
                          { label: "SONGS", value: String(songs().length) },
                          ...(songs().length
                            ? [{
                              label: "RUNTIME",
                              value: hoursOf(songs().reduce((t, x) => t + x.duration, 0) * 1000),
                            }]
                            : []),
                        ]}
                        query={typed()}
                        search={(text) => typed.set(text)}
                        actions={
                          <>
                            {actions()}
                            {mine() ? <PlaylistMenu list={() => own()!} /> : null}
                          </>
                        }
                      />
                    )}
                  <TrackSelectionBar
                    selection={selection}
                    inset={inset()}
                    empty={!songs().length}
                    extra={<ColumnsButton />}
                  />
                  <PlaylistHeader own={mine()} sort={sort} />
                </View>
              }
              footer={found().length
                ? undefined
                : (
                  <Text style={[type.body, { paddingHorizontal: inset(), paddingTop: 16 }]}>
                    {songs().length
                      ? "No songs match this search."
                      : mine()
                      ? "No songs yet. Choose Add to playlist in a song's menu."
                      : "No songs here yet."}
                  </Text>
                )}
            >
              {(item, index) => (
                <View style={{ paddingHorizontal: inset() }}>
                  {mine()
                    ? (
                      <PlaylistRow
                        edit={edit}
                        selection={selection}
                        song={item()}
                        index={index()}
                        press={() => start(found(), index(), true, { source: source() })}
                      />
                    )
                    : (
                      <TrackRow
                        number={index() + 1}
                        item={item()}
                        showArt
                        columns
                        selection={selection}
                        press={() => start(found(), index(), true, { source: source() })}
                      />
                    )}
                </View>
              )}
            </List>
          </View>
        )
        : (
          <Page flush>
            <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
              <Text style={type.page}>{active}</Text>
              <Text style={type.mono}>
                {active === "Stations" ? mixes().length + " MIXES  ·  ROTATE DAILY" : ""}
              </Text>
            </View>
            {active === "Stations" ? <Mixes discover /> : (
              <View
                style={{
                  paddingHorizontal: inset(),
                  paddingTop: 22,
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: gap(),
                  rowGap: 26,
                }}
              >
                <Each of={artists()} key={(artist) => artist.id}>
                  {(artist) => (
                    <View style={{ width: tile() }}>
                      <ArtistTile artist={artist()} />
                    </View>
                  )}
                </Each>
              </View>
            )}
          </Page>
        )}
    </>
  );
}
