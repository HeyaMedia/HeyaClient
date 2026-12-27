// The two library pages behind the sidebar's headings, laid out as Hibiki lays
// them out: a card for each page underneath, then a rail with a taste of it.
import { computed, type JSX, Text, untracked, View } from "nsh";
import { capitals, inside, later, number, said, t } from "../../i18n";
import { type BrowseList, useBrowseList } from "../../api/browseList";
import { type BrowseQuery, type PageModel, songPage } from "../../api/catalog";
import { Button, Tap } from "../../components/Controls";
import { SeeAll } from "../../components/BrowseControls";
import { Icon, type SymbolName } from "../../components/Icon";
import { Page, Rail } from "../../components/Layout";
import { TileSkeleton } from "../../components/LibraryViews";
import type { SideLink } from "../../components/Sidebar";
import type { Playable } from "../../library";
import {
  current,
  type Entry,
  openLibrary,
  openSection,
  queueSourceForPage,
  start,
} from "../../store";
import {
  cardWidth,
  compact,
  gap,
  ink,
  inset,
  mainWidth,
  rounding,
  row,
  tileWidth,
  type,
} from "../../theme";
import { AlbumCard, ArtistTile } from "./Cards";
import { SongCard } from "./SongCard";
import { PlaylistCard, shelfPlaylists } from "./shelf";
import { newPlaylist, sections, useLovedAlbums, useLovedArtists } from "../Music";
import { FactStrip } from "./PlaylistHero";
import { GenreLinks } from "./Genres";
import { musicShelf } from "./Shelves";
import { Retry } from "../../components/Retry";

/** Items a rail reads at a time. */
const railPage = 24;

const about: Record<string, string> = {
  Artists: later("Everyone in the library"),
  Albums: later("Albums, singles and EPs"),
  Songs: later("Every song there is"),
  Collections: later("Series of albums that belong together"),
  Genres: later("Browse by style"),
  Playlists: later("Collections for every mood"),
  "Loved songs": later("The songs you gave a heart"),
  "Loved albums": later("Releases to keep close"),
  "Loved artists": later("The artists you return to"),
};
const icons: Record<string, SymbolName> = {
  Artists: "user",
  Albums: "grid",
  Songs: "music",
  Collections: "libraryList",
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
      depth="raised"
      id={"hub-" + p.link.name}
      label={p.link.label ?? p.link.name}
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
        ...rounding.card,
      }]}
    >
      <Icon name={icons[p.link.name] ?? "music"} size={20} color={ink.accent} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.title, { fontSize: 14.5, numberOfLines: 1 }]}>
          {p.link.label ?? p.link.name}
        </Text>
        {compact()
          ? null
          : (
            <Text style={[type.meta, { fontSize: 12.5, color: ink.secondary, numberOfLines: 1 }]}>
              {said(about[p.link.name])}
            </Text>
          )}
      </View>
      {p.link.count != null ? <Text style={type.time}>{number(p.link.count)}</Text> : null}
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
                label: capitals(link.name),
                value: link.count == null ? "…" : number(link.count),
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
const growing = <T,>(list: BrowseList<T>): Growing<T> => {
  const rows = computed(() => list.rows().slice());
  return {
    rows,
    done: () => list.done(),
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
                  <Retry small icon="restart" label={t("Try again")} press={p.list.retry} />
                </View>
              )
              : (
                <TileSkeleton
                  testID={p.id + "-loading"}
                  width={width()}
                  height={width()}
                  label={t("Loading {title}", { title: inside(p.title) })}
                />
              )}
            cell={p.cell}
          />
        )
        : null}
    </>
  );
}

/** Plays the rail from one of its songs. */
const playRail = (songs: readonly Playable[], id: string, name: string) =>
  start(songs.slice(), Math.max(0, songs.findIndex((song) => song.id === id)), true, {
    source: queueSourceForPage(name),
  });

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
  );
  const everyone = growing(
    useBrowseList({
      query: query("music", "title"),
      pick: (model) => musicShelf(model, "music").map((item) => item.artist),
      key: (artist) => artist.id,
      place: placeOf(page, "artists"),
    }),
  );
  const tracks = growing(
    useBrowseList({
      query: query("songs", "added"),
      pick: songPage,
      key: (song) => song.id,
      place: placeOf(page, "songs"),
    }),
  );
  return (
    <Hub
      id="music-library"
      title={t("Library")}
      text={t("All the music on this server.")}
      model={p.model}
      open={open}
    >
      <HubRail
        id="library-artists"
        title={t("Artists")}
        open={() => open("Artists")}
        list={everyone}
        keyOf={(artist) => artist.id}
        cell={(artist) => <ArtistTile artist={artist} />}
      />
      <HubRail
        id="library-albums"
        title={t("Recently added albums")}
        open={() => open("Albums")}
        list={newest}
        keyOf={(item) => item.album.id}
        cell={(item) => <AlbumCard artist={item.artist} album={item.album} credits />}
      />
      <HubRail
        id="library-songs"
        title={t("Recently added songs")}
        open={() => open("Songs")}
        list={tracks}
        keyOf={(song) => song.id}
        cell={(song) => (
          <SongCard
            song={song}
            play={() => playRail(tracks.rows(), song.id, t("Recently added songs"))}
          />
        )}
      />
      <View style={{ paddingHorizontal: inset(), paddingTop: 26 }}>
        <GenreLinks mono />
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
      title={t("Your library")}
      text={t("Your playlists, and the music you love.")}
      open={open}
      ledger
      extra={
        <Button
          small
          id="new-playlist"
          icon="plus"
          label={t("New playlist")}
          press={() => void newPlaylist()}
        />
      }
    >
      {lists().length
        ? (
          <Rail
            id="your-playlists"
            title={t("Playlists")}
            items={lists()}
            keyOf={(list) => list.area}
            itemWidth={cardWidth(mainWidth(), true)}
            more={() => open("Playlists")}
            extra={
              <SeeAll
                id="see-all-your-playlists"
                label={t("Playlists")}
                press={() => open("Playlists")}
              />
            }
            cell={(list) => <PlaylistCard list={list} />}
          />
        )
        : null}
      <HubRail
        id="your-songs"
        title={t("Loved songs")}
        open={() => open("Loved songs")}
        list={tracks}
        keyOf={(song) => song.id}
        cell={(song) => (
          <SongCard
            song={song}
            play={() => playRail(tracks.rows(), song.id, t("Loved songs"))}
          />
        )}
      />
      <HubRail
        id="your-albums"
        title={t("Loved albums")}
        open={() => open("Loved albums")}
        list={releases}
        keyOf={(item) => item.album.id}
        cell={(item) => <AlbumCard artist={item.artist} album={item.album} credits />}
      />
      <HubRail
        id="your-artists"
        title={t("Loved artists")}
        open={() => open("Loved artists")}
        list={performers}
        keyOf={(artist) => artist.id}
        cell={(artist) => <ArtistTile artist={artist} />}
      />
      {empty()
        ? (
          <Text style={[type.body, { paddingHorizontal: inset(), paddingTop: 26 }]}>
            {t("Nothing here yet. Use the heart on a song, album or artist, or make a playlist.")}
          </Text>
        )
        : null}
    </Hub>
  );
}
