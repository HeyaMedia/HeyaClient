import { OwnedCoverFacts } from "../components/FactLinks";
import { greet } from "./music/greetings";
import { cleanup, computed, effect, type JSX, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../i18n";
import { rowTitle, rowTitleInside } from "../i18n/server";
import { useBrowsePart, useBrowseRecords } from "../api/browseList";
import { hydrate, type PageModel, total } from "../api/catalog";
import { describe, type Schema, sessionVersion } from "../api/client";
import { createPlaylist, playlistArea, playlists, playlistSection } from "../api/playlists";
import { sectionPage, useSectionPages } from "../api/sectionPages";
import {
  autoArea,
  autoAt,
  autoLists,
  autoListsRead,
  loadAutoLists,
  smartQuery,
  soundAt,
} from "../api/smart";
import { BrowseLoadState, RailPart } from "../components/BrowseLoadState";
import { addSongs, tell } from "../components/Cards";
import { Button, Empty } from "../components/Controls";
import { Page, Rail } from "../components/Layout";
import { TileSkeleton } from "../components/LibraryViews";
import { mixQueue, playFrom } from "../components/PlayFrom";
import { pickedSongs } from "../components/PlaylistArt";
import { ImportFromListenBrainz } from "../components/PlaylistDetails";
import { Retry } from "../components/Retry";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import { noLibrary } from "../components/noLibrary";
import { rowsInTurn } from "../components/rowsInTurn";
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
} from "../store";
import { cardWidth, compact, ink, inset, mainWidth, row, type } from "../theme";
import { MusicStats } from "./Stats";
import { AlbumCard, ArtistTile } from "./music/Cards";
import { ImportFile } from "./settings/FileImport";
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
  MixRow,
  serverMixes,
} from "./music/Mixes";
import { MusicCollectionAt } from "./music/Collection";
import { collectionIn, MusicCollections } from "./music/Collections";
import { ReleasesPage } from "./music/Releases";
import { Moods } from "./music/Moods";
import { People, PersonPage, WorkPage } from "./music/People";
import { ProfileProblem, ServerTracks } from "./music/ServerTracks";
import { MusicShelf, musicShelf, type ShelfItem } from "./music/Shelves";
import { smartArea, SmartPlaylists } from "./music/Smart";
import { LibrarySongs } from "./music/Songs";
import { BuildMix, LibraryStations } from "./music/Stations";
import { shuffleLibrary } from "./music/play";
import { PlaylistLinkMenu } from "./music/PlaylistEdit";
import { artId, playlistAt, PlaylistCard, shelfPlaylists, trackCover } from "./music/shelf";

// The dashboard owns the library summary. Detail screens also have Home's sidebar.
const totals = (model?: PageModel) =>
  model?.page?.music ??
    { artists: total("artist"), albums: total("album"), songs: total("track") };
/** Music's own pages, which a playlist's name never replaces. */
const pages = [
  "Home",
  "Artists",
  "Albums",
  "Songs",
  "Collections",
  "New releases",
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
            {capitals(t("Loading playlist…"))}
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
        <Text style={type.page}>{t("Playlist not found")}</Text>
        <Text style={type.body}>{t("This playlist was deleted.")}</Text>
        <Button label={t("Go to Music")} press={() => openSection("Music")} />
      </View>
    </Page>
  );
}
/** The backdrop of an artist played lately, behind music pages without their own art. */
const lately = signal<{ session: number; art?: Art }>({ session: -1 });
const latelyArt = () => lately().session === sessionVersion() ? lately().art : undefined;
function noteLately(model: PageModel) {
  const artist = model.titlesOn("sidebar_artists")
    .find((entry): entry is Artist => entry.kind === "artist" && !!entry.backdrop);
  if (artist) lately.set({ session: untracked(sessionVersion), art: artist.backdrop });
}
const lovedCount = () => lovedSection.ready() ? loved().length : undefined;
const lovedAlbumCount = () => lovedAlbumsSection.ready() ? lovedAlbums().length : undefined;
const lovedArtistCount = () => lovedArtistsSection.ready() ? lovedArtists().length : undefined;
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
      note: p.size === undefined ? "" : plural(p.size, "{n} song", "{n} songs"),
      menu: (link: JSX.Element) => <PlaylistLinkMenu area={p.area}>{link}</PlaylistLinkMenu>,
      drop: p.own ? (ids: string[]) => void addSongs(p.own, ids) : undefined,
    }));
