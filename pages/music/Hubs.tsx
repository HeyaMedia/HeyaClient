// The two library pages behind the sidebar's headings, laid out as Hibiki lays
// them out: a card for each page underneath, then a rail with a taste of it.
import { seedRadio } from "../../components/PlayFrom";
import { computed, type JSX, Text, untracked, View } from "nsh";
import { type BrowseList, useBrowseList } from "../../api/browseList";
import {
  albums,
  artists,
  type BrowseQuery,
  type PageModel,
  songPage,
  songs,
} from "../../api/catalog";
import { fixtures } from "../../api/client";
import { Button, Tap } from "../../components/Controls";
import {
  Action,
  Actions,
  addNext,
  addSongs,
  addToQueue,
  Card,
  Divider,
  love,
  PlaylistActions,
} from "../../components/Cards";
import { SeeAll } from "../../components/BrowseControls";
import { Icon, type SymbolName } from "../../components/Icon";
import { Page, Rail } from "../../components/Layout";
import { TileSkeleton } from "../../components/LibraryViews";
import type { SideLink } from "../../components/Sidebar";
import type { Playable } from "../../library";
import {
  current,
  type Entry,
  isLoved,
  openAlbum,
  openLibrary,
  openSection,
  openTitle,
  queueSourceForPage,
  start,
  trackId,
} from "../../store";
import {
  cardWidth,
  compact,
  gap,
  ink,
  inset,
  mainWidth,
  radius,
  row,
  tileWidth,
  type,
} from "../../theme";
import {
  AlbumCard,
  ArtistTile,
  lovedSongs,
  newPlaylist,
  PlaylistCard,
  sections,
  shelfPlaylists,
  useLovedAlbums,
  useLovedArtists,
} from "../Music";
import { FactStrip } from "./PlaylistHero";
import { GenreLinks } from "./Genres";
import { musicShelf } from "./Shelves";
import { Retry } from "../../components/Retry";

/** Items a rail reads at a time. */
const railPage = 24;

const about: Record<string, string> = {
  Artists: "Everyone in the library",
  Albums: "Albums, singles and EPs",
  Songs: "Every track there is",
  Genres: "Browse by style",
  Playlists: "Collections for every mood",
  "Loved songs": "The tracks you gave a heart",
  "Loved albums": "Releases to keep close",
  "Loved artists": "The artists you return to",
};
const icons: Record<string, SymbolName> = {
  Artists: "user",
  Albums: "grid",
  Songs: "music",
  Genres: "libraryList",
  Playlists: "queue",
  "Loved songs": "heart",
  "Loved albums": "grid",
  "Loved artists": "user",
};

/** A page's name, a line about it and its size. */
function HubCard(p: { link: SideLink; width: number; press: () => void }) {
  return (
    <Tap
      id={"hub-" + p.link.name}
      label={p.link.name}
      press={p.press}
      hover={{ backgroundColor: ink.hover }}
      style={[row, {
        width: p.width,
        minHeight: 74,
        gap: 13,
        paddingHorizontal: compact() ? 13 : 18,
        paddingVertical: 14,
        backgroundColor: ink.raised,
        borderWidth: 1,
        borderColor: ink.rule,
        borderRadius: radius.card,
      }]}
    >
      <Icon name={icons[p.link.name] ?? "music"} size={20} color={ink.accent} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.title, { fontSize: 14.5, numberOfLines: 1 }]}>{p.link.name}</Text>
        {compact()
          ? null
          : (
            <Text style={[type.meta, { fontSize: 12.5, color: ink.secondary, numberOfLines: 1 }]}>
              {about[p.link.name]}
            </Text>
          )}
      </View>
      {p.link.count != null ? <Text style={type.time}>{p.link.count.toLocaleString()}</Text> : null}
    </Tap>
  );
}

function Hub(p: {
  id: string;
  title: string;
  text: string;
  model?: PageModel;
  open: (name: string) => void;
  extra?: JSX.Element;
  /** Show the pages' sizes as a strip of facts instead of on the cards. */
  ledger?: boolean;
  children: JSX.Element;
}) {
  // The sidebar's group is the list of pages, so the two never differ.
  const links = (): SideLink[] =>
    sections(p.model).find((group) => group.heading === p.title)?.links ?? [];
  const width = () => {
    const available = mainWidth() - inset() * 2;
    return tileWidth(available, !compact() && available >= 960 ? 4 : 2);
  };
  return (
    <Page flush id={p.id}>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 20 }}>
        <View style={[row, { gap: 15, flexWrap: "wrap", alignItems: "flex-end" }]}>
          <View style={{ flex: 1, minWidth: 220, gap: 6 }}>
            <Text role="header" style={type.page}>{p.title}</Text>
            <Text style={type.body}>{p.text}</Text>
          </View>
          {p.extra ?? null}
        </View>
        <View style={[row, { flexWrap: "wrap", gap: gap() }]}>
          <Each of={links()} key={(link) => link.name}>
            {(link) => (
              <HubCard
                link={p.ledger ? { ...link(), count: undefined } : link()}
                width={width()}
                press={() => p.open(link().name)}
              />
            )}
          </Each>
        </View>
      </View>
      {p.ledger
        ? (
          <View style={{ paddingTop: 22 }}>
            <FactStrip
              id="library-ledger"
              facts={links().map((link) => ({
                label: link.name.toUpperCase(),
                value: link.count == null ? "…" : link.count.toLocaleString(),
              }))}
            />
          </View>
        )
        : null}
      {p.children}
    </Page>
  );
}

