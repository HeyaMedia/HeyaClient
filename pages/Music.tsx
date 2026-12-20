import { Image, List, Text, View, computed, effect, signal, untracked, type JSX } from "nsh";
import { Input } from "nsh/base";
import { albumQueue, type Playable } from "../library";
import { activeAudio, findMusic, similar as sonicNeighbors, sourceQuality } from "../api/music";
import { musicExtension, type MusicSource } from "../api/profile";
import { engineFormat, isMusic, musicProcessing, nativeActive } from "../player/audio";
import { describe, fixtures, request, sessionVersion } from "../api/client";
import {
  albums,
  artists,
  browse,
  home,
  hydrate,
  songs as libraryTracks,
  songPage,
  songQueue,
  total,
  type BrowseQuery,
  type PageModel,
} from "../api/catalog";
import { Rows, useBrowseList, useBrowseRecords } from "../api/browseList";
import type { Art, Artist, Album } from "../model";
import {
  current,
  deletePlaylist,
  followingTrack,
  insertIntoPlaylist,
  isLoved,
  loved,
  lovedSection,
  moveInPlaylist,
  nav,
  openAlbum,
  openLibrary,
  openSection,
  openTitle,
  playlistArea,
  playlistSection,
  playlists,
  playing,
  queueSection,
  serverQueue,
  removeFromPlaylist,
  renamePlaylist,
  restorePlaylist,
  start,
  trackId,
  type Playlist,
} from "../store";
import { cardWidth, center, compact, fill, gap, ink, inset, mainWidth, radius, reduceTransparency, row, tileWidth, type } from "../theme";
import { ArtView, Button, Circle, Tap } from "../components/Controls";
import {
  Action,
  Actions,
  Card,
  Divider,
  MoreActions,
  PlaylistActions,
  addNext,
  addSongs,
  addToQueue,
  lift,
  tell,
  motion,
  onPage,
} from "../components/Cards";
import { Page, Rail } from "../components/Layout";
import { Icon } from "../components/Icon";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import { TrackHeader, TrackRow } from "../components/Tracks";
import { Ledger, type Cell } from "../components/Details";
import { ListEnd, PageStatus } from "../components/BrowseControls";
import { notify } from "../components/Toast";
import { DragLabel, DropLine, PlaylistName } from "../player/Player";
import { BrowseLoadState } from "./Library";
import { Notice, confirmation } from "./admin/parts";

const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
const artistTracks = (a: Artist) => a.albums.flatMap((album) => albumQueue(a, album));

// The dashboard owns the library summary. Detail screens also have Home's sidebar.
const totals = (model?: PageModel) =>
  fixtures()
    ? { artists: artists().length, albums: albums().length, songs: libraryTracks().length }
    : model?.page?.music ?? { artists: total("artist", 0), albums: total("album", 0), songs: total("track", 0) };
/** Releases and tracks of an artist or album, from the server's child counts when it has them. */
export const releasesOf = (a: Artist) => a.server?.children ?? a.albums.length;
export const tracksIn = (album: Album) => (fixtures() ? album.tracks.length : (album.server?.children ?? album.tracks.length));

const tracksOf = (model: { tracksOn: (key: string) => Playable[] }) => model.tracksOn("results");
/** Up to a hundred songs in random order, from one artist or the whole library. */
export const serverShuffle = (artist?: string, library_id?: string) =>
  browse({ view: "shuffle", group: "songs", id: artist, library_id, limit: 100 }).then(tracksOf);
/** An artist's or album's songs in release and track order. */
export const artistSongs = (artist: string) =>
  songQueue({ view: "library", group: "songs", sort: "sequence", id: artist, limit: 100 });
async function mixQueue(mix: string, seed?: string) {
  const ids = await request<string[]>(
    "GET",
    "/v1/music/queue?mix=" + encodeURIComponent(mix) + (seed ? "&seed_id=" + encodeURIComponent(seed) : "") + "&limit=50",
  );
  return ids.length ? tracksOf(await hydrate(ids)) : [];
}

export function seedRadio(id: string) {
  void playFrom("radio", () => mixQueue("radio", id));
}

// A play action that needs the server: one at a time, with its state and
// any refusal shown in the music frame.
const busy = signal("");
const problem = signal("");
export async function playFrom(key: string, load: () => Promise<Playable[]>, then: (items: Playable[]) => void = (items) => start(items, 0, true)) {
  if (untracked(busy)) return;
  const version = untracked(sessionVersion);
  busy.set(key);
  problem.set("");
  try {
    const items = await load();
    if (version !== untracked(sessionVersion)) return;
    if (items.length) then(items);
    else problem.set("There is nothing to play here yet.");
  } catch (e) {
    if (version === untracked(sessionVersion)) problem.set(describe(e));
  } finally {
    busy.set("");
  }
}
export const working = (key: string) => busy() === key;
// A card's menu acts on all of its songs: the sample's at once, or the
// server's once loaded, since a server card holds only a preview.
function withSongs(key: string, sample: () => Playable[], server: () => Promise<Playable[]>, then: (items: Playable[]) => void) {
  if (fixtures()) then(sample());
  else void playFrom(key, server, then);
}

