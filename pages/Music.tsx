import {
  cleanup,
  computed,
  effect,
  type JSX,
  List,
  type ListRef,
  signal,
  Storage,
  Text,
  untracked,
  View,
} from "nsh";
import { Input } from "nsh/base";
import { albumQueue, type Playable } from "../library";
import { chooseCover, exportPlaylist, importPlaylist, removeCover } from "./music/Files";
import { plexOpen, readLink } from "../api/imports";
import { live } from "../api/live";
import { activeAudio, findMusic, similar as sonicNeighbors } from "../api/music";
import { describe, failure, fixtures, request, type Schema, sessionVersion } from "../api/client";
import {
  albums,
  alsoAhead,
  artists,
  type BrowseQuery,
  gapsAt,
  hydrate,
  type MissingSong,
  type PageModel,
  playlistPage,
  shuffledSongs,
  songQueue,
  songs as libraryTracks,
  total,
} from "../api/catalog";
import {
  autoArea,
  autoAt,
  type AutoList,
  autoLists,
  autoListsRead,
  autoPreview,
  loadAutoLists,
  sampleAuto,
  smartPreview,
  smartQuery,
  soundAt,
  type SoundList,
} from "../api/smart";
import { ColumnsButton } from "../components/Columns";
import { PlexPlaylist } from "../components/PlexPlaylist";
import { LibrarySongs } from "./music/Songs";
import { collectTracks } from "../components/MusicTracks";
import { rowsInTurn } from "../components/rowsInTurn";
import { Rows, useBrowseList, useBrowsePart, useBrowseRecords } from "../api/browseList";
import type { Album, Art, Artist } from "../model";
import {
  audioActive,
  current,
  isLoved,
  isLovedAlbum,
  loved,
  lovedAlbums,
  lovedAlbumsSection,
  lovedArtists,
  lovedArtistsSection,
  lovedSection,
  nav,
  openAlbum,
  openLibrary,
  openSection,
  openTitle,
  playing,
  type QueueSource,
  queueSourceForPage,
  start,
  toggleLovedAlbum,
  trackId,
} from "../store";
import {
  createPlaylist,
  deletePlaylist,
  followingTrack,
  insertIntoPlaylist,
  moveInPlaylist,
  newPlaylistName,
  pinPlaylist,
  type Playlist,
  playlistArea,
  playlists,
  playlistSection,
  removeFromPlaylist,
  renamePlaylist,
  restorePlaylist,
  unpinPlaylist,
} from "../api/playlists";
import {
  cardWidth,
  center,
  compact,
  fill,
  gap,
  ink,
  inset,
  mainWidth,
  radius,
  row,
  type,
} from "../theme";
import { ArtView, Button, Circle, Empty, Tap } from "../components/Controls";
import { noLibrary } from "../components/noLibrary";
import {
  DescribePlaylist,
  ImportFromListenBrainz,
  SyncPlaylist,
} from "../components/PlaylistDetails";
import {
  Action,
  Actions,
  addNext,
  addSongs,
  addToQueue,
  ArtistActions,
  Card,
  Divider,
  lift,
  MoreActions,
  motion,
  onPage,
  PlaylistActions,
  tell,
} from "../components/Cards";
import { Heading, Page, Rail } from "../components/Layout";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import {
  MissingRow,
  TrackHeader,
  TrackRow,
  type TrackSort,
  type TrackSortControls,
  type TrackSortKey,
} from "../components/Tracks";
import {
  type TrackSelection,
  TrackSelectionBar,
  useTrackSelection,
} from "../components/TrackSelection";
import { ListEnd, PageStatus } from "../components/BrowseControls";
import { TileSkeleton } from "../components/LibraryViews";
import { sectionPage, useSectionPages } from "../api/sectionPages";
import { PlaylistHero, spoken } from "./music/PlaylistHero";
import { MusicStats } from "./Stats";
import { mixLooks } from "../components/MixArt";
import { LiquidArt, type LiquidMark, pickedSongs, PlaylistArt } from "../components/PlaylistArt";
import { notify } from "../components/Toast";
import { DropLine, PlaylistName } from "../components/SongActions";
import { DragLabel } from "../components/Tracks";
import { busy, mixQueue, playFrom, problem, seedRadio, working } from "../components/PlayFrom";
import { BrowseLoadState, RailPart } from "../components/BrowseLoadState";
import { count as digits } from "./admin/format";
import { confirmation, Notice } from "./admin/parts";
import { Genre, Genres } from "./music/Genres";
import { Moods } from "./music/Moods";
import { People, PersonPage, WorkPage } from "./music/People";
import { MusicSearch } from "./music/Search";
import { LibraryHub, YourLibraryHub } from "./music/Hubs";
import { MixBuilder } from "./music/MixBuilder";
import { smartArea, SmartPlaylists, startSmart } from "./music/Smart";
import { MusicShelf, musicShelf, type ShelfItem } from "./music/Shelves";
import { BuildMix, LibraryStations } from "./music/Stations";
import { forgetMixSongs, MixCard, type MixEntry, mixIn, MixPage, serverMix } from "./music/Mix";
import { Retry } from "../components/Retry";

const count = (n: number, noun: string) => digits(n) + " " + noun + (n === 1 ? "" : "s");
const artistTracks = (a: Artist) => a.albums.flatMap((album) => albumQueue(a, album));

// The dashboard owns the library summary. Detail screens also have Home's sidebar.
const totals = (model?: PageModel) =>
  fixtures()
    ? { artists: artists().length, albums: albums().length, songs: libraryTracks().length }
    : model?.page?.music ??
      { artists: total("artist", 0), albums: total("album", 0), songs: total("track", 0) };
/** Releases and tracks of an artist or album, from the server's child counts when it has them. */
export const releasesOf = (a: Artist) => a.server?.children ?? a.albums.length;
export const tracksIn = (
  album: Album,
) => (fixtures() ? album.tracks.length : (album.server?.children ?? album.tracks.length));

const tracksOf = (model: { tracksOn: (key: string) => Playable[] }) => model.tracksOn("results");
/** The songs of one artist or the whole library in random order. */
export const serverShuffle = (artist?: string, library_id?: string) =>
  shuffledSongs({ view: "library", id: artist, library_id });
/** An artist's or album's songs in release and track order. */
export const artistSongs = (artist: string) =>
  songQueue({ view: "library", group: "songs", sort: "sequence", id: artist, limit: 100 });
/** What an artist's Play plays: the popular songs first, then the others in release order. */
export const artistQueue = (artist: string, limit = 100) =>
  songQueue({ view: "library", group: "songs", sort: "popular", id: artist, limit });
/** Radio that follows a whole playlist. Songs drawn from all over it take
 * turns as the seed, and each start draws new ones. */