/** What a rail needs from a list that grows. */
interface Growing<T> {
  rows: () => readonly T[];
  done: () => boolean;
  problem: () => string;
  more: () => void;
  retry: () => void;
}
const growing = <T,>(list: BrowseList<T>, sample: () => readonly T[]): Growing<T> => {
  const rows = computed(() => (fixtures() ? sample() : list.rows().slice()));
  return {
    rows,
    done: () => fixtures() || list.done(),
    problem: () => list.problem() || list.failed(),
    more: list.loadMore,
    retry: list.retry,
  };
};

/** A rail that reads more as it scrolls, and leaves the page when there is nothing in it. */
function HubRail<T>(p: {
  id: string;
  title: string;
  open: () => void;
  list: Growing<T>;
  keyOf: (item: T) => string;
  cell: (item: T) => JSX.Element;
}) {
  const width = () => cardWidth(mainWidth(), true);
  const shown = computed(() => p.list.rows().length > 0 || !p.list.done());
  const failed = computed(() => !!p.list.problem());
  return (
    <>
      {shown()
        ? (
          <Rail
            foldable
            id={p.id}
            title={p.title}
            items={p.list.rows()}
            keyOf={p.keyOf}
            itemWidth={width()}
            more={p.open}
            extra={<SeeAll id={"see-all-" + p.id} label={p.title} press={p.open} />}
            onEnd={p.list.more}
            end={p.list.done() ? undefined : failed()
              ? (
                <View
                  style={{
                    height: width(),
                    justifyContent: "center",
                    gap: 10,
                    alignItems: "flex-start",
                  }}
                >
                  <Text style={type.meta}>{p.list.problem()}</Text>
                  <Retry small icon="restart" label="Try again" press={p.list.retry} />
                </View>
              )
              : (
                <TileSkeleton
                  testID={p.id + "-loading"}
                  width={width()}
                  height={width()}
                  label={"Loading " + p.title.toLowerCase()}
                />
              )}
            cell={p.cell}
          />
        )
        : null}
    </>
  );
}

/** A song as a square card. Pressing it plays the rail from there. */
function SongCard(p: { song: Playable; all: () => readonly Playable[]; name: string }) {
  const play = () => {
    const all = p.all().slice();
    start(all, Math.max(0, all.findIndex((song) => song.id === p.song.id)), true, {
      source: queueSourceForPage(p.name),
    });
  };
  const loved = () => isLoved(trackId(p.song));
  return (
    <Actions
      trigger={
        <Card
          id={"song-" + p.song.id}
          shape="square"
          label={"Play " + p.song.title}
          title={p.song.title}
          subtitle={p.song.subtitle}
          src={p.song.image}
          press={play}
        />
      }
    >
      <Action icon="play" label="Play" run={play} />
      <Action icon="playNext" label="Play next" run={() => addNext([p.song])} />
      <Action icon="queue" label="Add to queue" run={() => addToQueue([p.song])} />
      <PlaylistActions add={(list) => void addSongs(list, [trackId(p.song)])} />
      {!fixtures()
        ? <Action icon="radio" label="Track radio" run={() => seedRadio(trackId(p.song))} />
        : null}
      <Action
        icon={loved() ? "heartFilled" : "heart"}
        label={loved() ? "Remove from loved songs" : "Love"}
        run={() => love(p.song)}
      />
      {p.song.artist ? <Divider /> : null}
      {p.song.artist && p.song.album
        ? (
          <Action
            icon="music"
            label="Go to album"
            run={() => openAlbum(p.song.artist!, p.song.album!)}
          />
        )
        : null}
      {p.song.artist
        ? <Action icon="user" label="Go to artist" run={() => openTitle(p.song.artist!)} />
        : null}
    </Actions>
  );
}

// Each rail keeps its rows with the history entry, so Back returns to them.
const places = new WeakMap<Entry, Map<string, object>>();
function placeOf(page: Entry, rail: string) {
  const own = places.get(page) ?? new Map<string, object>();
  places.set(page, own);
  if (!own.has(rail)) own.set(rail, {});
  return own.get(rail)!;
}