/** A mix the server keeps for this account (GET /v1/music/mixes). */
interface ServerMix {
  id: string;
  title: string;
  description: string;
  available: boolean;
}
const serverMixes = signal<ServerMix[]>([]);
let mixesFor = -1;
function loadMixes() {
  const version = untracked(sessionVersion);
  if (mixesFor === version) return;
  mixesFor = version;
  serverMixes.set([]);
  void request<ServerMix[]>("GET", "/v1/music/mixes")
    .then((list) => {
      if (untracked(sessionVersion) === version) serverMixes.set(list);
    })
    .catch(() => {
      if (untracked(sessionVersion) === version) mixesFor = -1;
    });
}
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
    return members.length === ids.length && items.length ? [{ name, members, items, cover: items[0].image }] : [];
  }),
);
const lovedSongs = () => libraryTracks().filter((t) => isLoved(trackId(t)));
const songById = computed(() => new Map(libraryTracks().map((s) => [s.id, s])));
const playlistItems = (p: Playlist) => p.tracks.flatMap((id) => songById().get(id) ?? []);
// Sample playlists whose tracks are all outside this library stay hidden.
// An emptied playlist stays listed.
const ownPlaylists = () => playlists().filter((p) => !p.tracks.length || playlistItems(p).length);
// A playlist page opens by the playlist's ID, so a rename keeps it open.
// Loved songs keeps its name as its area.
const playlistAt = (area: string) => playlists().find((p) => playlistArea(p.id) === area);
type ShelfPlaylist = { name: string; area: string; size?: number; cover?: Art };
const shelfPlaylists = (): ShelfPlaylist[] =>
  fixtures()
    ? [
        { name: "Loved songs", area: "Loved songs", size: lovedSongs().length, cover: lovedSongs()[0]?.image },
        ...ownPlaylists().map((p) => {
          const items = playlistItems(p);
          return { name: p.name, area: playlistArea(p.id), size: items.length, cover: items[0]?.image };
        }),
      ]
    : [
        // Until Loved songs arrives, its card has no count, as on its page.
        {
          name: "Loved songs",
          area: "Loved songs",
          size: lovedSection.ready() ? loved().length : undefined,
          cover: undefined,
        },
        ...playlists().map((p) => ({ name: p.name, area: playlistArea(p.id), size: p.count, cover: undefined })),
      ];
/** Music's own pages, which a playlist's name never replaces. */
const pages = ["Home", "Artists", "Albums", "Songs", "Mixes", "Library", "Loved songs"];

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
      tell(failed, "", () => said && notify(said)),
    );
  };
  const remove = (song: Playable) => {
    const l = list();
    const track = trackId(song);
    if (!l || !l.tracks.includes(track)) return;
    const before = followingTrack(l.id, track);
    const removed = () =>
      notify("Removed " + song.title + " from " + l.name, {
        action: { label: "Undo", run: () => void insertIntoPlaylist(l.id, track, before).then((f) => tell(f)) },
      });
    void removeFromPlaylist(l.id, track).then((failed) => tell(failed, "", removed));
  };
  return { list, songs, over, from, move, remove };
}
type PlaylistEditor = ReturnType<typeof playlistEditor>;