function playlistRadio(songs: readonly string[], source: QueueSource) {
  const left = songs.slice();
  const seeds = Array.from(
    { length: Math.min(6, left.length) },
    () => left.splice(Math.floor(Math.random() * left.length), 1)[0],
  );
  void playFrom("radio", () => mixQueue("radio", seeds), source);
}

// A card's menu acts on all of its songs: the sample's at once, or the
// server's once loaded, since a server card holds only a preview.
function withSongs(
  key: string,
  sample: () => Playable[],
  server: () => Promise<Playable[]>,
  then: (items: Playable[]) => void,
) {
  if (fixtures()) then(sample());
  else void playFrom(key, server, then);
}

/** A mix the server keeps for this account (GET /v1/music/mixes). */
const serverMixes = signal<Schema["MixOption"][]>([]);
const mixesLoading = signal(false);
/** Why the mixes could not be read. */
const mixesProblem = signal("");
let mixesFor = -1;
/** The server draws a new set. The list holds the mixes of before until it is ready. */
const drawing = signal(false);
let nextLook: ReturnType<typeof setTimeout> | undefined;
/** Shows the server's list, and reads it again until a new set is drawn. */
function takeMixes(list: Schema["MixOption"][], version: number, drawn?: () => void) {
  // A mix without enough music only says so while there is little else.
  const show = (all: Schema["MixOption"][]) => {
    const ready = all.filter((m) => m.available);
    const next = (ready.length >= 4 ? ready : all).map((m) => ({ ...m, drawing: false }));
    // The cards stay as they are while nothing changed.
    if (JSON.stringify(next) !== JSON.stringify(untracked(serverMixes))) serverMixes.set(next);
  };
  clearTimeout(nextLook);
  nextLook = undefined;
  show(list);
  const busy = (all: Schema["MixOption"][]) => all.some((m) => m.drawing);
  drawing.set(busy(list));
  if (!busy(list)) return drawn?.();
  const until = Date.now() + 120_000;
  const look = async () => {
    const now = await request("GET", "/v1/music/mixes").catch(() => undefined);
    if (untracked(sessionVersion) !== version) return;
    if ((!now || busy(now)) && Date.now() < until) {
      if (now) show(now);
      nextLook = setTimeout(look, 3000);
      return;
    }
    nextLook = undefined;
    forgetMixSongs();
    if (now) show(now);
    drawing.set(false);
    drawn?.();
  };
  nextLook = setTimeout(look, 3000);
}
function loadMixes() {
  const version = untracked(sessionVersion);
  // Made mixes change daily or weekly, also while the app stays open.
  const over = untracked(serverMixes).some((m) =>
    m.expires_at && Date.parse(m.expires_at) < Date.now()
  );
  if (mixesFor === version && (!over || nextLook)) return;
  if (mixesFor !== version) {
    clearTimeout(nextLook);
    nextLook = undefined;
    drawing.set(false);
    serverMixes.set([]);
  }
  mixesFor = version;
  mixesLoading.set(true);
  mixesProblem.set("");
  void request("GET", "/v1/music/mixes")
    .then((list) => {
      if (untracked(sessionVersion) === version) takeMixes(list, version);
    })
    .catch((e) => {
      if (untracked(sessionVersion) !== version) return;
      mixesFor = -1;
      mixesProblem.set(describe(e));
    })
    .finally(() => {
      if (untracked(sessionVersion) === version) mixesLoading.set(false);
    });
}
alsoAhead(["music"], loadMixes);
/** Asks for new mixes now. The server allows it once a minute, and draws them on its own. */
async function newMixes() {
  if (untracked(drawing)) return;
  const version = untracked(sessionVersion);
  const before = untracked(serverMixes);
  drawing.set(true);
  try {
    const list = await request("POST", "/v1/music/mixes/refresh");
    if (untracked(sessionVersion) !== version) return;
    forgetMixSongs();
    takeMixes(list, version, () => {
      if (untracked(serverMixes) !== before) notify("Your mixes are new.");
      else notify("The server made no new mixes. Try again later.", { tone: "poor" });
    });
  } catch (e) {
    if (untracked(sessionVersion) !== version) return;
    drawing.set(false);
    notify(
      failure(e).status === 429
        ? "Your mixes were just made. Try again in a minute."
        : "Could not make new mixes. " + describe(e),
      { tone: "poor" },
    );
  }
}
/** Nothing to show yet: the list is on its way, or the first set is being drawn. */
const mixesAwaited = computed(() =>
  !fixtures() && (mixesLoading() || drawing() && !serverMixes().some((m) => m.available))
);
// Mixes name sample artists, so a server library has none until the
// server reports its own.
const mixes = computed(() =>
  [
    ["Tokyo nights", "ado", "9lana"],
    ["After hours", "pink-floyd", "the-beatles"],
    ["Pop replay", "taylor-swift", "ado"],
    ["West Coast", "snoop-dogg"],
    ["Back in time", "the-beatles", "pink-floyd"],
    ["New voices", "9lana", "ado"],
  ].flatMap(([name, ...ids]) => {
    const members = ids.flatMap((id) => artists().find((a) => a.id === id) ?? []);
    const items = members.flatMap((a) => artistTracks(a).slice(0, 6));
    return members.length === ids.length && items.length
      ? [{ name, members, items, cover: items[0].image }]
      : [];
  })
);
/** The mixes that show, from the server or the sample library. */
const mixEntries = computed((): MixEntry[] =>
  fixtures()
    ? mixes().map((mix) => ({
      id: mix.name,
      title: mix.name,
      eyebrow: "Mix",
      about: mix.members.map((a) => a.title).join(", "),
      available: true,
      picture: mix.members[0].portrait,
      backdrop: mix.members[0].backdrop,
      covers: mix.members.flatMap((artist) =>
        artist.albums.slice(0, 2).flatMap((album) => album.cover ?? [])
      ),
      songs: () => Promise.resolve(mix.items),
    }))
    : serverMixes().map(serverMix)
);
const mixesLooks = computed(() => mixLooks(mixEntries().map((m) => m.id)));
const mixLook = (id: string) => mixesLooks().get(id) ?? { style: 0, palette: 0 };
export const lovedSongs = () => libraryTracks().filter((t) => isLoved(trackId(t)));
const songById = computed(() => new Map(libraryTracks().map((s) => [s.id, s])));
const playlistItems = (p: Playlist) => p.tracks.flatMap((id) => songById().get(id) ?? []);
// Sample playlists whose tracks are all outside this library stay hidden.
// An emptied playlist stays listed.
const ownPlaylists = () => playlists().filter((p) => !p.tracks.length || playlistItems(p).length);
// A playlist page opens by the playlist's ID, so a rename keeps it open.
// Loved songs keeps its name as its area.
const playlistAt = (area: string) => playlists().find((p) => playlistArea(p.id) === area);
// A server playlist shows the covers of its songs: one, or four in a grid,
// taken from across the playlist so one album fills less of it.
const trackCover = (id: string): Art => "/v1/items/" + id + "/artwork/cover?w=320";
const coversOf = (ids: readonly string[]): Art[] => {
  const step = Math.max(1, Math.floor(ids.length / 4));
  return [0, 1, 2, 3].flatMap((n) => ids[n * step] ?? []).map(trackCover);
};
type ShelfPlaylist = {
  name: string;
  area: string;
  size?: number;
  cover?: Art;
  collage?: Art[];
  mark?: LiquidMark;
  auto?: AutoList;
  smart?: boolean;
  /** The listener's own picture, in place of the drawn art. */
  picture?: Art;
  pinned?: boolean;
  /** The ID of a playlist that takes songs. */
  own?: string;
};
const previewCovers = (seen?: { songs: Playable[] }) => [
  ...new Set((seen?.songs ?? []).flatMap((song) => song.image ?? [])),
];
// The built-in playlists are always there, also while they have no songs.
const autoCards = (): ShelfPlaylist[] =>
  autoLists.map((auto) => {
    const seen = autoPreview(auto.id);
    const covers = previewCovers(seen);
    return {
      name: auto.name,
      area: autoArea(auto),
      size: seen?.total,
      cover: covers[0],
      collage: covers,
      mark: auto.mark,
      auto,
    };
  });