export const sections = (model?: PageModel): SideGroup[] =>
  (
    [
      { links: [{ name: "Home", label: t("Home"), icon: "home" }] },
      {
        heading: "Library",
        label: t("Library"),
        page: true,
        folded: true,
        icon: "music",
        links: [
          { name: "Artists", label: t("Artists"), icon: "user", count: totals(model).artists },
          { name: "Albums", label: t("Albums"), icon: "grid", count: totals(model).albums },
          { name: "Songs", label: t("Songs"), icon: "music", count: totals(model).songs },
          { name: "Collections", label: t("Collections"), icon: "libraryList" as const },
          { name: "New releases", label: t("New releases"), icon: "calendar" as const },
          { name: "Genres", label: t("Genres"), icon: "grid" },
          { name: "Moods", label: t("Moods"), icon: "equalizer" as const },
          { name: "Credits", label: t("Credits"), icon: "user" as const },
        ],
      },
      {
        heading: "Your library",
        label: t("Your library"),
        page: true,
        icon: "libraryList",
        links: [
          { name: "Playlists", label: t("Playlists"), count: shelfPlaylists().length },
          { name: "Loved songs", label: t("Loved songs"), count: lovedCount() },
          { name: "Loved albums", label: t("Loved albums"), count: lovedAlbumCount() },
          { name: "Loved artists", label: t("Loved artists"), count: lovedArtistCount() },
          { name: "My sound", label: t("My sound") },
        ],
      },
      // Stations holds the mixes and Find a sound.
      {
        links: [{
          name: "Stations",
          label: t("Stations"),
          icon: "radio",
          count: mixCount() || undefined,
        }],
      },
      { links: [{ name: "Create playlist", label: t("Create playlist"), icon: "plus" }] },
      {
        heading: "Playlists",
        label: t("Playlists"),
        count: shelfPlaylists().length,
        links: sidePlaylists(),
      },
    ] satisfies SideGroup[]
  ).filter((group) => group.links.length);