// A song in one of the listener's playlists. It moves by drag, or with Move
// up and Move down in its menu, and leaves with the button beside it.
function PlaylistRow(p: { edit: PlaylistEditor; song: Playable; index: number; press: () => void }) {
  const edit = p.edit;
  const step = (by: number) => edit.move(p.index, p.index + by, "Moved " + p.song.title + (by < 0 ? " up" : " down"));
  return (
    <View
      testID={"listed-" + p.song.id}
      dragValue={{ listed: p.song.id }}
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
          more={() => (
            <>
              {p.index > 0 ? <Action icon="sort" label="Move up" run={() => step(-1)} /> : null}
              {p.index < edit.songs().length - 1 ? <Action icon="sort" label="Move down" run={() => step(1)} /> : null}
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
function PlaylistHeader(p: { own: boolean }) {
  return (
    <View style={[row, { paddingHorizontal: inset() }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <TrackHeader showArt columns />
      </View>
      {p.own ? <View style={{ width: 44, height: 36, borderBottomWidth: 1, borderColor: ink.rule }} /> : null}
    </View>
  );
}

// Rename and Delete for one of the listener's playlists. Delete asks first,
// returns to the previous page, and offers Undo.
function PlaylistMenu(p: { list: () => Playlist }) {
  const renaming = signal(false);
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
  const remove = () => {
    const { id, name, count: songs } = untracked(p.list);
    confirm.ask({
      title: "Delete playlist",
      text: "Delete " + name + " (" + count(songs, "song") + ")? The songs stay in your library.",
      action: "Delete playlist",
      run: async () => {
        if (nav.canBack()) nav.back();
        else openSection("Music");
        const gone = await deletePlaylist(id);
        if ("text" in gone) return tell(gone, "Could not delete " + name + ". ");
        notify("Deleted " + name, {
          action: { label: "Undo", run: () => void restorePlaylist(gone.list, gone.index).then((f) => tell(f)) },
        });
      },
    });
  };
  return (
    <>
      <MoreActions id="playlist-actions" label={"More actions for " + p.list().name}>
        <Action icon="queue" label="Rename" run={() => renaming.set(true)} />
        <Action icon="close" label="Delete playlist" run={remove} />
      </MoreActions>
      {renaming() ? (
        <PlaylistName
          title="Rename playlist"
          action="Rename"
          initial={untracked(() => p.list().name)}
          except={untracked(p.list).id}
          close={() => renaming.set(false)}
          save={rename}
        />
      ) : null}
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
      action={<Button small id="music-profile-retry" icon="restart" label="Retry" press={p.retry} />}
    />
  );
}
// A playlist page before the playlists arrive.
function LoadingPlaylists() {
  if (!untracked(playlistSection.ready)) void playlistSection.load();
  return (
    <View style={{ padding: inset(), gap: 16, alignItems: "flex-start" }}>
      {playlistSection.problem() ? (
        <ProfileProblem problem={playlistSection.problem()} retry={() => void playlistSection.load()} />
      ) : (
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
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 12, alignItems: "flex-start" }}>
        <Text style={type.page}>Playlist not found</Text>
        <Text style={type.body}>This playlist was deleted.</Text>
        <Button label="Go to Music" press={() => openSection("Music")} />
      </View>
    </Page>
  );
}
// The old client's music sidebar: home, the library, stations, playlists,
// and the artists played most recently.
const featuredArtists = (model?: PageModel) => fixtures() ? artists() :
  (model ?? home()).titlesOn("sidebar_artists").filter((t): t is Artist => t.kind === "artist");
const mixCount = () => (fixtures() ? mixes().length : serverMixes().length);
const sections = (model?: PageModel) =>
  (
    [
      { links: [{ name: "Home", icon: "home" }] },
      {
        heading: "Library",
        icon: "music",
        links: [
          { name: "Artists", icon: "user", count: totals(model).artists },
          { name: "Albums", icon: "grid", count: totals(model).albums },
          { name: "Songs", icon: "music", count: totals(model).songs },
        ],
      },
      {
        heading: "Stations",
        icon: "radio",
        links: mixCount() ? [{ name: "Mixes", count: mixCount() }] : [],
      },
      {
        heading: "Playlists",
        links: fixtures()
          ? [
              { name: "Loved songs", icon: "heart", note: lovedSongs().length + " songs" },
              ...ownPlaylists().map((p) => {
                const items = playlistItems(p);
                return { name: p.name, id: playlistArea(p.id), cover: items[0]?.image, note: items.length + " songs" };
              }),
            ]
          : [
              { name: "Loved songs", icon: "heart", note: lovedSection.ready() ? count(loved().length, "song") : "" },
              ...playlists().map((p) => ({
                name: p.name,
                id: playlistArea(p.id),
                icon: "queue" as const,
                note: count(p.count, "song"),
              })),
            ],
      },
      {
        heading: fixtures() ? "Recently played" : "Artists",
        links: (fixtures() ? featuredArtists().slice(0, 4) : featuredArtists(model))
          .map((a) => ({ name: a.title, id: "side-" + a.id, cover: a.portrait })),
      },
    ] satisfies SideGroup[]
  ).filter((group) => group.links.length);
export const shuffleLibrary = () =>
  fixtures() ? shuffle(libraryTracks()) : void playFrom("shuffle", () => serverShuffle());
export function shuffle(items: Playable[]) {
  const songs = items.slice();
  for (let i = songs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [songs[i], songs[j]] = [songs[j], songs[i]];
  }
  start(songs, 0, true);
}
export function Frame(p: { active: string; art?: Art; model?: PageModel; children: JSX.Element }) {
  return (
    <Sidebar
      active={p.active}
      tab="Music"
      art={p.art ?? (fixtures() ? artists()[1]?.backdrop : featuredArtists(p.model).find((a) => a.backdrop)?.backdrop)}
      groups={sections(p.model)}
      onSelect={(name, id) => {
        // A chip on narrow windows gives only the name.
        const list = id ? playlistAt(id) : pages.includes(name) ? undefined : playlists().find((l) => l.name === name);
        const artist = featuredArtists(p.model).find((a) => (id ? "side-" + a.id === id : a.title === name));
        if (list) openSection("Music", playlistArea(list.id));
        else if (artist) openTitle(artist);
        else openSection("Music", name === "Home" ? "" : name);
      }}
    >
      <View style={{ flex: 1, minHeight: 0 }}>
        {problem() ? (
          <View style={[row, { gap: 10, paddingHorizontal: inset(), paddingVertical: 10, backgroundColor: ink.poorWash }]}>
            <Text testID="music-problem" style={[type.label, { flex: 1, color: ink.text }]}>
              {problem()}
            </Text>
            <Button small quiet label="Dismiss" press={() => problem.set("")} />
          </View>
        ) : null}
        {p.children}
      </View>
    </Sidebar>
  );
}

// Music cards keep the title on the art, as the old client did, with the
// release type flagged in the corner when it is not an album. A secondary
// click opens the album's actions; its page has a control for each.
export function AlbumCard(p: { artist: Artist; album: Album; credits?: boolean }) {
  const songs = (then: (items: Playable[]) => void) =>
    withSongs("album-" + p.album.id, () => albumQueue(p.artist, p.album), () => artistSongs(p.album.id), then);
  const card = (
    <Tap
      id={"album-" + p.album.id}
      label={p.album.title + ", " + p.artist.title}
      press={() => openAlbum(p.artist, p.album)}
      hover={lift()}
      style={[motion, { width: "100%", aspectRatio: 1, borderRadius: radius.art, overflow: "hidden" }]}
    >
      <ArtView src={p.album.cover} fallbackIcon="music" />
      <View style={[fill, { backgroundImage: ink.bottom, justifyContent: "space-between", padding: 11 }]}>
        {p.album.type !== "Album" ? (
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
                backgroundColor: ink.darkGlass,
              },
            ]}
          >
            {p.album.type.toUpperCase()}
          </Text>
        ) : (
          <View />
        )}
        <View style={{ gap: 3 }}>
          <Text style={[type.title, { color: ink.onArt, numberOfLines: 1 }]}>{p.album.title}</Text>
          <Text style={[type.meta, { fontSize: 12, color: ink.secondary, numberOfLines: 1 }]}>
            {(p.credits ? [p.artist.title, p.album.year] : [p.album.year, count(tracksIn(p.album), "track")])
              .filter(Boolean)
              .join("  ·  ")}
          </Text>
        </View>
      </View>
    </Tap>
  );
  return (
    <Actions trigger={card}>
      <Action icon="play" label="Play" run={() => songs((items) => start(items, 0, true, { album: p.album.id }))} />
      <Action icon="shuffle" label="Shuffle" run={() => songs(shuffle)} />
      {!fixtures() ? <Action icon="radio" label="Album radio" run={() => seedRadio(p.album.id)} /> : null}
      <Action icon="playNext" label="Play next" run={() => songs(addNext)} />
      <Action icon="queue" label="Add to queue" run={() => songs(addToQueue)} />
      <PlaylistActions add={(list) => songs((items) => void addSongs(list, items.map(trackId)))} />
      <Divider />
      <Action icon="music" label="Open" run={() => openAlbum(p.artist, p.album)} />
      {!onPage(p.artist.id) ? <Action icon="user" label="Go to artist" run={() => openTitle(p.artist)} /> : null}
    </Actions>
  );
}
export function ReleaseRail(p: {
  name: string;
  items: { artist: Artist; album: Album }[];
  available: number;
  credits?: boolean;
  note?: string;
  more?: () => void;
}) {
  return (
    <Rail
      mono
      note={p.note}
      id="releases"
      title={p.name}
      more={p.more ?? (p.credits ? () => openSection("Music", "Albums") : undefined)}
      items={p.items}
      itemWidth={cardWidth(p.available, true)}
      keyOf={(t) => t.album.id}
      cell={(t) => <AlbumCard album={t.album} artist={t.artist} credits={p.credits} />}
    />
  );
}

function PlayingMusic() {
  const details = signal(false);
  const changing = signal(false);
  const saved = () => serverQueue();
  const continuation = () => saved()?.continuation;
  const canExtend = () => {
    const audio = activeAudio();
    const q = saved();
    return !!q && (q.can_extend_music || !!q.continuation)
      && audio?.context.kind === "queue" && audio.item.kind === "track"
      && q.items[q.index] === audio.item.id && audio.queueRevision === queueSection.revision();
  };
  async function extend(source: MusicSource) {
    const q = saved();
    if (!q || !canExtend() || changing() || queueSection.busy()) return;
    const version = sessionVersion();
    changing.set(true);
    try {
      await queueSection.run(musicExtension(source, q.items[q.index], queueSection.revision()));
      if (version !== sessionVersion() || source === "stop") return;
      const added = (saved()?.items.length ?? 0) - q.items.length;
      notify(added > 0 ? `Added ${count(added, "song")} to the queue.` : "No more matching songs right now.");
    } catch (e) {
      if (version === sessionVersion()) problem.set("Could not change the queue. " + describe(e));
    } finally {
      changing.set(false);
    }
  }
  return (
    <View style={{ paddingHorizontal: inset(), paddingTop: 18, gap: 9 }}>
      <Text style={type.title}>{playing()?.title}</Text>
      <View style={[row, { flexWrap: "wrap", gap: 8 }]}>
        {nativeActive() ? <Button small quiet label={details() ? "Hide audio details" : "Audio details"} press={() => details.set(!details())} /> : null}
        {!fixtures() && activeAudio()?.item.kind === "track" ? (
          <Button small icon="radio" label="Track radio" press={() => seedRadio(activeAudio()!.item.id)} />
        ) : null}
        {canExtend() ? continuation() ? (
          <>
            {continuation()?.available ? <Button small disabled={changing()} icon="queue" label="Add more" press={() => void extend("continue")} /> : null}
            <Button quiet small disabled={changing()} label={continuation()?.available ? "Stop adding songs" : "Reset suggestions"} press={() => void extend("stop")} />
          </>
        ) : (
          <>
            <Button small disabled={changing()} icon="queue" label="Keep playing similar songs" press={() => void extend("similar")} />
            <Button small disabled={changing()} icon="queue" label="Keep playing from history" press={() => void extend("history")} />
          </>
        ) : null}
      </View>
      {canExtend() && continuation() ? (
        <Text style={type.meta}>
          {continuation()?.source === "history" ? "Based on listening history and likes" : "Based on the sound of your seed track"}
          {continuation()?.approximate ? " · Approximate matches" : " · Exact search"}
          {continuation()?.available ? " · Adds songs near the end with repeat off" : " · No further songs queued"}
        </Text>
      ) : null}
      {details() && nativeActive() ? (
        <View style={{ gap: 6 }}>
          <Text style={type.label}>{activeAudio() ? sourceQuality(activeAudio()!) : "Local sample"}</Text>
          <Text style={type.body}>{engineFormat() ?? "Waiting for output details…"}</Text>
          <Text style={type.meta}>{musicProcessing()}</Text>
          <Text style={type.meta}>The system mixer and hardware can change the output.</Text>
        </View>
      ) : null}
    </View>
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
        items = artists().filter((artist) => words.every((word) => artist.genres.some((genre) => genre.toLowerCase().includes(word))))
          .flatMap(artistTracks).slice(0, 30);
        explanation = "Sample genres · " + text;
      } else {
        const matches = seed ? await sonicNeighbors(seed) : undefined;
        if (!current()) return;
        const response = matches ? {
          ids: matches.map((m) => m.id), reason: matches[0]?.reason ?? "Similar sound", approximate: matches[0]?.approximate,
        } : await findMusic(text);
        if (!current()) return;
        items = response.ids.length ? tracksOf(await hydrate(response.ids)) : [];
        explanation = response.reason + (response.approximate === true ? " · Approximate matches" : response.approximate === false ? " · Exact search" : "");
      }
      if (!current()) return;
      result.set(items);
      reason.set(items.length ? explanation : "No matches. Try a broader style or mood.");
    } catch (e) {
      if (current()) reason.set(seed ? "No similar songs available right now." : "Could not find songs. " + describe(e));
    } finally {
      if (current()) loading.set(false);
    }
  }
  return (
    <View style={{ paddingHorizontal: inset(), paddingTop: 22, gap: 10 }}>
      <Text style={type.title}>Find a sound</Text>
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <Input accessibilityLabel="Find music by sound" value={query()}
          onChange={(e) => { ++turn; loading.set(false); result.set([]); reason.set(""); query.set(e.value); }}
          onSubmit={() => void search()} placeholder={fixtures() ? "Search sample genres" : "Calm jazz under 100 BPM in A minor"}
          style={{ minWidth: 180, flex: 1, height: 44, color: ink.text, paddingHorizontal: 12, backgroundColor: ink.raised, borderRadius: radius.card }} />
        <Button small label={loading() ? "Finding…" : "Find songs"} disabled={loading() || !query().trim()} press={() => void search()} />
        {track() ? <Button small quiet label="Similar to now playing" disabled={loading()} press={() => void search(track())} /> : null}
      </View>
      {reason() ? <Text style={type.meta}>{reason()}</Text> : null}
      {result().length ? (
        <>
          <View style={[row, { gap: 8 }]}>
            <Button primary small icon="play" label={"Play " + count(result().length, "song")} press={() => start(result(), 0, true)} />
            <Button small icon="queue" label="Add to queue" press={() => addToQueue(result())} />
          </View>
          <Each of={result().slice(0, 5)} key={(item) => item.id}>
            {(item, index) => <TrackRow number={index() + 1} item={item()} showArt press={() => start(result(), index(), true)} />}
          </Each>
        </>
      ) : null}
    </View>
  );
}

function Mixes() {
  return (
    <>
      {isMusic(playing()) || activeAudio()?.item.kind === "track" ? <PlayingMusic /> : null}
      <DiscoverMusic />
      {fixtures() ? <SampleMixes /> : <ServerMixes />}
    </>
  );
}
const mixWidth = () => (compact() ? 172 : Math.min(217, Math.max(172, (mainWidth() - inset() * 2) / 4.8)));
// The server's mixes have no artwork; each card names the mix and plays its queue.
function ServerMixes() {
  return (
    <Rail
      mono
      title="Mixes for you"
      id="mixes"
      items={serverMixes()}
      keyOf={(m) => m.id}
      more={() => openSection("Music", "Mixes")}
      itemWidth={mixWidth()}
      cell={(mix) => (
        <Tap
          label={"Play " + mix.title}
          id={"mix-" + mix.id}
          disabled={!mix.available || !!busy()}
          press={() => void playFrom("mix-" + mix.id, () => mixQueue(mix.id))}
          hover={lift()}
          style={[motion, { aspectRatio: 1, width: "100%", overflow: "hidden", borderRadius: radius.card, backgroundColor: ink.raised }]}
        >
          <View style={[fill, { backgroundImage: ink.mix, padding: 15, justifyContent: "space-between" }]}>
            <View style={[center, { alignSelf: "flex-end", width: 32, height: 32, borderRadius: 18, backgroundColor: ink.darkGlass }]}>
              <Icon name={working("mix-" + mix.id) ? "restart" : "play"} size={14} />
            </View>
            <Text style={{ fontWeight: 800, fontSize: compact() ? 24 : 29, letterSpacing: -1, color: ink.text, numberOfLines: 2 }}>
              {mix.title}
            </Text>
            <Text style={[type.meta, { fontSize: 12, color: ink.secondary, numberOfLines: 2 }]}>
              {mix.available ? mix.description : "Not enough music for this mix yet"}
            </Text>
          </View>
        </Tap>
      )}
    />
  );
}
function SampleMixes() {
  return (
    <Rail
      mono
      note="rotates daily"
      title="Mixes for you"
      id="mixes"
      items={mixes()}
      keyOf={(m) => m.name}
      more={() => openSection("Music", "Mixes")}
      itemWidth={mixWidth()}
      cell={(mix) => (
        <Tap
          label={"Play " + mix.name}
          id={"mix-" + mix.name}
          press={() => start(mix.items, 0, true)}
          hover={lift()}
          style={[
            motion,
            {
              aspectRatio: 1,
              width: "100%",
              overflow: "hidden",
              borderRadius: radius.card,
              backgroundColor: ink.raised,
            },
          ]}
        >
          {!reduceTransparency() ? <Image src={mix.cover} blurRadius={13} style={[fill, { objectFit: "cover" }]} /> : null}
          <View style={[fill, { backgroundImage: ink.mix, padding: 15, justifyContent: "space-between" }]}>
            <View
              style={[
                center,
                {
                  alignSelf: "flex-end",
                  width: 32,
                  height: 32,
                  borderRadius: 18,
                  backgroundColor: ink.darkGlass,
                },
              ]}
            >
              <Icon name="play" size={14} />
            </View>
            <Text
              style={{
                fontWeight: 800,
                fontSize: compact() ? 24 : 29,
                letterSpacing: -1,
                color: ink.text,
                numberOfLines: 2,
              }}
            >
              {mix.name}
            </Text>
            <View style={[row, { gap: 4, flexWrap: "wrap" }]}>
              <Each of={mix.members}>
                {(a) => (
                  <Text
                    style={[
                      type.time,
                      {
                        fontSize: 11,
                        paddingVertical: 4,
                        paddingHorizontal: 7,
                        backgroundColor: ink.darkGlass,
                        borderRadius: 6,
                      },
                    ]}
                  >
                    {a().title}
                  </Text>
                )}
              </Each>
            </View>
          </View>
        </Tap>
      )}
    />
  );
}
// An artist with its actions on a secondary click; its page has a control
// for each.
function ArtistTile(p: { artist: Artist; played?: boolean }) {
  const key = "artist-" + p.artist.id;
  const songs = (then: (items: Playable[]) => void) =>
    withSongs(key, () => artistTracks(p.artist), () => artistSongs(p.artist.id), then);
  const tile = (
    <Tap
      label={p.artist.title}
      id={"artist-" + p.artist.id}
      press={() => openTitle(p.artist)}
      style={[motion, { width: "100%", aspectRatio: 1, overflow: "hidden", borderRadius: radius.art }]}
      hover={lift()}
    >
      <ArtView src={p.artist.portrait} fallbackIcon="user" />
      <View style={[fill, { backgroundImage: ink.bottom, justifyContent: "flex-end", padding: 12, gap: 3 }]}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{p.artist.title}</Text>
        <Text style={[type.meta, { fontSize: 12, color: ink.secondary, numberOfLines: 1 }]}>
          {fixtures()
            ? count(p.artist.albums.length, "release") + " · " + count(artistTracks(p.artist).length, "track")
            : p.played ? count(p.artist.server?.play_count ?? 0, "play") : count(releasesOf(p.artist), "release")}
        </Text>
      </View>
    </Tap>
  );
  return (
    <Actions trigger={tile}>
      <Action icon="play" label="Play" run={() => songs((items) => start(items, 0, true))} />
      <Action
        icon="shuffle"
        label="Shuffle"
        run={() => (fixtures() ? shuffle(artistTracks(p.artist)) : void playFrom(key, () => serverShuffle(p.artist.id)))}
      />
      <Action icon="playNext" label="Play next" run={() => songs(addNext)} />
      <Action icon="queue" label="Add to queue" run={() => songs(addToQueue)} />
      <Divider />
      <Action icon="user" label="Open" run={() => openTitle(p.artist)} />
    </Actions>
  );
}
function MusicShelves(p: { model?: PageModel }) {
  return (
    <>
      {fixtures() ? (
        <>
          <ReleaseRail name="Recently added" note={count(albums().length, "release")}
            items={albums()} available={mainWidth()} credits />
          <Rail mono title="Recently played" id="artists" items={artists()}
            more={() => openSection("Music", "Artists")}
            keyOf={(a) => a.id} itemWidth={Math.min(155, cardWidth(mainWidth()))}
            cell={(a) => <ArtistTile artist={a} />} />
        </>
      ) : (
        <Each of={p.model?.page?.music?.sections ?? []} key={(s) => s.shelf}>
          {(s) => s().shelf === "releases" ? (
            <ReleaseRail name={s().title} note={count(s().total, "release")}
              items={p.model?.albumsOn(s().shelf) ?? []} available={mainWidth()} credits
              more={() => openLibrary(s().more)} />
          ) : (
            <Rail mono title={s().title} id={s().shelf} note={count(s().total, "artist")}
              items={p.model?.titlesOn(s().shelf).filter((t): t is Artist => t.kind === "artist") ?? []}
              more={() => openLibrary(s().more)}
              keyOf={(a) => a.id} itemWidth={Math.min(155, cardWidth(mainWidth()))}
              cell={(a) => <ArtistTile artist={a} played={s().more.sort === "plays"} />} />
          )}
        </Each>
      )}
    </>
  );
}

// The sample dashboard uses bundled artist totals. Server play counts are per track.
const plays: Record<string, number> = { ado: 42, "9lana": 27, "taylor-swift": 18, "pink-floyd": 11 };
const favourite = computed(() =>
  fixtures()
    ? artists()
        .filter((a) => plays[a.id])
        .sort((a, b) => plays[b.id] - plays[a.id])[0]
    : undefined,
);
function MusicHome(p: { model?: PageModel }) {
  const view = () => p.model?.page?.music;
  const summary = () => totals(p.model);
  if (!untracked(fixtures) && !untracked(lovedSection.ready)) void lovedSection.load();
  const now = new Date();
  const day = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][now.getDay()];
  const period = now.getHours() < 12 ? "morning" : now.getHours() < 18 ? "afternoon" : "evening";
  // Genres in rotation need the whole library, which only the sample keeps.
  const genres = computed(() => (fixtures() ? artists().flatMap((a) => a.genres) : []));
  const rotation = computed(() => {
    if (!fixtures()) return view()?.top_genre ?? undefined;
    const all = genres();
    return [...new Set(all)].sort(
      (x, y) => all.filter((g) => g === y).length - all.filter((g) => g === x).length,
    )[0];
  });
  const cells = computed(() => {
    const top = favourite();
    const list: Cell[] = [
      { label: "Library", value: count(summary().artists, "artist"), note: count(summary().albums, "release") },
    ];
    if (fixtures()) {
      const minutes = Math.round(libraryTracks().reduce((sum, t) => sum + t.duration, 0) / 60);
      list.push({ label: "Songs", value: String(summary().songs), note: Math.floor(minutes / 60) + "h " + (minutes % 60) + "m" });
    } else list.push({ label: "Songs", value: String(summary().songs) });
    if (fixtures() && mixes().length) list.push({ label: "Mixes", value: mixes().length + " for you", note: "Updated today" });
    else if (serverMixes().length) list.push({ label: "Mixes", value: serverMixes().length + " for you" });
    if (rotation())
      list.push({
        label: fixtures() ? "In rotation" : "Top genre",
        value: rotation(),
        note: count(view()?.genre_artists ?? genres().filter((g) => g === rotation()).length, "artist"),
      });
    if (top)
      list.push({
        label: "Most played",
        value: top.title,
        note: plays[top.id] + " plays this month",
        color: ink.gold,
      });
    return list;
  });
  const similar = () => (favourite()?.similar ?? []).filter((s) => !s.owned);
  const rotationArtists = computed(() => !fixtures() ? [] : artists().filter((a) => rotation() && a.genres.includes(rotation())));
  return (
    <Page flush>
      <View
        style={{
          paddingHorizontal: inset(),
          paddingVertical: 26,
          flexDirection: compact() ? "column" : "row",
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
        </View>
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          {(fixtures() ? summary().songs : view()?.shuffle) ? (
            <Button
              small
              id="shuffle-library"
              label={working("shuffle") ? "Shuffling…" : "Shuffle library"}
              icon="shuffle"
              disabled={!!busy()}
              press={shuffleLibrary}
            />
          ) : null}
          {fixtures() && mixes().length ? (
            <Button
              small
              label="My Radio"
              id="my-radio"
              icon="radio"
              press={() => shuffle(mixes().flatMap((m) => m.items))}
            />
          ) : view()?.radio_seed ? (
            // A radio of songs like the one played last.
            <Button
              small
              label={working("radio") ? "Starting…" : "My Radio"}
              id="my-radio"
              icon="radio"
              disabled={!!busy()}
              press={() => void playFrom("radio", () => mixQueue("radio", view()!.radio_seed!))}
            />
          ) : null}
        </View>
      </View>
      <Ledger cells={cells()} />
      {!summary().artists && !summary().songs ? (
        <Text style={[type.body, { paddingHorizontal: inset(), paddingTop: 22 }]}>
          No music here yet. Ask the server owner to add a music library.
        </Text>
      ) : null}
      {mixCount() || summary().songs ? <Mixes /> : null}
      <MusicShelves model={p.model} />
      <Rail
        mono
        id="playlists"
        title="Your playlists"
        items={shelfPlaylists()}
        keyOf={(p) => p.area}
        itemWidth={cardWidth(mainWidth(), true)}
        cell={(p) => (
          <Card
            id={"playlist-" + p.name}
            shape="square"
            title={p.name}
            subtitle={
              p.size !== undefined ? count(p.size, "song") : lovedSection.problem() ? "Could not load" : "Loading…"
            }
            src={p.cover}
            press={() => openSection("Music", p.area)}
          />
        )}
      />
      {favourite()?.albums.length ? (
        <ReleaseRail
          name={"More by " + favourite()!.title}
          items={favourite()!.albums.map((album) => ({ artist: favourite()!, album }))}
          available={mainWidth()}
        />
      ) : null}
      {rotationArtists().length > 1 ? (
        <Rail
          mono
          id="rotation"
          title={"More in " + rotation()}
          items={rotationArtists()}
          keyOf={(a) => a.id}
          itemWidth={Math.min(155, cardWidth(mainWidth()))}
          cell={(a) => <ArtistTile artist={a} />}
        />
      ) : null}
      {similar().length ? (
        <Rail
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
      ) : null}
    </Page>
  );
}
// Songs, a playlist, or Loved songs from the server, loaded as the list
// scrolls. A playlist or Loved songs shows the server's rows in the order its
// profile section keeps, which a local edit changes only until the server
// answers. After each answer or feed change the page reads its rows again.
function ServerTracks(p: {
  title: string;
  query: BrowseQuery;
  size: number;
  library?: boolean;
  list?: () => Playlist | undefined;
  loved?: boolean;
}) {
  const page = untracked(current);
  const state = useBrowseList({ query: () => p.query, pick: songPage, key: (song) => song.id, place: page });
  const own = () => p.list?.();
  // A new copy of the playlist from the server keeps the same page and menu.
  const mine = computed(() => !!own());
  const section = p.loved ? lovedSection : playlistSection;
  // Until the section arrives, the rows show as the server sends them, with
  // no count; a failed read offers Retry.
  const profiled = !p.library;
  const known = () => profiled ? section.ready() : state.first()?.total != null;
  if (profiled && !untracked(section.ready)) void section.load();
  const members = computed(() => (known() ? (own()?.tracks ?? (p.loved ? loved() : undefined)) : undefined));
  effect(() => {
    section.revision();
    const now = members()?.join("\n");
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
      if (n === undefined || n < last) {
        const shown = rows.slice().filter((s) => at.has(trackId(s)));
        return new Rows(shown.sort((a, b) => at.get(trackId(a))! - at.get(trackId(b))!));
      }
      last = n;
    }
    return rows;
  });
  const edit = playlistEditor(own, () => items().slice());
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={[row, { paddingHorizontal: inset(), paddingTop: 24, paddingBottom: 14, gap: 16, flexWrap: "wrap" }]}>
        <View style={{ flex: 1, minWidth: 200, gap: 6 }}>
          <Text style={type.page}>{p.title}</Text>
          {known() ? (
            <Text style={type.mono}>{count(profiled ? p.size : state.first()?.total ?? 0, "TRACK").toUpperCase()}</Text>
          ) : (
            <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
              LOADING…
            </Text>
          )}
        </View>
        {items().length ? (
          <>
            <Button
              small
              icon="shuffle"
              label="Shuffle"
              disabled={!!busy()}
              press={() =>
                void playFrom("shuffle", () =>
                  p.library ? serverShuffle(undefined, page.browse?.library_id) : browse({ ...p.query, sort: "shuffle", limit: 100 }).then(tracksOf),
                )
              }
            />
            <Button primary small icon="play" label="Play" press={() => start(items().slice(), 0, true)} />
          </>
        ) : null}
        {mine() ? <PlaylistMenu list={() => own()!} /> : null}
      </View>
      {state.first() ? (
        <>
          <PlaylistHeader own={mine()} />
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
            footer={<ListEnd state={state} />}
            contentStyle={{ paddingHorizontal: inset(), paddingBottom: 30 }}
          >
            {(item, index) =>
              mine() ? (
                <PlaylistRow edit={edit} song={item()} index={index()} press={() => start(items().slice(), index(), true)} />
              ) : (
                <TrackRow
                  number={index() + 1}
                  item={item()}
                  showArt
                  columns
                  press={() => start(items().slice(), index(), true)}
                  more={() => <Action icon="radio" label="Track radio" run={() => seedRadio(trackId(item()))} />}
                />
              )
            }
          </List>
          {profiled && section.problem() ? (
            <View style={{ paddingHorizontal: inset(), paddingBottom: 12 }}>
              <ProfileProblem problem={section.problem()} retry={() => void section.load()} />
            </View>
          ) : null}
          {!items().length && known() ? (
            <Text style={[type.body, { paddingHorizontal: inset() }]}>
              {p.library ? "No songs here yet." : "This playlist has no songs on this server yet."}
            </Text>
          ) : null}
        </>
      ) : (
        <PageStatus state={state} />
      )}
    </View>
  );
}
/** The members a playlist page last showed, so a return reads its rows again after an edit elsewhere. */
const shownMembers = new WeakMap<object, string>();
type Shelved = { artist: Artist; album?: Album };
// Artists or albums from the server, loaded as the grid scrolls.
function ServerShelf(p: { group: "music" | "albums" }) {
  const page = untracked(current);
  const state = useBrowseList<Shelved>({
    query: () => ({
      view: "library", group: p.group, limit: 60,
      library_id: page.browse?.library_id,
      sort: page.browse?.sort,
      order: page.library && page.browse?.sort !== "plays" ? (page.library.descending ? "desc" : "asc") : undefined,
    }),
    pick: (model) =>
      p.group === "albums"
        ? model.albumsOn("results")
        : model.titlesOn("results").flatMap((t) => (t.kind === "artist" ? [{ artist: t }] : [])),
    key: (t) => t.album?.id ?? t.artist.id,
    place: page,
  });
  const columns = () => (compact() ? 2 : Math.max(3, Math.round(mainWidth() / 205)));
  const tile = () => tileWidth(mainWidth() - inset() * 2, columns());
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={[row, { paddingHorizontal: inset(), paddingTop: 26, gap: 16, flexWrap: "wrap" }]}>
        <View style={{ flex: 1, minWidth: 200, gap: 6 }}>
          <Text style={type.page}>{p.group === "music" ? "Artists" : "Albums"}</Text>
          <Text style={type.mono}>
            {state.first()?.total == null ? "" : count(state.first()!.total!, p.group === "music" ? "artist" : "release").toUpperCase() + " IN YOUR LIBRARY"}
          </Text>
        </View>
      </View>
      {state.first() ? (
        <List
          testID="shelf"
          each={state.rows()}
          keyExtractor={(t) => t.album?.id ?? t.artist.id}
          numColumns={columns()}
          estimatedItemSize={tile()}
          style={{ flex: 1, minHeight: 0 }}
          contentStyle={{ paddingHorizontal: inset(), paddingTop: 22, paddingBottom: 46, columnGap: gap(), rowGap: 26 }}
          contentOffset={{ y: page.offsets.shelf ?? 0 }}
          onScroll={(e) => {
            page.offsets.shelf = e.offset.y;
          }}
          onLoadMore={state.loadMore}
          footer={<ListEnd state={state} />}
        >
          {(t) => (t().album ? <AlbumCard artist={t().artist} album={t().album!} credits /> : <ArtistTile artist={t().artist} />)}
        </List>
      ) : (
        <BrowseLoadState state={state} kind="grid" columns={columns()} tileWidth={tile()} square />
      )}
    </View>
  );
}