const playlistCardSource = (p: ShelfPlaylist) => ({
  id: p.area === "Loved songs" ? "loved" : p.area.slice("playlist/".length),
  size: p.size,
  query: p.auto || p.smart
    ? { view: "smart" as const, list: p.auto?.id ?? p.area.slice("playlist/".length) }
    : undefined,
  sample: () => {
    if (p.auto) return sampleAuto(p.auto.id);
    if (p.area === "Loved songs") return lovedSongs();
    const playlist = playlistAt(p.area);
    return playlist ? playlistItems(playlist) : [];
  },
});
const smartCard = (p: Playlist): ShelfPlaylist => {
  const seen = smartPreview(p.id);
  const covers = previewCovers(seen);
  return {
    name: p.name,
    area: playlistArea(p.id),
    size: seen?.total,
    cover: covers[0],
    collage: covers,
    smart: true,
    picture: p.cover,
    pinned: p.pinned !== undefined,
  };
};
const serverCards = (): ShelfPlaylist[] =>
  playlists().map((p) =>
    p.rules ? smartCard(p) : ({
      name: p.name,
      area: playlistArea(p.id),
      size: p.count,
      cover: p.tracks[0] ? trackCover(p.tracks[0]) : undefined,
      collage: coversOf(p.tracks),
      picture: p.cover,
      pinned: p.pinned !== undefined,
      own: p.id,
    })
  );
export const shelfPlaylists = (): ShelfPlaylist[] =>
  fixtures()
    ? [
      {
        name: "Loved songs",
        area: "Loved songs",
        size: lovedSongs().length,
        cover: lovedSongs()[0]?.image,
        collage: lovedSongs().slice(0, 4).flatMap((song) => song.image ?? []),
        mark: "heart" as const,
      },
      ...autoCards(),
      ...ownPlaylists().map((p) => {
        const items = playlistItems(p);
        return {
          name: p.name,
          area: playlistArea(p.id),
          size: items.length,
          cover: items[0]?.image,
          collage: items.slice(0, 4).flatMap((i) => i.image ?? []),
        };
      }),
    ]
    : [
      ...serverCards().filter((p) => p.pinned),
      // Until Loved songs arrives, its card has no count, as on its page.
      {
        name: "Loved songs",
        area: "Loved songs",
        size: lovedSection.ready() ? loved().length : undefined,
        cover: undefined,
        collage: coversOf(loved()),
        mark: "heart" as const,
      },
      ...autoCards(),
      ...serverCards().filter((p) => !p.pinned),
    ];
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

const listed = (value: unknown) => typeof value === "object" && value !== null && "listed" in value;
// Moves and removals in one of the listener's playlists, by the songs the
// page shows. Each names its place by the song that follows it, in the
// playlist's own order. The page shows an edit at once and says so once the
// server applied it. Removal offers Undo, which puts the song back there.
function playlistEditor(list: () => Playlist | undefined, songs: () => readonly Playable[]) {
  const over = signal<{ at: number; below: boolean } | null>(null);
  const from = (value: unknown) =>
    listed(value) ? songs().findIndex((s) => s.id === (value as { listed: string }).listed) : -1;
  // The song shown at `index` takes the place of the one shown at `to`.
  const move = (index: number, to: number, said?: string) => {
    const l = list();
    const all = songs();
    if (!l || index === to || !all[index] || !all[to]) return;
    const target = trackId(all[to]);
    const before = to > index ? (l.tracks[l.tracks.indexOf(target) + 1] ?? null) : target;
    void moveInPlaylist(l.id, trackId(all[index]), before).then((failed) =>
      tell(failed, "", () => said && notify(said))
    );
  };
  const remove = (song: Playable) => {
    const l = list();
    const track = trackId(song);
    if (!l || !l.tracks.includes(track)) return;
    const before = followingTrack(l.id, track);
    const removed = () =>
      notify("Removed " + song.title + " from " + l.name, {
        action: {
          label: "Undo",
          run: () => void insertIntoPlaylist(l.id, track, before).then((f) => tell(f)),
        },
      });
    void removeFromPlaylist(l.id, track).then((failed) => tell(failed, "", removed));
  };
  return { list, songs, over, from, move, remove };
}
type PlaylistEditor = ReturnType<typeof playlistEditor>;