/** Makes an empty playlist and opens it, where the listener renames it and adds songs. */
export async function newPlaylist() {
  const made = await createPlaylist(undefined, []);
  tell(made.failure, t("Could not create a playlist."), () => {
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
  if (!untracked(p.section.ready)) void p.section.load();
  const total = () => p.ids().length;
  const ready = () => p.section.ready();
  effect(() => {
    turn();
    const ids = p.ids().slice(0, limit());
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
    const all = found();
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
    key: (x) => x.album.id,
  });
export const useLovedArtists = (step: number) =>
  useLoved({
    step,
    ids: lovedArtists,
    section: lovedArtistsSection,
    read: async (ids) => (await hydrate(ids)).music.filter((artist) => ids.includes(artist.id)),
    key: (artist) => artist.id,
  });

/** Loved albums or artists as a grid, sixty at a time. */
function LovedGrid<T>(p: {
  title: string;
  noun: "album" | "artist";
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
          {ready()
            ? capitals(
              p.noun === "album"
                ? plural(total(), "{n} album", "{n} albums")
                : plural(total(), "{n} artist", "{n} artists"),
            )
            : capitals(t("Loading…"))}
        </Text>
      </View>
      {problem()
        ? (
          <View
            style={[row, { gap: 12, flexWrap: "wrap", paddingHorizontal: inset(), paddingTop: 18 }]}
          >
            <Text style={type.body}>{problem()}</Text>
            <Retry small label={t("Try again")} press={p.list.retry} />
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
            <Button label={t("Show more")} press={p.list.more} />
          </View>
        )
        : null}
    </Page>
  );
}
function LovedAlbumsPage() {
  return (
    <LovedGrid
      title={t("Loved albums")}
      noun="album"
      list={useLovedAlbums(60)}
      key={(x) => x.album.id}
      cell={(x) => <AlbumCard artist={x.artist} album={x.album} credits />}
      empty={t("Albums you love show here. Use the heart on an album's page.")}
    />
  );
}
function LovedArtistsPage() {
  return (
    <LovedGrid
      title={t("Loved artists")}
      noun="artist"
      list={useLovedArtists(60)}
      key={(a) => a.id}
      cell={(a) => <ArtistTile artist={a} />}
      empty={t("Artists you love show here. Use the heart on an artist's page.")}
    />
  );
}

/** Every playlist as a grid of covers, Loved songs first. */
function PlaylistsPage() {
  const bringing = signal(false);
  const fromFile = signal(false);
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
          <Text style={type.page}>{t("Playlists")}</Text>
          <Text style={type.mono}>
            {capitals(plural(shelfPlaylists().length, "{n} playlist", "{n} playlists"))}
          </Text>
        </View>
        <Button
          small
          id="new-smart-playlist"
          icon="equalizer"
          label={t("Smart playlist")}
          press={() => openSection("Music", "Smart playlist")}
        />
        <Button
          small
          id="new-mix"
          icon="shuffle"
          label={t("Mix builder")}
          press={() => openSection("Music", "Mix builder")}
        />
        <Button
          small
          id="import-playlist"
          label={t("Import")}
          press={() => fromFile.set(true)}
        />
        <Button
          small
          id="remote-playlists"
          label={t("From ListenBrainz")}
          press={() => bringing.set(true)}
        />
        {fromFile() ? <ImportFile close={() => fromFile.set(false)} /> : null}
        {bringing() ? <ImportFromListenBrainz close={() => bringing.set(false)} /> : null}
        <Button
          small
          id="new-playlist"
          icon="plus"
          label={t("New playlist")}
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

/** Follows a link of `sections`. */
export function musicLink(name: string, id?: string) {
  const auto = id ? autoAt(id) : autoLists().find((list) => list.name === name);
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
}
export function Frame(p: { active: string; art?: Art; model?: PageModel; children: JSX.Element }) {
  return (
    <Sidebar
      active={p.active}
      tab="Music"
      art={p.art ?? (audioActive() ? playing()?.image : undefined) ??
        latelyArt()}
      groups={sections(p.model)}
      onSelect={musicLink}
    >
      <View style={{ flex: 1, minHeight: 0 }}>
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
      mono
      id={p.shelf.shelf}
      title={rowTitle(p.shelf)}
      note={isAlbums()
        ? plural(p.shelf.total, "{n} release", "{n} releases")
        : plural(p.shelf.total, "{n} artist", "{n} artists")}
      items={pages.rows()}
      keyOf={(item) => item.album?.id ?? item.artist.id}
      itemWidth={tile()}
      more={() =>
        openLibrary({
          ...p.shelf.more,
          library_id: p.shelf.more.library_id ?? undefined,
          sort_label: rowTitle(p.shelf),
        })}
      onEnd={pages.more}
      end={pages.done() ? undefined : (
        <TileSkeleton
          testID={p.shelf.shelf + "-loading"}
          width={tile()}
          height={tile()}
          label={t("Loading more {title}", { title: rowTitleInside(p.shelf) })}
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
      <ServerShelves model={p.model} />
    </>
  );
}
function MusicHome(p: { model?: PageModel }) {
  const view = () => p.model?.page?.music;
  const summary = () => totals(p.model);
  if (!untracked(lovedSection.ready)) void lovedSection.load();
  loadAutoLists();
  const greeting = greet();
  const none = computed(() => !summary().artists && !summary().songs);
  const mixed = computed(() => !none() && !!(mixCount() || summary().songs));
  const shuffles = computed(() => !!(view()?.shuffle));
  const seeded = computed(() => !!view()?.radio_seed);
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
            {capitals(t("Music · {when}", { when: greeting.when }))}
          </Text>
          <Text style={compact() ? type.page : type.display}>{greeting.title}</Text>
          <Text style={type.body}>{greeting.text}</Text>
        </View>
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Button
            small
            id="explore-stations"
            label={t("Explore stations")}
            icon="radio"
            press={() => openSection("Music", "Stations")}
          />
          {shuffles()
            ? (
              <Button
                small
                id="shuffle-library"
                label={t("Shuffle library")}
                icon="shuffle"
                press={shuffleLibrary}
              />
            )
            : null}
          {seeded()
            ? (
              // A radio of songs like the one played last.
              <Button
                small
                label={t("My Radio")}
                id="my-radio"
                icon="radio"
                press={() =>
                  void playFrom(() => mixQueue("radio", view()!.radio_seed!), {
                    name: t("Library Radio"),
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
            {...noLibrary("music", () => openSection("Radio"), t("Listen to the radio"))}
          />
        )
        : null}
      {mixed() ? <Mixes /> : null}
      <Rail
        mono
        id="playlists"
        title={t("Your playlists")}
        more={() => openSection("Music", "Playlists")}
        items={shelfPlaylists()}
        keyOf={(p) => p.area}
        itemWidth={cardWidth(mainWidth(), true)}
        cell={(p) => <PlaylistCard list={p} />}
      />
      <MusicShelves model={p.model} />
    </Page>
  );
}
export function Music() {
  const page = untracked(current);
  const areas: Record<string, string> = {
    music: "Artists",
    albums: "Albums",
    songs: "Songs",
  };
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
  const collection = collectionIn(active);
  const dashboard = useBrowseRecords(() =>
    active === "Home" || active === "Library"
      ? { view: "music", library_id: page.browse?.library_id, part: "outline" }
      : undefined
  );
  loadMixes();
  // The sidebar counts loved albums and artists.
  for (const section of [lovedAlbumsSection, lovedArtistsSection]) {
    if (!untracked(section.ready)) void section.load();
  }
  const waiting = computed(() => (active === "Home" || active === "Library") && !dashboard.first());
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
    () => (active === "Loved songs" ? "loved" : own()?.id),
  );
  /** A playlist page's backdrop comes from one of the songs that color its artwork. */
  const backdrop = computed((): Art | undefined => {
    const playlist = own();
    if (!playlist && active !== "Loved songs") return undefined;
    const [song] = pickedSongs(playlist?.id ?? "loved", playlist?.tracks ?? loved(), 1);
    return song ? trackCover(song) : undefined;
  });
  return (
    <Frame
      active={own()?.name ?? editing()?.name ??
        (auto && "rules" in auto ? "Moods" : auto?.name) ??
        (genre
          ? "Genres"
          : collection
          ? "Collections"
          : person || work
          ? "Credits"
          : mix
          ? "Stations"
          : active)}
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
        : active === "Genres"
        ? <Genres />
        : active === "Collections"
        ? <MusicCollections />
        : active === "New releases"
        ? <ReleasesPage />
        : collection
        ? <MusicCollectionAt id={collection} />
        : active === "Moods"
        ? <Moods />
        : active === "Credits"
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
          ? <LibrarySongs title={t("{genre} songs", { genre })} genre={genre} />
          : <Genre genre={genre} />)
        : active === "Library"
        ? <LibraryHub model={dashboard.model()} />
        : active === "Your library"
        ? <YourLibraryHub />
        : active === "My sound"
        ? <MusicStats />
        : active === "Playlists"
        ? <PlaylistsPage />
        : active === "Loved albums"
        ? <LovedAlbumsPage />
        : active === "Loved artists"
        ? <LovedArtistsPage />
        : editable()
        ? <SmartPlaylists list={untracked(editing)} />
        : listed && !found() && !playlistSection.ready()
        ? <LoadingPlaylists />
        : listed && !found()
        ? <MissingPlaylist />
        : auto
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
        : active === "Mix builder"
        ? <MixBuilder />
        : active === "Smart playlist"
        ? <SmartPlaylists />
        : active === "Songs" || list()
        ? (
          active === "Songs" ? <LibrarySongs title={t("All songs")} /> : (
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
        : active === "Stations"
        ? (
          <Page flush>
            <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
              <Text style={type.page}>{t("Stations")}</Text>
              <Text style={type.mono}>
                {capitals(plural(serverMixes().length, "{n} mix", "{n} mixes"))}
              </Text>
            </View>
            <MixRow />
            <LibraryStations />
            <View style={{ paddingHorizontal: inset() }}>
              <OwnedCoverFacts />
            </View>
            <BuildMix />
            <DiscoverMusic />
          </Page>
        )
        : <MusicHome model={dashboard.model()} />}
    </Frame>
  );
}