export function Music() {
  const page = untracked(current);
  const areas: Record<string, string> = { music: "Artists", albums: "Albums", songs: "Songs" };
  const active = page.area.startsWith("library:") ? areas[page.browse?.group ?? ""] ?? "Library" : page.area || "Home";
  const dashboard = useBrowseRecords(() => active === "Home" || active === "Library"
    ? { view: "music", library_id: page.browse?.library_id } : undefined);
  if (!untracked(fixtures)) loadMixes();
  const own = () => playlistAt(active);
  // The page stays while the server sends new copies of its playlist.
  const found = computed(() => !!own());
  /** The server list behind a playlist page: Loved songs or one of the listener's. */
  const list = computed(() => (fixtures() ? undefined : active === "Loved songs" ? "loved" : own()?.id));
  return (
    <Frame active={own()?.name ?? active} model={dashboard.model()}>
      {!fixtures() && (active === "Home" || active === "Library") && !dashboard.first() ? (
        <BrowseLoadState state={dashboard} kind="grid" columns={3} tileWidth={cardWidth(mainWidth(), true)} square />
      ) : active === "Home" ? (
        <MusicHome model={dashboard.model()} />
      ) : active.startsWith("playlist/") && !found() && !fixtures() && !playlistSection.ready() ? (
        <LoadingPlaylists />
      ) : active.startsWith("playlist/") && !found() ? (
        <MissingPlaylist />
      ) : !fixtures() && (active === "Songs" || list()) ? (
        active === "Songs" ? (
          <ServerTracks title="All songs" query={{ view: "library", group: "songs", library_id: page.browse?.library_id, sort: page.browse?.sort, limit: 60 }} size={0} library />
        ) : (
          <ServerTracks
            title={own()?.name ?? active}
            query={{ view: "playlist", list: list(), limit: 60 }}
            size={own()?.count ?? loved().length}
            list={own}
            loved={active === "Loved songs"}
          />
        )
      ) : !fixtures() && (active === "Artists" || active === "Albums") ? (
        <ServerShelf group={active === "Artists" ? "music" : "albums"} />
      ) : !fixtures() && active === "Library" ? (
        <Page flush>
          <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
            <Text style={type.page}>Library</Text>
          </View>
          <MusicShelves model={dashboard.model()} />
          {dashboard.model()?.page?.music?.songs ? (
            <View style={{ paddingHorizontal: inset(), paddingTop: 24 }}>
              <Button label={"Browse all " + count(dashboard.model()!.page!.music!.songs, "song")}
                press={() => openLibrary({ group: "songs", library_id: page.browse?.library_id })} />
            </View>
          ) : null}
        </Page>
      ) : !fixtures() && active === "Mixes" ? (
        <Page flush>
          <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
            <Text style={type.page}>Mixes</Text>
            <Text style={type.mono}>{serverMixes().length + (serverMixes().length === 1 ? " MIX" : " MIXES")}</Text>
          </View>
          <Mixes />
        </Page>
      ) : (
        <SampleMusic active={active} />
      )}
    </Frame>
  );
}