/** Everything on the server: artists, albums, songs and genres. */
export function LibraryHub(p: { model?: PageModel }) {
  const page = untracked(current);
  const library_id = page.browse?.library_id ?? undefined;
  const groups: Record<string, string> = { Artists: "music", Albums: "albums", Songs: "songs" };
  const open = (name: string) =>
    library_id && groups[name]
      ? openLibrary({ group: groups[name], library_id })
      : openSection("Music", name);
  const query = (group: string, sort: string) => (): BrowseQuery => ({
    view: "library",
    group,
    library_id,
    sort,
    limit: railPage,
  });
  const newest = growing(
    useBrowseList({
      query: query("albums", "added"),
      pick: (model) => model.albumsOn("results"),
      key: (item) => item.album.id,
      place: placeOf(page, "albums"),
    }),
    albums,
  );
  const everyone = growing(
    useBrowseList({
      query: query("music", "title"),
      pick: (model) => musicShelf(model, "music").map((item) => item.artist),
      key: (artist) => artist.id,
      place: placeOf(page, "artists"),
    }),
    artists,
  );
  const tracks = growing(
    useBrowseList({
      query: query("songs", "added"),
      pick: songPage,
      key: (song) => song.id,
      place: placeOf(page, "songs"),
    }),
    songs,
  );
  return (
    <Hub
      id="music-library"
      title="Library"
      text="All the music on this server."
      model={p.model}
      open={open}
    >
      <HubRail
        id="library-artists"
        title="Artists"
        open={() => open("Artists")}
        list={everyone}
        keyOf={(artist) => artist.id}
        cell={(artist) => <ArtistTile artist={artist} />}
      />
      <HubRail
        id="library-albums"
        title="Recently added albums"
        open={() => open("Albums")}
        list={newest}
        keyOf={(item) => item.album.id}
        cell={(item) => <AlbumCard artist={item.artist} album={item.album} credits />}
      />
      <HubRail
        id="library-songs"
        title="Recently added songs"
        open={() => open("Songs")}
        list={tracks}
        keyOf={(song) => song.id}
        cell={(song) => <SongCard song={song} all={tracks.rows} name="Recently added songs" />}
      />
      <View style={{ paddingHorizontal: inset(), paddingTop: 26 }}>
        <GenreLinks />
      </View>
    </Hub>
  );
}

/** What the listener made and loved: playlists, songs, albums and artists. */
export function YourLibraryHub() {
  const page = untracked(current);
  const open = (name: string) => openSection("Music", name);
  const lists = () => shelfPlaylists();
  const tracks = growing(
    useBrowseList({
      query: () => ({ view: "playlist", list: "loved", limit: railPage }),
      pick: songPage,
      key: (song) => song.id,
      place: placeOf(page, "loved"),
    }),
    lovedSongs,
  );
  const releases = useLovedAlbums(railPage);
  const performers = useLovedArtists(railPage);
  const empty = computed(() =>
    lists().every((list) => list.mark) &&
    [tracks, releases, performers].every((list) => list.done() && !list.rows().length)
  );
  return (
    <Hub
      id="music-your-library"
      title="Your library"
      text="Your playlists, and the music you love."
      open={open}
      ledger
      extra={
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          <Button
            small
            id="find-in-library"
            icon="search"
            label="Find something in your library"
            press={() => open("Search")}
          />
          <Button
            small
            id="new-playlist"
            icon="plus"
            label="New playlist"
            press={() => void newPlaylist()}
          />
        </View>
      }
    >
      {lists().length
        ? (
          <Rail
            foldable
            id="your-playlists"
            title="Playlists"
            items={lists()}
            keyOf={(list) => list.area}
            itemWidth={cardWidth(mainWidth(), true)}
            more={() => open("Playlists")}
            extra={
              <SeeAll
                id="see-all-your-playlists"
                label="Playlists"
                press={() => open("Playlists")}
              />
            }
            cell={(list) => <PlaylistCard list={list} />}
          />
        )
        : null}
      <HubRail
        id="your-songs"
        title="Loved songs"
        open={() => open("Loved songs")}
        list={tracks}
        keyOf={(song) => song.id}
        cell={(song) => <SongCard song={song} all={tracks.rows} name="Loved songs" />}
      />
      <HubRail
        id="your-albums"
        title="Loved albums"
        open={() => open("Loved albums")}
        list={releases}
        keyOf={(item) => item.album.id}
        cell={(item) => <AlbumCard artist={item.artist} album={item.album} credits />}
      />
      <HubRail
        id="your-artists"
        title="Loved artists"
        open={() => open("Loved artists")}
        list={performers}
        keyOf={(artist) => artist.id}
        cell={(artist) => <ArtistTile artist={artist} />}
      />
      {empty()
        ? (
          <Text style={[type.body, { paddingHorizontal: inset(), paddingTop: 26 }]}>
            Nothing here yet. Use the heart on a song, album or artist, or make a playlist.
          </Text>
        )
        : null}
    </Hub>
  );
}