// A song in one of the listener's playlists. It moves by drag, or with Move
// up and Move down in its menu, and leaves with the button beside it.
function PlaylistRow(
  p: {
    edit: PlaylistEditor;
    song: Playable;
    index: number;
    press: () => void;
    selection: TrackSelection;
  },
) {
  const edit = p.edit;
  const step = (by: number) =>
    edit.move(p.index, p.index + by, "Moved " + p.song.title + (by < 0 ? " up" : " down"));
  return (
    <View
      testID={"listed-" + p.song.id}
      dragValue={{ listed: p.song.id, songs: [trackId(p.song)] }}
      dragPreview={<DragLabel text={p.song.title} />}
      canDrop={listed}
      onDragOver={(e) => edit.over.set({ at: p.index, below: edit.from(e.value) < p.index })}
      onDragLeave={() => {
        if (edit.over()?.at === p.index) edit.over.set(null);
      }}
      onDrop={(e) => {
        edit.over.set(null);
        const from = edit.from(e.value);
        if (from >= 0) edit.move(from, p.index);
      }}
      style={row}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <TrackRow
          number={p.index + 1}
          item={p.song}
          showArt
          columns
          press={p.press}
          selection={p.selection}
          fixed
          more={() => (
            <>
              {p.index > 0 ? <Action icon="sort" label="Move up" run={() => step(-1)} /> : null}
              {p.index < edit.songs().length - 1
                ? <Action icon="sort" label="Move down" run={() => step(1)} />
                : null}
              <Action icon="close" label="Remove from playlist" run={() => edit.remove(p.song)} />
            </>
          )}
        />
      </View>
      <View style={[center, { alignSelf: "stretch", borderBottomWidth: 1, borderColor: ink.rule }]}>
        <Circle
          id={"playlist-remove-" + p.song.id}
          label={"Remove " + p.song.title + " from this playlist"}
          icon="close"
          size={15}
          color={ink.muted}
          press={() => edit.remove(p.song)}
        />
      </View>
      {edit.over()?.at === p.index ? <DropLine below={edit.over()!.below} /> : null}
    </View>
  );
}
// Column labels above a playlist's rows, with room for the remove buttons.
export function PlaylistHeader(p: { own: boolean; sort?: TrackSortControls }) {
  return (
    <View style={[row, { paddingHorizontal: inset() }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <TrackHeader showArt columns sort={p.sort} />
      </View>
      {p.own
        ? <View style={{ width: 44, height: 36, borderBottomWidth: 1, borderColor: ink.rule }} />
        : null}
    </View>
  );
}

// Rename and Delete for one of the listener's playlists. Delete asks first,
// returns to the previous page, and offers Undo.
function PlaylistMenu(p: { list: () => Playlist }) {
  const renaming = signal(false);
  const editing = signal<"" | "details" | "sync" | "plex">("");
  const link = untracked(plexOpen) && !untracked(fixtures)
    ? live(() => readLink(untracked(p.list).id))
    : undefined;
  const fromPlex = computed(() => link?.data()?.service === "plex");
  const confirm = confirmation();
  const rename = async (name: string) => {
    const { id, name: before } = untracked(p.list);
    if (name.trim() === before) return null;
    const failed = await renamePlaylist(id, name);
    if (failed) return failed;
    const after = untracked(playlists).find((l) => l.id === id)?.name ?? name.trim();
    notify("Renamed " + before + " to " + after, {
      action: { label: "Undo", run: () => void renamePlaylist(id, before).then((f) => tell(f)) },
    });
    return null;
  };
  const change = async (run: (id: string) => ReturnType<typeof renamePlaylist>) =>
    tell(await run(untracked(p.list).id));
  const remove = () => {
    const { id, name, count: songs, rules } = untracked(p.list);
    confirm.ask({
      title: "Delete playlist",
      text: "Delete " + name + (rules ? "" : " (" + count(songs, "song") + ")") +
        "? The songs stay in your library.",
      action: "Delete playlist",
      run: async () => {
        if (nav.canBack()) nav.back();
        else openSection("Music");
        const gone = await deletePlaylist(id);
        if ("text" in gone) return tell(gone, "Could not delete " + name + ". ");
        notify("Deleted " + name, {
          action: {
            label: "Undo",
            run: () => void restorePlaylist(gone.list, gone.index).then((f) => tell(f)),
          },
        });
      },
    });
  };
  return (
    <>
      <MoreActions id="playlist-actions" label={"More actions for " + p.list().name}>
        <Action icon="queue" label="Rename" run={() => renaming.set(true)} />
        {fixtures() ? null : (
          <>
            <Action
              icon="edit"
              label="Description and tags"
              run={() => editing.set("details")}
            />
            {fromPlex()
              ? <Action icon="restart" label="Sync with Plex" run={() => editing.set("plex")} />
              : null}
            {p.list().rules || fromPlex() ? null : (
              <Action
                icon="restart"
                label="Sync with ListenBrainz"
                run={() => editing.set("sync")}
              />
            )}
            <Action
              icon="pin"
              label={p.list().pinned === undefined ? "Pin" : "Unpin"}
              run={() => void change(p.list().pinned === undefined ? pinPlaylist : unpinPlaylist)}
            />
            {p.list().pinned
              ? (
                <Action
                  icon="sort"
                  label="Move up"
                  run={() => {
                    const { id, pinned } = untracked(p.list);
                    const above = untracked(playlists).find((l) => l.pinned === pinned! - 1)?.id;
                    void change(() => pinPlaylist(id, above));
                  }}
                />
              )
              : null}
            <Action
              icon="grid"
              label={p.list().cover ? "Change cover" : "Add a cover"}
              run={() => void chooseCover(untracked(p.list))}
            />
            {p.list().cover
              ? (
                <Action
                  icon="close"
                  label="Remove cover"
                  run={() => void removeCover(untracked(p.list))}
                />
              )
              : null}
          </>
        )}
        {fixtures() ? null : (
          <Action
            icon="right"
            label="Export as M3U8"
            run={() => void exportPlaylist(untracked(p.list))}
          />
        )}
        <Action danger icon="close" label="Delete playlist" run={remove} />
      </MoreActions>
      {renaming()
        ? (
          <PlaylistName
            title="Rename playlist"
            action="Rename"
            initial={untracked(() => p.list().name)}
            except={untracked(p.list).id}
            close={() => renaming.set(false)}
            save={rename}
          />
        )
        : null}
      {editing() === "details"
        ? <DescribePlaylist list={untracked(p.list)} close={() => editing.set("")} />
        : null}
      {editing() === "sync"
        ? <SyncPlaylist list={untracked(p.list)} close={() => editing.set("")} />
        : null}
      {editing() === "plex"
        ? (
          <PlexPlaylist
            list={untracked(p.list)}
            close={() => {
              editing.set("");
              void link?.refresh();
            }}
          />
        )
        : null}
      {confirm.view()}
    </>
  );
}
// The playlists could not be read: why, and Retry.
function ProfileProblem(p: { problem: string; retry: () => void }) {
  return (
    <Notice
      id="music-profile-error"
      tone="poor"
      text={"Could not load your playlists. " + p.problem}
      action={<Retry small id="music-profile-retry" icon="restart" label="Retry" press={p.retry} />}
    />
  );
}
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
const mixCount = () => (fixtures() ? mixes().length : serverMixes().length);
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
export function shuffleLibrary() {
  const source = { name: "All songs", open: () => openLibrary({ group: "songs" }) };
  if (fixtures()) shuffle(libraryTracks(), source);
  else void playFrom("shuffle", () => serverShuffle(), source);
}
export function shuffle(items: Playable[], source?: QueueSource) {
  const songs = items.slice();
  for (let i = songs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [songs[i], songs[j]] = [songs[j], songs[i]];
  }
  start(songs, 0, true, { source });
}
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

/** The ID that shapes a playlist's art, the same on its card and its page. */
const artId = (
  area: string,
) => (area === "Loved songs" ? "loved" : area.replace(/^playlist\//, ""));

export function PlaylistCard(p: { list: ShelfPlaylist }) {
  // Built-in playlists have their art before they have songs.
  const drawn = computed(() => !p.list.picture && (!!p.list.mark || !!p.list.size));
  return (
    <Card
      id={"playlist-" + p.list.name}
      shape="square"
      title={p.list.name}
      subtitle={p.list.size !== undefined
        ? count(p.list.size, "song")
        : lovedSection.problem()
        ? "Could not load"
        : "Loading…"}
      src={p.list.picture ?? p.list.cover}
      collage={p.list.picture ? undefined : p.list.collage}
      icon={p.list.area === "Loved songs" ? "heart" : "queue"}
      art={drawn()
        ? (over) => (
          <LiquidArt
            id={artId(p.list.area)}
            covers={p.list.collage ?? []}
            collage={p.list.collage ?? []}
            mark={p.list.mark}
            titled
            still={!over()}
          />
        )
        : undefined}
      music={playlistCardSource(p.list)}
      press={() => openSection("Music", p.list.area)}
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

// Music cards keep the title on the art, as the old client did, with the
// release type flagged in the corner when it is not an album. A secondary
// click opens the album's actions; its page has a control for each.
export function AlbumCard(p: { artist: Artist; album: Album; credits?: boolean }) {
  const playbackSource = (): QueueSource => {
    const page = current();
    if (page.route.page === "section" && page.route.name === "Search") {
      return queueSourceForPage(page.query ? `Search for “${page.query}”` : "Search");
    }
    const { artist, album } = p;
    return { name: album.title, open: () => openAlbum(artist, album) };
  };
  const songs = (then: (items: Playable[]) => void) =>
    withSongs(
      "album-" + p.album.id,
      () => albumQueue(p.artist, p.album),
      () => artistSongs(p.album.id),
      then,
    );
  const card = (
    <Tap
      id={"album-" + p.album.id}
      label={p.album.title + ", " + p.artist.title}
      press={() => openAlbum(p.artist, p.album)}
      hover={lift()}
      style={[motion, {
        width: "100%",
        aspectRatio: 1,
        borderRadius: radius.art,
        overflow: "hidden",
      }]}
    >
      <ArtView src={p.album.cover} fallbackIcon="music" />
      <View
        style={[fill, {
          backgroundImage: ink.bottom,
          justifyContent: "space-between",
          padding: 11,
        }]}
      >
        {p.album.type !== "Album"
          ? (
            <Text
              style={[
                type.mono,
                {
                  alignSelf: "flex-start",
                  color: ink.onArt,
                  fontSize: 9.5,
                  paddingHorizontal: 7,
                  paddingVertical: 3,
                  borderRadius: 4,
                  backgroundColor: ink.badge,
                },
              ]}
            >
              {p.album.type.toUpperCase()}
            </Text>
          )
          : <View />}
        <View style={{ gap: 3 }}>
          <Text style={[type.title, { color: ink.onArt, numberOfLines: 2 }]}>{p.album.title}</Text>
          {/* A long name gives way, so the year stays whole. */}
          <View style={row}>
            <Text
              style={[type.meta, {
                flexShrink: 1,
                fontSize: 12,
                color: ink.onArtSoft,
                numberOfLines: 1,
              }]}
            >
              {p.credits
                ? p.artist.title
                : [p.album.year, count(tracksIn(p.album), "song")].filter(Boolean).join("  ·  ")}
            </Text>
            {p.credits && p.album.year
              ? (
                <Text style={[type.meta, { fontSize: 12, color: ink.onArtSoft }]}>
                  {"  ·  " + p.album.year}
                </Text>
              )
              : null}
          </View>
        </View>
      </View>
    </Tap>
  );
  return (
    <Actions trigger={card}>
      <Action
        icon="play"
        label="Play"
        run={() => {
          const source = playbackSource();
          songs((items) => start(items, 0, true, { album: p.album.id, source }));
        }}
      />
      <Action
        icon="shuffle"
        label="Shuffle"
        run={() => {
          const source = playbackSource();
          songs((items) => shuffle(items, source));
        }}
      />
      {!fixtures()
        ? <Action icon="radio" label="Album radio" run={() => seedRadio(p.album.id)} />
        : null}
      <Action icon="playNext" label="Play next" run={() => songs(addNext)} />
      <Action icon="queue" label="Add to queue" run={() => songs(addToQueue)} />
      <PlaylistActions add={(list) => songs((items) => void addSongs(list, items.map(trackId)))} />
      <Action
        icon={isLovedAlbum(p.album.id) ? "heartFilled" : "heart"}
        label={isLovedAlbum(p.album.id) ? "Remove from loved albums" : "Love album"}
        run={() => void toggleLovedAlbum(p.album.id).then((failed) => tell(failed))}
      />
      <Divider />
      <Action icon="music" label="Open" run={() => openAlbum(p.artist, p.album)} />
      {!onPage(p.artist.id)
        ? <Action icon="user" label="Go to artist" run={() => openTitle(p.artist)} />
        : null}
    </Actions>
  );
}
export function ReleaseRail(p: {
  /** Tells rails on one page apart, since each keeps its own scroll place. */
  id?: string;
  name: string;
  items: { artist: Artist; album: Album }[];
  available: number;
  credits?: boolean;
  note?: string;
  more?: () => void;
}) {
  return (
    <Rail
      foldable
      mono
      note={p.note}
      id={p.id ?? "releases"}
      title={p.name}
      more={p.more ?? (p.credits ? () => openSection("Music", "Albums") : undefined)}
      items={p.items}
      itemWidth={cardWidth(p.available, true)}
      keyOf={(t) => t.album.id}
      cell={(t) => <AlbumCard album={t.album} artist={t.artist} credits={p.credits} />}
    />
  );
}

function DiscoverMusic() {
  const query = signal("");
  const loading = signal(false);
  const result = signal<Playable[]>([]);
  const reason = signal("");
  const track = () => activeAudio()?.item.kind === "track" ? activeAudio()!.item.id : undefined;
  let turn = 0;
  async function search(seed?: string) {
    const text = query().trim();
    if (!seed && !text) return;
    const version = sessionVersion();
    const token = ++turn;
    const current = () => version === sessionVersion() && token === turn;
    loading.set(true);
    result.set([]);
    reason.set("");
    try {
      let items: Playable[];
      let explanation: string;
      if (fixtures()) {
        const words = text.toLowerCase().split(/\s+/);
        items = artists().filter((artist) =>
          words.every((word) => artist.genres.some((genre) => genre.toLowerCase().includes(word)))
        )
          .flatMap(artistTracks).slice(0, 30);
        explanation = "Sample genres · " + text;
      } else {
        const matches = seed ? await sonicNeighbors(seed) : undefined;
        if (!current()) return;
        const response = matches
          ? {
            ids: matches.map((m) => m.id),
            reason: matches[0]?.reason ?? "Similar sound",
            approximate: matches[0]?.approximate,
          }
          : await findMusic(text);
        if (!current()) return;
        items = response.ids.length ? tracksOf(await hydrate(response.ids)) : [];
        explanation = response.reason +
          (response.approximate === true
            ? " · Approximate matches"
            : response.approximate === false
            ? " · Exact search"
            : "");
      }
      if (!current()) return;
      result.set(items);
      reason.set(items.length ? explanation : "No matches. Try a broader style or mood.");
    } catch (e) {
      if (current()) {
        reason.set(
          seed ? "No similar songs available right now." : "Could not find songs. " + describe(e),
        );
      }
    } finally {
      if (current()) loading.set(false);
    }
  }
  return (
    <View style={{ paddingHorizontal: inset(), paddingTop: compact() ? 22 : 30, gap: 10 }}>
      <View style={[row, { minHeight: 34, gap: 10 }]}>
        <Heading title="Find a sound" mono />
        <View style={{ flex: 1, height: 1, backgroundColor: ink.rule }} />
      </View>
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <Input
          accessibilityLabel="Find music by sound"
          value={query()}
          onChange={(e) => {
            ++turn;
            loading.set(false);
            result.set([]);
            reason.set("");
            query.set(e.value);
          }}
          onSubmit={() => void search()}
          placeholder={fixtures() ? "Search sample genres" : "Calm jazz under 100 BPM in A minor"}
          style={{
            minWidth: 180,
            flex: 1,
            height: 44,
            color: ink.text,
            paddingHorizontal: 12,
            backgroundColor: ink.raised,
            borderRadius: radius.card,
          }}
        />
        <Button
          small
          label={loading() ? "Finding…" : "Find songs"}
          disabled={loading() || !query().trim()}
          press={() => void search()}
        />
        {track()
          ? (
            <Button
              small
              quiet
              label="Similar to now playing"
              disabled={loading()}
              press={() => void search(track())}
            />
          )
          : null}
      </View>
      {reason() ? <Text style={type.meta}>{reason()}</Text> : null}
      {result().length
        ? (
          <>
            <View style={[row, { gap: 8 }]}>
              <Button
                primary
                small
                icon="play"
                label={"Play " + count(result().length, "song")}
                press={() =>
                  start(result(), 0, true, { source: queueSourceForPage("Find a sound") })}
              />
              <Button small icon="queue" label="Add to queue" press={() => addToQueue(result())} />
            </View>
            <Each of={result().slice(0, 5)} key={(item) => item.id}>
              {(item, index) => (
                <TrackRow
                  number={index() + 1}
                  item={item()}
                  showArt
                  press={() =>
                    start(result(), index(), true, { source: queueSourceForPage("Find a sound") })}
                />
              )}
            </Each>
          </>
        )
        : null}
    </View>
  );
}

// Home shows the mixes. Stations adds Find a sound below them.
function Mixes(p: { discover?: boolean }) {
  return (
    // Native Shell loses the first change inside a component that is a branch at the
    // root of a fragment, so a view holds the branches.
    <View>
      <MixRow />
      {p.discover ? <DiscoverMusic /> : null}
    </View>
  );
}
const mixWidth =
  () => (compact() ? 172 : Math.min(217, Math.max(172, (mainWidth() - inset() * 2) / 4.8)));
// Each mix shows the covers of the albums it draws on, as Hibiki shows them.
function MixRow() {
  // Without mixes there is no row, only while they load.
  const shown = computed(() => mixesAwaited() || mixEntries().length > 0);
  return <View>{shown() ? <MixRail /> : null}</View>;
}
function MixRail() {
  return (
    <Rail
      foldable
      mono
      note={fixtures() ? "rotates daily" : undefined}
      title="Mixes for you"
      id="mixes"
      items={mixesAwaited() && !serverMixes().some((m) => m.available) ? [] : mixEntries()}
      waiting={mixesAwaited()}
      keyOf={(m) => m.id}
      extra={fixtures() ? undefined : (
        <Button
          small
          quiet
          id="new-mixes"
          icon="restart"
          label={drawing() ? "Making…" : "New mixes"}
          disabled={drawing()}
          press={() => void newMixes()}
        />
      )}
      more={() => openSection("Music", "Stations")}
      itemWidth={mixWidth()}
      cell={(mix) => <MixCard mix={mix} look={mixLook(mix.id)} />}
    />
  );
}
/** The page of a mix by its ID, also after a restart, when the mixes are still on their way. */
function MixAt(p: { id: string }) {
  const mix = () => mixEntries().find((m) => m.id === p.id);
  const found = computed(() => !!mix());
  const waiting = computed(() => !fixtures() && (mixesLoading() || drawing()));
  const failed = computed(() => !!mixesProblem());
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {found() ? <MixPage mix={mix()!} look={mixLook(p.id)} shuffle={shuffle} /> : (
        <Page flush>
          <View
            style={{
              paddingHorizontal: inset(),
              paddingTop: 26,
              gap: 12,
              alignItems: "flex-start",
            }}
          >
            {waiting()
              ? (
                <Text
                  accessibilityState={{ busy: true }}
                  style={[type.mono, { color: ink.accent }]}
                >
                  LOADING MIX…
                </Text>
              )
              : failed()
              ? <Text style={type.body}>{"Could not load this mix. " + mixesProblem()}</Text>
              : <Text style={type.page}>This mix is over</Text>}
            {waiting()
              ? null
              : failed()
              ? <Button id="mix-retry" label="Retry" press={loadMixes} />
              : <Button label="Show other mixes" press={() => openSection("Music", "Stations")} />}
          </View>
        </Page>
      )}
    </View>
  );
}
// An artist with its actions on a secondary click; its page has a control
// for each.
export function ArtistTile(p: { artist: Artist; played?: boolean }) {
  const key = "artist-" + p.artist.id;
  const songs = (then: (items: Playable[]) => void) =>
    withSongs(key, () => artistTracks(p.artist), () => artistQueue(p.artist.id), then);
  const tile = (
    <Tap
      label={p.artist.title}
      id={"artist-" + p.artist.id}
      press={() => openTitle(p.artist)}
      style={[motion, {
        width: "100%",
        aspectRatio: 1,
        overflow: "hidden",
        borderRadius: radius.art,
      }]}
      hover={lift()}
    >
      <ArtView src={p.artist.portrait} fallbackIcon="user" />
      <View
        style={[fill, {
          backgroundImage: ink.bottom,
          justifyContent: "flex-end",
          padding: 12,
          gap: 3,
        }]}
      >
        <Text style={[type.title, { numberOfLines: 1 }]}>{p.artist.title}</Text>
        <Text style={[type.meta, { fontSize: 12, color: ink.onArtSoft, numberOfLines: 1 }]}>
          {fixtures()
            ? count(p.artist.albums.length, "release") + " · " +
              count(artistTracks(p.artist).length, "song")
            : p.played
            ? count(p.artist.server?.play_count ?? 0, "play")
            : releasesOf(p.artist)
            ? count(releasesOf(p.artist), "release")
            : "Guest on songs"}
        </Text>
      </View>
    </Tap>
  );
  return (
    <ArtistActions artist={p.artist} trigger={tile} songs={songs}>
      <Action
        icon="shuffle"
        label="Shuffle"
        run={() => {
          const artist = p.artist;
          const source = { name: artist.title, open: () => openTitle(artist) };
          if (fixtures()) shuffle(artistTracks(artist), source);
          else void playFrom(key, () => serverShuffle(artist.id), source);
        }}
      />
    </ArtistActions>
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
export type SongListKind = "all" | "loved" | "genre";
const songOrders: Record<TrackSortKey, TrackSort["order"]> = {
  title: "asc",
  artist: "asc",
  album: "asc",
  year: "desc",
  duration: "asc",
  added: "desc",
};
const songSortKey = (key: unknown): key is TrackSortKey =>
  typeof key === "string" && Object.hasOwn(songOrders, key);
const songSorts = new Map<SongListKind, TrackSort>();

export function useSongSort(
  kind: SongListKind,
  reset: () => void,
  initial?: string | null,
): TrackSortControls {
  const key = "heya.music.songSort." + kind;
  const fallback: TrackSort = songSortKey(initial)
    ? { key: initial, order: songOrders[initial] }
    : { key: "title", order: "asc" };
  const picked = signal<TrackSort | undefined>(songSorts.get(kind));
  if (!untracked(picked)) {
    let alive = true;
    cleanup(() => {
      alive = false;
    });
    void Storage.getItem(key).catch(() => null).then((value) => {
      if (!alive || untracked(picked)) return;
      const [sort, order] = value?.split(":") ?? [];
      if (songSortKey(sort) && (order === "asc" || order === "desc")) {
        songSorts.set(kind, { key: sort, order });
      }
      picked.set(songSorts.get(kind) ?? fallback);
    });
  }
  return {
    picked,
    choose(sort) {
      const current = untracked(picked) ?? fallback;
      const order = sort === current.key
        ? (current.order === "asc" ? "desc" : "asc")
        : songOrders[sort];
      const next = { key: sort, order } satisfies TrackSort;
      reset();
      songSorts.set(kind, next);
      picked.set(next);
      void Storage.setItem(key, sort + ":" + order).catch(() => {});
    },
  };
}

/** The entries of a playlist from elsewhere that have no song here, at their place. */
function MissingRows(p: { songs: () => MissingSong[] }) {
  return (
    <View>
      <Each of={p.songs()} key={(m) => String(m.position)}>
        {(m) => <MissingRow song={m()} />}
      </Each>
    </View>
  );
}

// A server page owns the sorted sequence, including the pages added on scroll.
function ServerTracks(p: {
  title: string;
  query: BrowseQuery;
  size: number;
  list?: () => Playlist | undefined;
  loved?: boolean;
  /** Songs that rules pick. The server keeps their order and count. */
  auto?: AutoList | SoundList;
  sortKind?: SongListKind;
}) {
  const page = untracked(current);
  const sort = p.sortKind
    ? useSongSort(p.sortKind, () => {
      page.offsets.songs = 0;
    }, p.query.sort)
    : undefined;
  const typed = signal("");
  // The server searches a playlist, once the listener pauses.
  const words = signal("");
  const search = (text: string) => {
    typed.set(text);
    clearTimeout(waiting);
    waiting = setTimeout(() => words.set(untracked(typed).trim()), text ? 250 : 0);
  };
  let waiting: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(waiting));
  const query = (): BrowseQuery => {
    const picked = sort?.picked();
    const asked = words() ? { ...p.query, q: words() } : p.query;
    return picked ? { ...asked, sort: picked.key, order: picked.order } : asked;
  };
  const state = useBrowseList({
    query: () => !sort || sort.picked() ? query() : undefined,
    pick: playlistPage,
    key: (song) => song.id,
    place: page,
  });
  const ready = computed(() => !!state.first());
  const own = () => p.list?.();
  // A new copy of the playlist from the server keeps the same page and menu.
  const mine = computed(() => !!own());
  /** Rules pick the songs, here and in the automatic lists. */
  const smart = computed(() => !!own()?.rules);
  const ruled = () => !!p.auto || smart();
  const section = p.loved ? lovedSection : playlistSection;
  // Until the section arrives, the rows show as the server sends them, with
  // no count; a failed read offers Retry.
  const profiled = !p.auto;
  const known = () => profiled && !smart() ? section.ready() : state.first()?.total != null;
  if (profiled && !untracked(section.ready)) void section.load();
  const members = computed(
    () => (known() && !ruled() ? (own()?.tracks ?? (p.loved ? loved() : undefined)) : undefined),
  );
  effect(() => {
    section.revision();
    const rules = own()?.rules;
    const now = rules ? JSON.stringify(rules) : members()?.join("\n");
    untracked(() => {
      if (now === undefined || section.busy()) return;
      const read = shownMembers.get(page);
      shownMembers.set(page, now);
      if (read !== undefined && read !== now) state.reload();
    });
  });
  const items = computed(() => {
    const rows = state.rows();
    const list = members();
    if (!list) return rows;
    const at = new Map(list.map((id, i) => [id, i]));
    let last = -1;
    for (let i = 0; i < rows.length; i++) {
      const n = at.get(trackId(rows.at(i)));
      if (n === undefined || (!sort && n < last)) {
        const shown = rows.slice().filter((song) => at.has(trackId(song)));
        if (!sort) shown.sort((a, b) => at.get(trackId(a))! - at.get(trackId(b))!);
        return new Rows(shown);
      }
      last = n;
    }
    return rows;
  });
  const edit = playlistEditor(own, () => items().slice());
  const selection = useTrackSelection(() => items().slice(), {
    query,
    complete: state.done,
    revision: () => members()?.join("\n") ?? "",
  });
  const artKey = () => (p.auto ? autoArea(p.auto) : own()?.id ?? "loved");
  // An automatic list takes its colors from its first page.
  const songIds = () =>
    ruled()
      ? state.first()?.tracksOn("results").map(trackId) ?? []
      : own()?.tracks ?? (p.loved ? loved() : []);
  const covers = computed(() => coversOf(songIds()));
  const chosen = computed(() => pickedSongs(artKey(), songIds()));
  const picked = computed(() => chosen().map(trackCover));
  // The length of the whole playlist, kept while a search shows part of it.
  let whole: number | undefined;
  const runtime = computed(() => {
    const first = state.first();
    if (first && !words()) whole = first.page?.duration_ms ?? undefined;
    return whole;
  });
  let gone = 0;
  /** The entries without a song here, kept while a search shows part of the list. */
  const missing = computed(() => {
    const first = state.first();
    if (first && !words()) gone = first.page?.missing_count ?? 0;
    return gone;
  });
  let length: number | undefined;
  /** The songs in the whole list, kept while a search shows part of it. */
  const size = computed(() => {
    const first = state.first();
    if (ruled() && first && !words()) length = first.total ?? 0;
    return ruled() ? length ?? 0 : p.size;
  });
  const source = () => queueSourceForPage(p.title);
  // Found songs play as a list of their own: the page's cursor would go on with the search.
  const play = (index: number) => {
    const from = untracked(() => items().at(index))?.id;
    // The queue cannot continue a list of rules, so it takes all of its songs.
    if (untracked(ruled) && !untracked(state.done)) {
      return void playFrom(
        "smart",
        () => collectTracks(untracked(query)),
        (all) =>
          start(all, Math.max(0, all.findIndex((song) => song.id === from)), true, {
            source: source(),
          }),
      );
    }
    start(
      untracked(words) || untracked(ruled)
        ? items().slice().map((song) => ({ ...song }))
        : items().slice(),
      index,
      true,
      { source: source() },
    );
  };
  return (
    <List
      testID="songs"
      each={items()}
      keyExtractor={(song) => song.id}
      estimatedItemSize={62}
      style={{ flex: 1 }}
      contentOffset={{ y: page.offsets.songs ?? 0 }}
      onScroll={(e) => {
        page.offsets.songs = e.offset.y;
      }}
      onLoadMore={state.loadMore}
      contentStyle={{ paddingBottom: 30 }}
      header={
        <View>
          <PlaylistHero
            title={p.title}
            about={own()?.description}
            tags={own()?.tags}
            eyebrow={p.loved
              ? "LOVED SONGS"
              : p.auto
              ? p.auto.text.toUpperCase()
              : smart()
              ? "SMART PLAYLIST"
              : "PLAYLIST"}
            backdrop={state.rows().slice(0, 12).find((song) => song.artist?.backdrop)?.artist
              ?.backdrop}
            cover={own()?.cover ?? picked()[0]}
            art={
              <PlaylistArt
                id={artKey()}
                picture={own()?.cover}
                covers={picked()}
                collage={covers()}
                mark={p.loved ? "heart" : p.auto?.mark}
                size={compact() ? 104 : 224}
              />
            }
            facts={[
              { label: "SONGS", value: known() ? size().toLocaleString() : "…" },
              ...(runtime() ? [{ label: "RUNTIME", value: spoken(runtime()!) }] : []),
              ...(missing()
                ? [{ label: "NOT IN YOUR LIBRARY", value: missing().toLocaleString() }]
                : []),
            ]}
            query={typed()}
            search={search}
            actions={
              <>
                {size() || items().length
                  ? (
                    <>
                      <Button
                        primary
                        icon="play"
                        label="Play"
                        disabled={!items().length}
                        press={() => play(0)}
                      />
                      <Button
                        icon="shuffle"
                        label="Shuffle"
                        disabled={!!busy()}
                        press={() =>
                          ruled()
                            ? void playFrom("shuffle", () => collectTracks(p.query), (all) =>
                              shuffle(all, source()))
                            : void playFrom(
                              "shuffle",
                              () =>
                                shuffledSongs(p.query),
                              source(),
                            )}
                      />
                      <Button
                        id="playlist-radio"
                        icon="radio"
                        label="Radio"
                        disabled={!!busy() || !songIds().length}
                        press={() =>
                          playlistRadio(songIds(), {
                            name: p.title + " radio",
                            open: source().open,
                          })}
                      />
                    </>
                  )
                  : null}
                {p.auto && "rules" in p.auto
                  ? (
                    <Button
                      id="use-rules"
                      icon="equalizer"
                      label="Make a smart playlist"
                      press={() => startSmart((p.auto as SoundList).rules)}
                    />
                  )
                  : null}
                {smart()
                  ? (
                    <Button
                      id="edit-rules"
                      icon="equalizer"
                      label="Edit rules"
                      press={() => openSection("Music", smartArea(own()!.id))}
                    />
                  )
                  : null}
                {mine() ? <PlaylistMenu list={() => own()!} /> : null}
              </>
            }
          />
          <TrackSelectionBar
            selection={selection}
            inset={inset()}
            empty={!items().length}
            extra={<ColumnsButton />}
          />
          <PlaylistHeader own={mine() && !smart()} sort={sort} />
        </View>
      }
      footer={
        <View style={{ paddingHorizontal: inset() }}>
          {!ready()
            ? <PageStatus state={state} />
            : !items().length && known() && !words() && missing()
            ? <MissingRows songs={() => state.first()?.page?.missing ?? []} />
            : !items().length && known()
            ? (
              <Text style={[type.body, { paddingTop: 16 }]}>
                {words()
                  ? "No songs match this search."
                  : p.auto && "rules" in p.auto
                  ? "No songs have this sound now."
                  : p.auto
                  ? "Nothing here yet. This list fills itself as you listen."
                  : smart()
                  ? "No songs match these rules now."
                  : p.loved
                  ? "Songs that you love appear here. Press the heart beside a song."
                  : "This playlist has no songs on this server yet."}
              </Text>
            )
            : <ListEnd state={state} />}
          {profiled && section.problem()
            ? (
              <ProfileProblem
                problem={section.problem()}
                retry={() => void section.load()}
              />
            )
            : null}
        </View>
      }
    >
      {(item, index) => (
        <View style={{ paddingHorizontal: inset() }}>
          {gapsAt(item())?.before.length
            ? <MissingRows songs={() => gapsAt(item())?.before ?? []} />
            : null}
          {mine() && !smart()
            ? (
              <PlaylistRow
                edit={edit}
                selection={selection}
                song={item()}
                index={index()}
                press={() => play(index())}
              />
            )
            : (
              <TrackRow
                number={index() + 1}
                item={item()}
                showArt
                columns
                selection={selection}
                press={() => play(index())}
              />
            )}
          {gapsAt(item())?.after.length
            ? (
              <MissingRows songs={() => gapsAt(item())?.after ?? []} />
            )
            : null}
        </View>
      )}
    </List>
  );
}
/** The members a playlist page last showed, so a return reads its rows again after an edit elsewhere. */
const shownMembers = new WeakMap<object, string>();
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
                              value: spoken(songs().reduce((t, x) => t + x.duration, 0) * 1000),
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