function SampleMusic(p: { active: string }) {
  const page = untracked(current);
  const active = p.active;
  const own = () => playlistAt(active);
  const mine = computed(() => !!own());
  const tile = () => cardWidth(mainWidth(), true);
  const songs = () => (own() ? playlistItems(own()!) : active === "Loved songs" ? lovedSongs() : libraryTracks());
  const edit = playlistEditor(own, songs);
  return (
    <>
      {active === "Songs" || active === "Loved songs" || mine() ? (
        <View style={{ flex: 1, minHeight: 0 }}>
          <View style={[row, { paddingHorizontal: inset(), paddingTop: 24, paddingBottom: 14, gap: 16 }]}>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={type.page}>{own()?.name ?? (active === "Songs" ? "All songs" : active)}</Text>
              <Text style={type.mono}>
                {songs().length} TRACKS · {Math.round(songs().reduce((t, x) => t + x.duration, 0) / 60)} MIN
              </Text>
            </View>
            {songs().length ? (
              <>
                <Button small icon="shuffle" label="Shuffle" press={() => shuffle(songs())} />
                <Button primary small icon="play" label="Play all" press={() => start(songs(), 0, true)} />
              </>
            ) : null}
            {mine() ? <PlaylistMenu list={() => own()!} /> : null}
          </View>
          <PlaylistHeader own={mine()} />
          {own() && !songs().length ? (
            <Text style={[type.body, { paddingHorizontal: inset(), paddingTop: 16 }]}>
              No songs yet. Choose Add to playlist in a song's menu.
            </Text>
          ) : null}
          <List
            each={songs()}
            keyExtractor={(song) => song.id}
            estimatedItemSize={62}
            style={{ flex: 1 }}
            contentOffset={{ y: page.offsets.songs ?? 0 }}
            onScroll={(e) => {
              page.offsets.songs = e.offset.y;
            }}
            contentStyle={{ paddingHorizontal: inset(), paddingBottom: 30 }}
          >
            {(item, index) =>
              mine() ? (
                <PlaylistRow edit={edit} song={item()} index={index()} press={() => start(songs(), index(), true)} />
              ) : (
                <TrackRow
                  number={index() + 1}
                  item={item()}
                  showArt
                  columns
                  press={() => start(songs(), index(), true)}
                />
              )
            }
          </List>
        </View>
      ) : (
        <Page flush>
          <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
            <Text style={type.page}>{active}</Text>
            <Text style={type.mono}>
              {active === "Artists"
                ? artists().length + " ARTISTS IN YOUR LIBRARY"
                : active === "Albums"
                  ? albums().length + " RELEASES  ·  " + libraryTracks().length + " TRACKS"
                  : active === "Mixes"
                    ? mixes().length + " MIXES  ·  ROTATE DAILY"
                    : ""}
            </Text>
          </View>
          {active === "Mixes" ? (
            <Mixes />
          ) : active === "Library" ? (
            <View>
              <MusicShelves />
              {libraryTracks().length ? (
                <View style={{ paddingHorizontal: inset(), paddingTop: 24, gap: 12 }}>
                  <Button
                    label={"Browse all " + libraryTracks().length + " songs"}
                    press={() => openSection("Music", "Songs")}
                  />
                </View>
              ) : null}
            </View>
          ) : (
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
              {active === "Albums" ? (
                <Each of={albums()} key={(a) => a.album.id}>
                  {(a) => (
                    <View style={{ width: tile() }}>
                      <AlbumCard artist={a().artist} album={a().album} credits />
                    </View>
                  )}
                </Each>
              ) : (
                <Each of={artists()} key={(a) => a.id}>
                  {(a) => (
                    <View style={{ width: tile() }}>
                      <ArtistTile artist={a()} />
                    </View>
                  )}
                </Each>
              )}
            </View>
          )}
        </Page>
      )}
    </>
  );
}
