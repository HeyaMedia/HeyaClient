import { batch, computed, linkedSignal, signal, Storage, untracked, type ViewRef } from "nsh";
import {
  describe,
  failure,
  fixtures,
  link,
  onLibraryChange,
  request,
  sessionVersion,
  signedIn,
} from "./api/client";
import type { SmartRules } from "./api/smart";
import {
  type HomeBanner,
  type LovedSection,
  type OpReply,
  type OwnedSection,
  ownedSection,
  ProfileConflict,
  ProfileExpired,
  type ProfileOperation,
  ProfileUncertain,
  type QueueEntry,
  type SectionState,
  type SubtitleStyle,
} from "./api/profile";
import {
  episodeCode,
  type NextEpisode,
  openPlay,
  type PlaySource,
  type ServerItem,
  serverItem,
  type ServerPlayback,
} from "./api/library";
import { nativePlaybackProfile, webPlaybackProfile } from "./api/files";
import { type PlayContext, playProblem, type PlayRequest, preferenceCode } from "./api/play";
import { type ActiveAudio, activeAudio, type AudioIntent, readAudioOrder } from "./api/music";
import { isStored, storedNeighbor } from "./api/songStore";
import { defaultQuery, type SortField, sortLabels, startsDescending } from "./api/libraryQuery";
import * as catalog from "./api/catalog";
import { type AudioOutputDevice, Video } from "heya-native";
import type { HeadphoneCorrection } from "./api/autoEq";
import { history } from "./shell/history";
import {
  caption,
  chapterQueue,
  landscape,
  movieItem,
  nextAudiobookChapter,
  type Playable,
  seriesEpisodes,
  songs,
  videos,
} from "./library";
import type {
  Album,
  Artist,
  Book,
  Episode,
  MediaFile,
  ScreenTitle,
  Season,
  Series,
  Title,
} from "./model";
import type { Audiobook, Station } from "./model";
import { stationItem } from "./library";
import { finished, listened, subscribed } from "./fixtures/listening/podcasts";
import { favored } from "./fixtures/listening/stations";
import { chaptersFinished, chaptersListened } from "./fixtures/listening/audiobooks";

import { reading } from "./fixtures/libraries";

export const tabs = ["Home", "Movies", "TV", "Music", "Books", "Podcasts", "Radio"] as const;
export type Tab = (typeof tabs)[number];
export type Screen = Tab | "Search" | "Settings" | "Profile" | "My list";
export type Route =
  | { page: "section"; name: Screen }
  | { page: "detail"; title: Title }
  | { page: "album"; artist: Artist; album: Album }
  | { page: "reader"; book: Book }
  | { page: "person"; person: string }
  | { page: "season"; series: Series; season: number }
  | { page: "episode"; series: Series; episode: Episode }
  | { page: "station"; station: Station }
  | { page: "audiobook"; book: Audiobook };
export interface LibraryDestination {
  view?: string | null;
  group: string;
  /** A list of the account, for the views `saved` and `smart`. */
  list?: string | null;
  sort?: string;
  library_id?: string | null;
  collection?: string | null;
  collection_label?: string;
  /** Opens the list with this genre chosen. */
  genre?: string;
  /** Opens the list with this keyword chosen. */
  keyword?: string;
  /** Opens the list with this decade chosen, such as "1980", under its name. */
  decade?: string;
  decade_label?: string;
  /** What the list calls this order, such as "More by Ado". */
  sort_label?: string;
}
export interface Entry {
  key: number;
  route: Route;
  tab: Tab;
  focus?: string;
  offsets: Record<string, number>;
  query: string;
  browseOffset?: number;
  area: string;
  filter: string;
  sort: string;
  /** The server group and library chosen by a shelf or sidebar link. */
  browse?: LibraryDestination;
  /** The library the current detail or person page is restricted to. */
  libraryScope?: string;
  /** A library page's filters and order, so Back returns to the same results. */
  library?: import("./api/libraryQuery").LibraryQuery;
  /** A library page's view and poster size. */
  look?: import("./api/libraryQuery").LibraryLook;
  season: number;
  slide: number;
  edition?: string;
  /** Selections that change the visible page without changing its base route. */
  views?: Readonly<Record<string, string>>;
  adminLibrary?: { id: string; grid: Entry };
}
let serial = 0;
function entry(route: Route, tab: Tab): Entry {
  return {
    key: ++serial,
    route,
    tab,
    offsets: {},
    query: "",
    area: "",
    filter: "",
    sort: "newest",
    season: 0,
    slide: 0,
  };
}
export const nav = history(entry({ page: "section", name: "Home" }, "Home"));
export const current = nav.current;
/** The section whose sidebar a page of lists keeps: the one it was opened from. */
export const listSection = ({ route, tab }: Entry): "Movies" | "TV" | undefined =>
  route.page === "section" && route.name === "My list" && (tab === "Movies" || tab === "TV")
    ? tab
    : undefined;
export const activeSection = computed(() => {
  const page = current();
  const { route, tab } = page;
  return listSection(page) ?? (route.page === "section" ? route.name : tab);
});
export const compactGrid = signal(false);
export const ambient = signal(true);
export const ambientStrengths = ["soft", "normal", "strong"] as const;
/** How much of the artwork the blurred backdrop shows. */
export const ambientStrength = signal<typeof ambientStrengths[number]>("normal");
export const bannerHeights = ["low", "normal", "tall"] as const;
/** Play a local trailer in the banner on Home, without sound at first. */
export const bannerTrailer = signal(false);
/** The height of the banner on Home. */
export const bannerHeight = signal<typeof bannerHeights[number]>("normal");
export const saved = signal<string[]>(["interstellar", "frieren"]);
/** Detail sections the viewer expanded this session, by kind ("cast", "clips"…). */
export const unfolded = signal<Record<string, boolean>>({});
export function toggleSaved(id: string) {
  saved.update((list) => (list.includes(id) ? list.filter((i) => i !== id) : [id, ...list]));
}
export const horizontal = new Set<object>();

export function openSection(name: Screen, area = "") {
  const previous = current();
  const tab = tabs.find((t) => t === name) ?? previous.tab;
  if (
    previous.route.page === "section" && previous.route.name === name && previous.area === area &&
    !previous.adminLibrary && !previous.views?.["now-playing"]
  ) {
    return;
  }
  const next = entry({ page: "section", name }, tab);
  next.area = area;
  nav.push(next);
}
export function openAdminLibrary(id: string, tab = "overview") {
  const previous = untracked(current);
  if (previous.adminLibrary?.id === id) return;
  const next = entry({ page: "section", name: "Settings" }, previous.tab);
  next.area = "Libraries";
  next.adminLibrary = { id, grid: previous };
  next.views = { "library-tab": tab };
  next.focus = "library-tab-" + tab;
  nav.push(next);
}

export function backToLibraries() {
  const grid = untracked(current).adminLibrary?.grid;
  if (!nav.backTo((page) => page === grid)) openSection("Settings", "Libraries");
}

export function pushView(
  page: Entry,
  changes: Partial<Pick<Entry, "filter" | "look" | "query" | "views">>,
  focus?: string,
  resetScroll = false,
) {
  if (page !== untracked(current)) return;
  nav.push({
    ...page,
    ...changes,
    key: ++serial,
    focus: focus ?? page.focus,
    offsets: resetScroll ? { sidebar: page.offsets.sidebar ?? 0 } : { ...page.offsets },
    browseOffset: resetScroll ? undefined : page.browseOffset,
  });
}

export function selectView(
  key: string,
  value: string,
  fallback: string,
  focus?: string,
  resetScroll = false,
) {
  const page = untracked(current);
  if ((page.views?.[key] ?? fallback) === value) return;
  pushView(page, { views: { ...page.views, [key]: value } }, focus, resetScroll);
}

export function selectFilter(value: string, fallback: string, resetScroll = false) {
  const page = untracked(current);
  if ((page.filter || fallback) === value) return;
  pushView(page, { filter: value }, "filter-" + value, resetScroll);
}

const libraryTabs: Record<string, Tab> = {
  movies: "Movies",
  tv: "TV",
  series: "TV",
  anime: "TV",
  music: "Music",
  albums: "Music",
  songs: "Music",
  books: "Books",
  audiobooks: "Books",
};
const libraryAreas: Record<string, string> = {
  music: "Artists",
  albums: "Albums",
  songs: "Songs",
  audiobooks: "Audiobooks",
};

export function openLibrary(destination: LibraryDestination) {
  if (destination.list) {
    const next = entry({ page: "section", name: "My list" }, untracked(current).tab);
    next.area = destination.list;
    nav.push(next);
    return;
  }
  const tab = libraryTabs[destination.group];
  if (!tab) return;
  const page = untracked(current);
  const browse = page.browse;
  if (
    page.route.page === "section" && !page.views?.["now-playing"] && browse &&
    (browse.view ?? "library") === (destination.view ?? "library") &&
    browse.group === destination.group &&
    (browse.library_id ?? null) === (destination.library_id ?? null) &&
    browse.sort === destination.sort &&
    (browse.collection ?? null) === (destination.collection ?? null) &&
    browse.genre === destination.genre && browse.keyword === destination.keyword &&
    browse.decade === destination.decade
  ) return;
  if (destination.view === "saved") {
    const next = entry({ page: "section", name: "My list" }, tab);
    next.browse = destination;
    next.filter = destination.group === "audiobooks" ? "Audiobooks" : tab;
    next.sort = destination.sort ?? next.sort;
    nav.push(next);
    return;
  }
  const next = entry({ page: "section", name: tab }, tab);
  next.area = destination.library_id
    ? "library:" + destination.library_id
    : libraryAreas[destination.group] ?? "Library";
  next.browse = destination;
  if (
    destination.sort || destination.collection || destination.genre || destination.keyword ||
    destination.decade
  ) {
    const query = defaultQuery();
    if (destination.genre) {
      query.field = { field: "genre", value: destination.genre, label: destination.genre };
    }
    if (destination.decade) {
      query.field = {
        field: "decade",
        value: destination.decade,
        label: destination.decade_label ?? destination.decade,
      };
    }
    if (destination.keyword) {
      query.field = {
        field: "keyword",
        value: destination.keyword,
        label: destination.keyword,
      };
    }
    const sort = destination.sort;
    if (sort && Object.hasOwn(sortLabels, sort)) {
      query.sort = sort as SortField;
      query.descending = startsDescending(query.sort);
    }
    if (destination.collection) {
      query.field = {
        field: "collection",
        value: destination.collection,
        label: destination.collection_label ?? destination.collection,
      };
      // The order the films came out in.
      query.sort = "year";
      query.descending = false;
    }
    next.library = query;
  }
  nav.push(next);
}
/** Drop routes, search terms and active media when an account or library mode changes. */
export function resetLibrary(keepSettings: boolean) {
  const old = current();
  batch(() => {
    stop();
    sleep.set(null);
    resetPreferencesForLibrary();
    const keep = keepSettings && old.route.page === "section" && old.route.name === "Settings";
    const next = entry({ page: "section", name: keep ? "Settings" : "Home" }, "Home");
    if (keep) next.area = old.area;
    nav.reset(next);
  });
}

function libraryScope() {
  const page = current();
  return page.libraryScope ?? page.browse?.library_id ??
    /^(?:library|dashboard):(.+)$/.exec(page.area)?.[1];
}
function openScoped(route: Route, tab: Tab, libraryId?: string) {
  const next = entry(route, tab);
  const scope = libraryScope();
  if (libraryId && libraryId === scope) next.libraryScope = scope;
  nav.push(next);
}
export function openTitle(title: Title) {
  const tab = (
    {
      movie: "Movies",
      tv: "TV",
      anime: "TV",
      artist: "Music",
      book: "Books",
      podcast: "Podcasts",
    } as const
  )[title.kind];
  const libraryId =
    title.kind === "movie" || title.kind === "tv" || title.kind === "anime" || title.kind === "book"
      ? title.server?.library_id
      : undefined;
  openScoped({ page: "detail", title }, tab, libraryId);
}
export function openAlbum(artist: Artist, album: Album) {
  nav.push(entry({ page: "album", artist, album }, "Music"));
}
export function openSeason(series: Series, season: number) {
  openScoped({ page: "season", series, season }, "TV", series.server?.library_id);
}
export function openEpisode(series: Series, episode: Episode) {
  openScoped({ page: "episode", series, episode }, "TV", series.server?.library_id);
}
export function openPerson(id: string, scopedLibrary?: string | null) {
  const next = entry({ page: "person", person: id }, current().tab);
  next.libraryScope = scopedLibrary === null ? undefined : scopedLibrary ?? current().libraryScope;
  nav.push(next);
}
export function readBook(book: Book) {
  nav.push(entry({ page: "reader", book }, "Books"));
}

// Hidden sample titles keep their progress and return when playback resumes.
const hiddenItems = signal<Record<string, boolean>>({});
/** Continue's titles by activity, the most recent first: a movie's, series', book's or audiobook's ID. */
const lately = signal<string[]>([]);
/** New progress on `id` puts its title back in Continue, first. */
function resumed(id: string, key: string) {
  batch(() => {
    if (untracked(hiddenItems)[id]) {
      hiddenItems.update((all) => {
        const next = { ...all };
        delete next[id];
        return next;
      });
    }
    if (untracked(lately)[0] !== key) {
      lately.update((list) => [
        key,
        ...list.filter((k) => k !== key),
      ]);
    }
  });
}

/** Where a book was left: the reader's place, how far through the book that is, and how to say it. */
export interface Place {
  /** An EPUB's chapter plus the part of it read (3.4); a PDF's or comic's page index; a text's page. */
  at: number;
  /** How far through the book, from 0 to 1. */
  fraction: number;
  /** "Page 4 of 9", "38% · Chapter 6 of 15". */
  label: string;
  /** When it was saved, for the order of "Continue reading". */
  time: number;
}
export interface Bookmark {
  at: number;
  label: string;
}
/** Local places for the sample reader. Server books keep their own progress. */
export const places = signal<Record<string, Place>>(
  Object.fromEntries(
    reading.map((r, i) => [
      r.book.id,
      {
        at: r.page,
        fraction: r.page / r.book.pages,
        label: `Page ${r.page} of ${r.book.pages}`,
        time: -i,
      },
    ]),
  ),
);
export function savePlace(id: string, place: Omit<Place, "time">) {
  places.update((all) => ({ ...all, [id]: { ...place, time: Date.now() } }));
  resumed(id, id);
}
const begun = (p?: Place) => !!p && (p.fraction > 0 || p.at > 0) && p.fraction < 0.995;
/** Sample books started and not finished, the most recently read first, without those removed from Continue. */
const sampleReading = computed(() =>
  catalog
    .books()
    .filter((b) => begun(places()[b.id]) && !hiddenItems()[b.id])
    .sort((a, b) => places()[b.id].time - places()[a.id].time)
);
/** Where a book is, as Continue shows it: the server's position and fraction, or the sample reader's place. */
export function readingPlace(book: Book): { label: string; fraction: number } {
  const r = catalog.latest(book.server);
  if (!r) return places()[book.id] ?? { label: "", fraction: 0 };
  const label = r.unit === "chapter" && r.position != null
    ? "Chapter " + (r.position + 1)
    : r.unit === "page" && r.position
    ? "Page " + r.position
    : "";
  return {
    label: r.watch_state === "unwatched" ? "" : label,
    fraction: r.progress_fraction ?? 0,
  };
}
/** Each book's bookmarks by book ID, in reading order. */
export const bookmarks = signal<Record<string, Bookmark[]>>({});
export function toggleBookmark(id: string, mark: Bookmark) {
  bookmarks.update((all) => {
    const list = all[id] ?? [];
    const next = list.some((m) => m.at === mark.at)
      ? list.filter((m) => m.at !== mark.at)
      : [...list, mark].sort((a, b) => a.at - b.at);
    return { ...all, [id]: next };
  });
}
export function openStation(station: Station) {
  nav.push(entry({ page: "station", station }, "Radio"));
}
export function openAudiobook(book: Audiobook) {
  openScoped(
    { page: "audiobook", book },
    fixtures() ? "Podcasts" : "Books",
    book.server?.library_id,
  );
}

// Store the originating control on its history entry so a newly mounted
// page can return focus without keeping every previous screen alive.
export function rememberFocus(id: string) {
  // The title-bar history buttons stay mounted between pages.
  if (!expanded() && id !== "back" && id !== "forward") current().focus = id;
}
export function restoreFocus(page: Entry, id: string, node: ViewRef) {
  if (page.focus !== id) return;
  queueMicrotask(() => {
    if (current() === page && page.focus === id) node.focus();
  });
}

const initial = ["breaking-bad", "inception", "jujutsu-kaisen", "sherlock", "alien", "frieren"];
const samples = initial.flatMap((id, i) => {
  const title = videos.find((v) => v.id === id);
  if (!title) return [];
  const ep = title.kind === "movie" ? undefined : seriesEpisodes(title)[(i % 2) + 1]?.episode;
  return [movieItem(title, ep)];
});
export const positions = signal<Record<string, number>>(
  Object.fromEntries(
    samples.map((p, i) => [p.id, Math.floor(p.duration * [0.67, 0.42, 0.26, 0.81, 0.33, 0.52][i])]),
  ),
);
const recent = signal(samples);
const inProgress = (item: Playable) =>
  positions()[item.id] > 0 && positions()[item.id] < item.duration;
/** The ID that holds a movie's or episode's progress: the server's, else the sample's. */
const progressId = (item: Playable) => item.episode?.server?.id ?? item.id;
// Sample titles started and not finished, in Continue or not.
const underway = computed(() => recent().filter(inProgress));
/** Sample movies and episodes in Continue: started, not finished and not removed. */
export const unfinished = computed(() =>
  underway().filter((item) => !hiddenItems()[progressId(item)])
);
const itemsOf = (t: ScreenTitle) =>
  t.kind === "movie"
    ? [movieItem(t)]
    : seriesEpisodes(t).map(({ episode }) => movieItem(t, episode));

// A server movie or episode shows its own record's progress. The samples
// keep theirs in `positions`.
const recordOf = (item: Playable) =>
  catalog.latest(
    item.episode?.server ?? (item.video?.kind === "movie" ? item.video.server : undefined),
  );
/** Where a movie or episode resumes, in seconds. Zero starts it from the beginning. */
export function resumeAt(item: Playable) {
  const r = recordOf(item);
  if (r) return (r.resume_position ?? 0) / 1000;
  return inProgress(item) ? positions()[item.id] : 0;
}
/** How far through a movie or episode the viewer is, from 0 to 1, or undefined when unknown. */
export function playedFraction(item: Playable) {
  const r = recordOf(item);
  if (r) return r.progress_fraction ?? undefined;
  return item.duration > 0 ? Math.min(1, (positions()[item.id] ?? 0) / item.duration) : undefined;
}
/** Whether a movie or episode was watched to its end. */
export function itemWatched(item: Playable) {
  const r = recordOf(item);
  if (r) return r.watch_state === "watched";
  return item.duration > 0 && (positions()[item.id] ?? 0) >= item.duration;
}
/** "S1 E2" for an episode: the server's numbers, or the sample season's. */
export function episodeLabel(item: Playable) {
  const e = item.episode;
  if (e?.server) return episodeCode(e.server);
  const t = item.video;
  if (!e || !t || t.kind === "movie") return "";
  const season = t.seasons.find((s) => s.episodes.some((x) => x.id === e.id));
  return season ? "S" + season.number + " E" + e.number : "";
}
/** The player's item for a movie or one episode. A server episode's label uses the server's numbers. */
export function videoItem(t: ScreenTitle, episode?: Episode, file?: MediaFile): Playable {
  if (t.kind === "movie" || !t.server) return movieItem(t, episode, file);
  if (!episode) {
    return {
      id: t.id,
      title: t.title,
      subtitle: caption(t),
      video: t,
      image: landscape(t),
      duration: 0,
    };
  }
  return {
    ...movieItem(t, episode),
    subtitle: [episodeCode(episode.server), absoluteCode(t, episode.server), episode.title]
      .filter(Boolean).join("  ·  "),
  };
}
/** "No. 29" for an anime episode past the first season, as fans and release names count. */
function absoluteCode(t: ScreenTitle, r?: Episode["server"]) {
  const number = r?.absolute_number;
  return t.kind === "anime" && number && number !== r?.number ? "No. " + number : "";
}
/** A server title's watch state; for a series, whether every available episode is finished. */
export function isWatched(t: ScreenTitle) {
  if (t.server) return catalog.latest(t.server).watch_state === "watched";
  const items = itemsOf(t);
  return items.length > 0 &&
    items.every((i) => (positions()[i.id] ?? 0) > 0 && positions()[i.id] >= i.duration);
}
// Writes to one item reach the server in order, even on a slow connection.
const changes = new Map<string, Promise<void>>();
function writePosition<T>(
  id: string,
  write: () => Promise<T>,
  rollback: () => void,
  done: (answer: T) => void,
) {
  const session = untracked(sessionVersion);
  const commit = async () => {
    if (session !== untracked(sessionVersion)) return;
    try {
      const answer = await write();
      if (session === untracked(sessionVersion)) done(answer);
    } catch (e) {
      if (session !== untracked(sessionVersion) || changes.get(id) !== pending) return;
      rollback();
      playbackError.set(describe(e));
      void catalog.refresh();
    }
  };
  const pending: Promise<void> = (changes.get(id) ?? Promise.resolve()).then(commit);
  changes.set(id, pending);
  void pending.finally(() => {
    if (changes.get(id) === pending) changes.delete(id);
  });
}
/** Puts back what a watched change replaced. Resolves with the number of episodes kept because they played since. */
export type WatchedUndo = () => Promise<number>;
// The server keeps the replaced positions behind a token for ten minutes.
function serverUndo(item: ServerItem, token: string, parts: string[]): WatchedUndo {
  const session = untracked(sessionVersion);
  return async () => {
    if (session !== untracked(sessionVersion)) return 0;
    try {
      const { skipped } = await request("POST", "/v1/items/{id}/watched/undo", {
        path: { id: item.id },
        body: { undo: token },
      });
      if (session !== untracked(sessionVersion)) return 0;
      catalog.forget([item.id, ...parts]);
      void catalog.refreshPlayed(item);
      return skipped;
    } catch (e) {
      if (session === untracked(sessionVersion)) playbackError.set(describe(e));
      return 0;
    }
  };
}
// The server marks a movie or an episode, or every available episode of a
// season or series, and returns the item. Loaded rows show the change until
// it answers, and the rest follows from the pages read after it.
function markServerWatched(id: string, on: boolean, parts: string[] = []) {
  const state: Partial<ServerItem> = {
    watch_state: on ? "watched" : "unwatched",
    finished: on,
    progress_fraction: on ? 1 : 0,
    resume_position: 0,
    position: 0,
  };
  return new Promise<WatchedUndo | undefined>((resolve) => {
    const rollback = catalog.hold(Object.fromEntries([id, ...parts].map((key) => [key, state])));
    writePosition(
      id,
      () =>
        request("PUT", "/v1/items/{id}/watched", {
          path: { id },
          query: { return_item: true },
          body: { finished: on },
        }),
      () => {
        rollback();
        resolve(undefined);
      },
      (change) => {
        if (!change) {
          void catalog.refresh();
          return resolve(undefined);
        }
        const item = serverItem(change);
        catalog.noteItem(item, parts);
        void catalog.refreshPlayed(item);
        resolve(change.undo ? serverUndo(item, change.undo, parts) : undefined);
      },
    );
  });
}
// A sample records each item as played to the end, so resume points and
// Continue follow from the same positions. Undo puts the old ones back.
function markSamples(items: Playable[], on: boolean): Promise<WatchedUndo> {
  const before = untracked(positions);
  positions.update((values) => {
    const next = { ...values };
    for (const i of items) next[i.id] = on ? i.duration : 0;
    return next;
  });
  return Promise.resolve(async () => {
    positions.update((values) => {
      const next = { ...values };
      for (const { id } of items) {
        if (id in before) next[id] = before[id];
        else delete next[id];
      }
      return next;
    });
    return 0;
  });
}
/** Marks a season watched or unwatched: every available episode in it. */
export function markSeasonWatched(series: Series, season: number, on: boolean) {
  const s = series.seasons[season];
  if (!s) return Promise.resolve(undefined);
  if (s.server) return markServerWatched(s.id, on, s.episodes.map((e) => e.id));
  return markSamples(s.episodes.map((e) => movieItem(series, e)), on);
}
/** Marks a movie, or every available episode of a series, watched or unwatched. */
export function markWatched(t: ScreenTitle, on: boolean) {
  if (t.server) {
    return markServerWatched(
      t.id,
      on,
      t.kind === "movie" ? [] : t.seasons.flatMap((s) => [s.id, ...s.episodes.map((e) => e.id)]),
    );
  }
  return markSamples(itemsOf(t), on);
}
/** Apply a row action to one episode, leaving the rest of the series alone. */
export function markItemWatched(item: Playable, on: boolean) {
  const title = item.video;
  if (!title) return Promise.resolve(undefined);
  if (!item.episode) return markWatched(title, on);
  if (item.episode.server) return markServerWatched(item.episode.server.id, on);
  return markSamples([item], on);
}
/** The episode the server picked for a series or season, loaded or not, as the player's item. */
function nextFrom(t: Series, n?: NextEpisode | null) {
  if (!n) return videoItem(t);
  const loaded = t.seasons.flatMap((s) => s.episodes).find((e) => e.id === n.id);
  const episode: Episode = loaded ?? {
    id: n.id,
    number: n.number ?? 0,
    title: n.title,
    minutes: Math.round((n.duration_ms ?? 0) / 60000),
    server: {
      id: n.id,
      library_id: t.server!.library_id,
      kind: n.kind,
      title: n.title,
      children: 0,
      season: n.season,
      number: n.number,
      duration_ms: n.duration_ms,
      position: n.position,
      unit: n.unit,
      resume_position: n.position,
    },
  };
  return videoItem(t, episode);
}
/** What Play starts: a movie, the server's next episode of a series, or a sample in progress. */
export function nextItem(t: ScreenTitle) {
  if (t.server) {
    return t.kind === "movie" ? movieItem(t) : nextFrom(t, catalog.latest(t.server).next);
  }
  const known = underway().find((item) => item.video?.id === t.id);
  if (known || t.kind === "movie") return known ?? movieItem(t);
  // A series out of Continue still resumes its episode in progress.
  return itemsOf(t).find(inProgress) ?? movieItem(t);
}
/** What Play starts in a season: the server's pick, or the first sample episode in progress, else the first unwatched. */
export function seasonNext(t: Series, s: Season): Playable | undefined {
  if (t.server) return s.server ? nextFrom(t, catalog.latest(s.server).next) : undefined;
  const items = s.episodes.map((e) => movieItem(t, e));
  return items.find((i) => resumeAt(i) > 0) ?? items.find((i) => !itemWatched(i));
}
/** Whether every episode of a season is watched: the server's state, or the samples' positions. */
export function seasonWatched(t: Series, s: Season) {
  if (s.server) return catalog.latest(s.server).watch_state === "watched";
  return s.episodes.length > 0 && s.episodes.every((e) => itemWatched(movieItem(t, e)));
}
/** Whether Play can start: the server found a usable file for the movie or the next episode. */
export function canPlay(t: ScreenTitle, item: Playable, file?: MediaFile) {
  if (!t.server) return t.kind === "movie" || !!item.episode;
  if (t.kind === "movie") return t.server.playable !== false && file?.available !== false;
  if (!item.episode) return false;
  // The server's own flag for its pick, else the episode's record.
  const next = catalog.latest(t.server).next;
  if (next?.id === item.episode.id && next.playable != null) return next.playable;
  return item.episode.server?.playable !== false;
}
export interface QueueSource {
  name: string;
  open: () => void;
}

/** A list or search page, including its filters and position when playback began. */
export function queueSourceForPage(name: string): QueueSource {
  const page = untracked(current);
  const destination = { ...page, offsets: { ...page.offsets } };
  return {
    name,
    open: () => {
      const active = current();
      if (active.key !== destination.key || active.query !== destination.query) {
        nav.push({ ...destination, key: ++serial, offsets: { ...destination.offsets } });
      }
    },
  };
}

export const queue = signal<Playable[]>([]);
export const queueIndex = signal(0);
export const queueSource = signal<QueueSource | null>(null);
// An episode can play after a song locally without joining the account queue.
const localPodcastQueue = signal(false);
export const audioStart = signal(0);
export const requestedAudio = signal<
  { intent: AudioIntent; queueRevision?: string; seek?: number } | null
>(null);
export const selectingAudio = signal<AudioIntent | null>(null);
let audioTurn = 0;
let openingQueue = 0;
let audioMoves: { turn: number; done: Promise<void> } | undefined;
export const playing = computed(() => queue()[queueIndex()]);
export const paused = signal(false);
export const expanded = signal(false);
export const position = signal(0);
/** The preferred subtitles: `off`, `forced` or an ISO 639-2 code. The server applies it when playback starts. */
export const subtitles = signal("off");
/** The preferred audio language: `original` or an ISO 639-2 code. */
export const audioLanguage = signal("original");
/** Saves a playback language preference as the server's code. Earlier clients saved labels. */
export function choosePlaybackLanguage(kind: "audio" | "subtitles", code: string) {
  (kind === "audio" ? audioLanguage : subtitles).set(preferenceCode(code));
}
/** Hide full subtitles while the audio is in the same language. */
export const subtitlesForeignOnly = signal(false);
export type SubtitleKind = "text" | "styled" | "image";
/** The kinds of subtitle to choose when a language has several, best first, or "any". */
export const subtitleFormat = signal<string>("any");
/** Start the following episode when one ends. */
export const autoplay = signal(true);
/** Jump over each intro and recap once, when playback reaches it. */
export const skipIntros = signal(false);
/** Jump over the preview of the next episode. */
export const skipPreviews = signal(false);
/** Lyrics in Latin letters, and in the listener's language, where a song has them. */
export const lyricsRomaji = signal(false);
export const lyricsTranslation = signal(false);
/** The chosen audio stream of the playing file, by position. */
export const audioTrack = signal(0);
export const audioActive = computed(() => !!playing() && !expanded());
export function savePosition() {
  const p = playing();
  // Server sessions write their own progress.
  if (!p || p.live || p.serverVideo || p.serverAudio) return;
  const value = position();
  positions.update((values) => ({ ...values, [p.id]: value }));
  if (p.video) {
    recent.update((list) => [p, ...list.filter((i) => i.video?.id !== p.video!.id)]);
    resumed(progressId(p), p.video.id);
  } else if (p.audiobook) resumed(p.audiobook.id, p.audiobook.id);
}
/** A song has no place to go on from: every start plays it from its beginning.
 * Only the account's own queue, after the app was closed, goes on where it was. */
const alwaysBegins = (item: Playable) =>
  item.serverAudio
    ? item.serverAudio.kind === "track"
    : !!item.album && !item.audiobook && !item.podcast;
export function start(
  items: Playable[],
  index = 0,
  begin = false,
  options?: { album?: string; seek?: number; source?: QueueSource },
) {
  const item = items[index];
  if (!item) return;
  if (forParty(songId(item) ? items.slice(index).map(songId) : [], true)) return;
  const fromStart = begin || alwaysBegins(item);
  const turn = ++audioTurn;
  const sameQueue = items === untracked(queue);
  const { artist, album } = item;
  const albumSource = options?.album && artist && album
    ? { name: album.title, open: () => openAlbum(artist, album) }
    : null;
  const source = options?.source ?? (sameQueue ? untracked(queueSource) : albumSource);
  batch(() => {
    if (!sameQueue) localPodcastQueue.set(items.some((entry) => !!entry.podcast));
    if (item.serverAudio && !untracked(fixtures)) {
      void startServerAudio(items, index, fromStart ? "start" : "resume", turn, {
        ...options,
        source,
      });
      return;
    }
    openingQueue = 0;
    selectingAudio.set(null);
    shared.items = undefined;
    beginPlayback(items, index, fromStart, undefined, source);
  });
}

function beginPlayback(
  items: Playable[],
  index: number,
  fromStart: boolean,
  audio?: NonNullable<ReturnType<typeof requestedAudio>>,
  source = untracked(queueSource),
) {
  savePosition();
  const item = items[index];
  if (items !== queue()) {
    ordered = [];
    shuffled.set(false);
  }
  const value = item.serverChapter
    ? item.serverChapter.resume_position / 1000
    : item.serverAudio
    ? (item.serverAudio.finished ? 0 : (item.serverAudio.position ?? 0) / 1000)
    : item.serverVideo
    ? item.serverVideo.source().start
    : (positions()[item.id] ?? 0);
  batch(() => {
    requestedAudio.set(audio ?? null);
    parked.set(null);
    activeAudio.set(null);
    if (audio) audioStart.update((n) => n + 1);
    queueSource.set(source);
    queue.set(items);
    queueIndex.set(index);
    position.set(
      fromStart || (!item.serverVideo && item.duration > 0 && value >= item.duration) ? 0 : value,
    );
    paused.set(false);
    // A sample plays its default track; the server picks a server video's.
    audioTrack.set(Math.max(0, (item.file?.audio ?? []).findIndex((a) => a.default)));
    expanded.set(!!(item.video || item.serverVideo));
  });
}
export const playbackError = signal("");
/** Plays again after a failure the server says can pass, such as a changed file. */
export const playbackRetry = signal<(() => void) | null>(null);
export const openingVideo = signal(false);
/** What the server offers after the playing episode, for the Up Next card. */
export const upNextItem = signal<Playable | null>(null);
let opening = 0;
let runs = 0;

// The server's records come through the catalog's own mapping, with their
// series and season, so the player shows what the pages show.
async function dress(id: string, ids: string[]) {
  const model = await catalog.hydrate(ids.filter(Boolean));
  const find = (record: string) => {
    const film = model.films.find((f) => f.id === record);
    if (film) return videoItem(film);
    for (const series of model.tv) {
      for (const season of series.seasons) {
        const episode = season.episodes.find((e) => e.id === record);
        if (episode) return videoItem(series, episode);
      }
    }
  };
  return { id, find };
}
/** The player's item for the server's record, before the catalog's mapping arrives. */
function recordItem(id: string, s: PlaySource, shown: Playable, session: ServerPlayback): Playable {
  const r = s.item;
  const same = shown.episode ? shown.episode.id === r.id : shown.video?.id === r.id;
  const base: Playable = same ? shown : {
    id,
    title: r.kind === "episode" ? (r.series_title ?? shown.title) : r.title,
    subtitle: r.kind === "episode"
      ? [episodeCode(r), r.title].filter(Boolean).join("  ·  ")
      : shown.subtitle,
    image: shown.image,
    duration: 0,
    video: shown.video,
  };
  return { ...base, id, duration: s.total, serverVideo: session };
}
/** Starts a server video through POST /v1/play. The server picks the file, the tracks and the start. */
async function streamPlay(
  choice: PlayRequest,
  shown: Playable,
  preview = false,
  /** Set when the party itself opens it. */
  wanted?: () => boolean,
): Promise<ServerPlayback | undefined> {
  if (!wanted) {
    const id = shown.episode?.server?.id ??
      (!shown.video || shown.video.kind === "movie" ? choice.item : undefined);
    if (forParty([id], true)) return;
  }
  const operation = ++opening;
  const version = sessionVersion();
  const page = current().key;
  const currentRequest = () =>
    operation === opening && version === untracked(sessionVersion) &&
    (wanted ? wanted() : page === untracked(current).key);
  batch(() => {
    playbackError.set("");
    playbackRetry.set(null);
    openingVideo.set(true);
  });
  try {
    const { platform } = await import("nsh");
    const web = platform.os === "web";
    if (!web && !Video.available()) {
      return void playbackError.set(
        "Video plays in the Heya desktop app. This copy was made without its player.",
      );
    }
    const session = await openPlay(choice, {
      ...(web ? webPlaybackProfile() : nativePlaybackProfile()),
      ...(pictureLimit() ? { max_height: pictureLimit() } : {}),
    }, preview);
    if (!currentRequest()) return void session.close();
    const id = "play-" + ++runs;
    let latest = recordItem(id, session.source(), shown, session);
    const show = (s: PlaySource) => {
      latest = recordItem(id, s, latest, session);
      const offer = s.up_next.action === "next_episode" ? s.up_next.item : undefined;
      const series = latest.video;
      const preview = offer && series?.server && series.kind !== "movie"
        ? nextFrom(series, {
          ...offer,
          position: offer.resume_position ?? 0,
          unit: offer.unit ?? "ms",
        })
        : null;
      const still = offer?.artwork?.still ?? offer?.artwork?.backdrop;
      const fallback = preview && still ? { ...preview, image: still } : preview;
      upNextItem.set(fallback);
      void dress(id, [s.item.id, offer?.id ?? ""]).then(({ find }) => {
        if (untracked(playing)?.serverVideo !== session || untracked(session.source) !== s) return;
        const item = find(s.item.id);
        if (item) latest = { ...item, id, duration: s.total, serverVideo: session };
        batch(() => {
          queue.set([latest]);
          upNextItem.set(offer ? find(offer.id) ?? fallback : null);
        });
      }).catch(() => {});
      return latest;
    };
    // A transition or replacement keeps the player and swaps what it shows.
    let itemId = session.source().item.id;
    session.onSource((s) => {
      if (untracked(playing)?.serverVideo !== session) return;
      const nextEpisode = s.item.id !== itemId && s.item.kind === "episode";
      itemId = s.item.id;
      batch(() => {
        queue.set([show(s)]);
        position.set(session.seekTarget() ?? s.start);
        if (nextEpisode) paused.set(false);
      });
    });
    if (!wanted) start([show(session.source())], 0, false);
    else {
      audioTurn++;
      openingQueue = 0;
      shared.items = undefined;
      batch(() => {
        localPodcastQueue.set(false);
        selectingAudio.set(null);
        beginPlayback([show(session.source())], 0, true, undefined, null);
        // The party says when it runs.
        paused.set(true);
      });
    }
    return session;
  } catch (e) {
    if (!currentRequest()) return;
    const { platform } = await import("nsh");
    const problem = playProblem(e, platform.os === "web");
    batch(() => {
      playbackError.set(problem.message);
      playbackRetry.set(problem.retry ? () => void streamPlay(choice, shown, preview) : null);
    });
  } finally {
    if (operation === opening) openingVideo.set(false);
  }
}
/** Opens the file that a party plays, paused. `wanted` turns false when the party moved on. */
export const playForParty = (
  item: string,
  file_id: string | undefined,
  shown: Playable,
  wanted: () => boolean,
) => streamPlay({ item, intent: "start", ...(file_id ? { file_id } : {}) }, shown, false, wanted);
const contextOf = (t: ScreenTitle, season?: Season): PlayContext | undefined =>
  t.kind === "movie"
    ? undefined
    : season?.server
    ? { kind: "season", id: season.id }
    : { kind: "series", id: t.id };
/**
 * Plays a movie, or an episode of a series. On a server, the request names the
 * movie or the episode and its context: a season stops at the season's end.
 */
export function playVideo(t: ScreenTitle, item = nextItem(t), fromStart = false, season?: Season) {
  if (t.server) {
    const episode = t.kind === "movie" ? undefined : item.episode?.server?.id;
    if (t.kind !== "movie" && !episode) {
      return playbackError.set("This series has no episodes yet.");
    }
    const choice: PlayRequest = t.kind === "movie"
      ? {
        item: t.id,
        intent: fromStart ? "start" : "resume",
        // An edition picked on the title's page; otherwise the server picks.
        ...(untracked(current).edition ? { file_id: untracked(current).edition } : {}),
      }
      : { item: episode!, intent: fromStart ? "start" : "episode", context: contextOf(t, season) };
    void streamPlay(choice, item);
    return;
  }
  const items = t.kind === "movie"
    ? [item]
    : seriesEpisodes(t).map(({ episode }) => movieItem(t, episode));
  start(
    items,
    Math.max(
      0,
      items.findIndex((i) => i.id === item.id),
    ),
    fromStart,
  );
}
/** Plays one file of an episode from the start, to see what is in it. It leaves no history. */
export function playFile(episode: string, file: string, title: string) {
  void streamPlay(
    { item: episode, intent: "start", file_id: file },
    { id: episode, title, subtitle: "", image: "", duration: 0 },
    true,
  );
}
/** Plays an episode the server draws from a series or a season. */
export function playRandom(t: Series, season?: Season) {
  void streamPlay(
    { item: season?.id ?? t.id, intent: "random", context: contextOf(t, season) },
    videoItem(t),
  );
}
/** Plays what a detail page's Play names: the root title, season or episode, resumed or from the start. The server picks the episode. */
export function playRoot(
  t: ScreenTitle,
  root: string,
  intent: "resume" | "start" | "episode",
  season?: Season,
  versions?: ServerItem["video_versions"],
  /** What to go on with afterwards, such as an order of a collection. */
  context?: PlayContext,
) {
  const selected = untracked(current).edition;
  const version = versions?.find((v) => v.file_id === selected);
  const file = version?.file_id ?? (!versions && t.kind === "movie" ? selected : undefined);
  void streamPlay(
    {
      item: version?.item_id ?? root,
      intent,
      context: context ??
        (version?.series_id ? { kind: "series", id: version.series_id } : contextOf(t, season)),
      ...(file ? { file_id: file } : {}),
    },
    (untracked(partyControls) && t.kind !== "movie" &&
      (season ? seasonNext(t, season) : nextItem(t))) || videoItem(t),
  );
}
/** Plays a season to its end: the episode in progress or the next unwatched one. A watched season, or `fromStart`, begins at the first. */
export function playSeason(t: Series, season: Season, fromStart = false) {
  const first = fromStart || seasonWatched(t, season);
  if (season.server) return playRoot(t, season.id, first ? "start" : "resume", season);
  const episode = season.episodes[0];
  if (!episode) return;
  playVideo(t, (first ? undefined : seasonNext(t, season)) ?? movieItem(t, episode), first, season);
}
export function endRevokedStream() {
  stop();
  if (!untracked(signedIn)) return;
  nav.reset(entry({ page: "section", name: "Home" }, "Home"));
  playbackError.set("Playback ended. The server closed the session or access changed.");
  void catalog.refresh(true);
}

/** What the controls do while a party plays: they act for everybody in it. */
export interface PartyControls {
  toggle: () => void;
  seek: (seconds: number) => void;
  advance: (by: number) => void;
  canAdvance: (by: number) => boolean;
  /** Leaves the common time. The party goes on. */
  stop: () => void;
  /** Puts these titles in the queue, and plays the first when `now`. */
  add: (ids: string[], now: boolean) => void;
}
export const partyControls = signal<PartyControls | null>(null);
/** Sends what somebody starts or queues to the party. False without one. */
function forParty(ids: (string | undefined)[], now: boolean) {
  const party = untracked(partyControls);
  if (!party) return false;
  party.add(ids.filter((id) => id !== undefined), now);
  return true;
}
const songId = (item: Playable) =>
  item.serverAudio?.kind === "track" && !item.serverChapter ? item.serverAudio.id : undefined;
/** Shows what the party plays. The account's own queue waits on the server. */
export function showParty(item: Playable | undefined, seconds = 0) {
  const items = untracked(queue);
  if (item ? items.length === 1 && items[0].id === item.id : !items.length) return;
  savePosition();
  audioTurn++;
  openingQueue = 0;
  shared.items = undefined;
  batch(() => {
    playbackError.set("");
    playbackRetry.set(null);
    selectingAudio.set(null);
    requestedAudio.set(null);
    parked.set(null);
    localPodcastQueue.set(false);
    queueSource.set(null);
    queue.set(item ? [item] : []);
    queueIndex.set(0);
    position.set(seconds);
    if (!item?.video && !item?.serverVideo) expanded.set(false);
  });
}
export function stop() {
  const party = untracked(partyControls);
  if (party) return party.stop();
  audioTurn++;
  openingQueue = 0;
  selectingAudio.set(null);
  opening++;
  openingVideo.set(false);
  playbackError.set("");
  playbackRetry.set(null);
  upNextItem.set(null);
  savePosition();
  batch(() => {
    queueOpen.set(false);
    ordered = [];
    shuffled.set(false);
    requestedAudio.set(null);
    parked.set(null);
    localPodcastQueue.set(false);
    queueSource.set(null);
    queue.set([]);
    queueIndex.set(0);
    expanded.set(false);
  });
}
export function advance(by: number) {
  const party = untracked(partyControls);
  if (party) return party.advance(by);
  if (playing()?.serverAudio && !localPodcastQueue()) {
    const moves = audioMoves?.turn === audioTurn
      ? audioMoves
      : { turn: audioTurn, done: Promise.resolve() };
    audioMoves = moves;
    moves.done = moves.done.then(async () => {
      if (moves.turn !== audioTurn || playStored(by)) return;
      const waiting = untracked(parked);
      if (!waiting && untracked(link) === "offline") {
        return announce(
          "The " + (by > 0 ? "next" : "previous") +
            " song is not on this device. The server does not answer.",
        );
      }
      const command = waiting
        ? { intent: queueIntent(waiting, "resume") }
        : untracked(requestedAudio);
      // The next press can arrive before the first track has a deck.
      // Read the order of the selection that the server just accepted.
      const audio = untracked(activeAudio)
        ? await refreshAudioOrder()
        : command
        ? await readAudioOrder({ ...command.intent, repeat: untracked(repeat) })
        : null;
      if (moves.turn !== audioTurn || !audio) return;
      const member = by > 0 ? audio.next_id : audio.previous_id;
      if (member) {
        moves.turn = ++audioTurn;
        await playAudioNeighbor(by, audio.context, member, moves.turn);
      }
    }).catch((e) => {
      if (moves.turn === audioTurn && !playStored(by)) {
        announce("Could not read the playback order. " + describe(e), "poor");
      }
    });
    return;
  }
  const index = queueIndex() + by;
  if (queue()[index]) start(queue(), index, true);
  else if (repeat() === "all" && queue().length) {
    start(queue(), by > 0 ? 0 : queue().length - 1, true);
  }
}
export function canAdvance(by: number) {
  const party = partyControls();
  if (party) return party.canAdvance(by);
  if (playing()?.serverAudio && !localPodcastQueue()) {
    if (parked()) return !!queue()[queueIndex() + by];
    const audio = activeAudio();
    // The first song still opens. A press on Next reads the order from the server.
    if (!audio) return by > 0 && !!requestedAudio();
    return !currentAudioOrder(audio) || !!(by > 0 ? audio.next_id : audio.previous_id);
  }
  return !!queue()[queueIndex() + by] || (repeat() === "all" && queue().length > 0);
}
export const repeat = signal<"off" | "all" | "one">("off");
export const shuffled = signal(false);
export const volume = signal(0.8);
export const queueOpen = signal(false);
// A ten-band equalizer, from 31 Hz to 16 kHz, in decibels. The native audio
// path applies it; the fixture transport keeps the settings only.
export const bands = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
export const presets: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Bass boost": [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  Vocal: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
  Treble: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Loudness: [5, 4, 2, 0, -1, -1, 0, 2, 4, 5],
};
export interface ToneEqualizer {
  on: boolean;
  preset: string;
  gains: number[];
}

/** The default EQ, saved by the existing account or fixture preferences. */
export const equalizer = signal<ToneEqualizer>({ on: false, preset: "Flat", gains: presets.Flat });

export interface OutputEqualizerProfile {
  tone?: ToneEqualizer;
  correction?: HeadphoneCorrection;
}

export const audioOutput = signal<AudioOutputDevice | null>(null);
export const outputProfilesReady = signal(false);
export const outputProfiles = signal<Record<string, OutputEqualizerProfile>>({});
export const profileOutputId = computed(() => {
  const device = audioOutput();
  return device?.stable && outputProfilesReady() ? device.id : null;
});
export const outputProfile = computed(() => {
  const id = profileOutputId();
  const profiles = outputProfiles();
  return id && Object.hasOwn(profiles, id) ? profiles[id] : undefined;
});
export const outputTone = computed(() => outputProfile()?.tone ?? equalizer());
export const outputToneSaved = computed(() => !!outputProfile()?.tone);
export const outputCorrection = computed(() => outputProfile()?.correction);

export function setOutputProfile(id: string, change: Partial<OutputEqualizerProfile>) {
  if (id !== untracked(profileOutputId)) return;
  outputProfiles.update((profiles) => {
    const existing = Object.hasOwn(profiles, id) ? profiles[id] : undefined;
    const profile = { ...existing, ...change };
    const next = { ...profiles };
    if (profile.tone || profile.correction) next[id] = profile;
    else delete next[id];
    return next;
  });
}

export function setOutputTone(tone: ToneEqualizer) {
  const id = untracked(profileOutputId);
  if (id && untracked(outputToneSaved)) setOutputProfile(id, { tone });
  else equalizer.set(tone);
}

export function setOutputToneBand(index: number, gain: number) {
  const { gains } = untracked(outputTone);
  setOutputTone({
    on: true,
    preset: "Custom",
    gains: gains.map((value, i) => i === index ? gain : value),
  });
}
/** Seconds a track's end overlaps the next one's start; 0 plays tracks gaplessly. Native audio only. */
export const crossfade = signal(0);
// Native music (player/audio.tsx), where the engine is available: while it
// plays the item, it reports the position, the file's length and the end,
// and the fixture clock counts only the sleep timer.
export const native = signal<
  { id: string; length: number; seek: (seconds: number) => void } | null
>(null);
const nativeOwns = (p?: Playable) => !!p && native()?.id === p.id;
const videoTransportItem = computed(() => playing()?.id);
export const videoTransport = linkedSignal<
  {
    duration(): number;
    rate(): number;
    seek(seconds: number, near?: boolean): void;
  } | null
>(() => {
  videoTransportItem();
  return null;
});
/** The playing item's length in seconds: the played file's while the engine plays it. */
export function length() {
  const p = playing();
  const duration = videoTransport()?.duration();
  if (duration && duration > 0) return duration;
  return nativeOwns(p) && native()!.length > 0 ? native()!.length : (p?.duration ?? 0);
}
/** The expanded now-playing view over the current page. */
export const nowOpen = computed(() => !!current().views?.["now-playing"]);
export function closeNowPlaying() {
  if (untracked(nowOpen)) nav.backTo((page) => !page.views?.["now-playing"]);
}
export function toggleNowPlaying() {
  if (untracked(nowOpen)) closeNowPlaying();
  else selectView("now-playing", "next", "", "now-up-next");
}
export function closeReader() {
  const { route } = untracked(current);
  nav.backTo((page) => page.route !== route);
}
/** The identity used by the queue and, for songs, Loved songs and playlists. */
export const trackId = (p: Playable) =>
  p.queueReference ?? p.serverChapter?.id ?? p.serverAudio?.id ?? p.id;
// The account's queue holds songs and audiobook chapters. A podcast feed
// episode, a video or radio plays on this device only.
const queueable = (p: Playable) =>
  !p.podcast && (p.serverAudio?.kind === "track" || !!p.serverChapter);

// On a server, playlists, Loved songs and a music queue belong to the
// account. Each edit is an operation, and the server's answer, or a newer
// state from the change feed (api/userState.ts), replaces what shows here.
// The sample library keeps them on this device.

/** Why an edit did not apply, in words. `again` can recover an unconfirmed
 * collection creation with the same operation ID. */
export interface EditFailure {
  text: string;
  again?: () => Promise<EditFailure | null>;
}
// One edit, resolved to null once the server applied it, or to its failure.
async function attempt<S extends OwnedSection>(
  send: () => Promise<OpReply<S>>,
  words: (e: unknown) => string,
  done?: (reply: OpReply<S>) => void,
): Promise<EditFailure | null> {
  try {
    const reply = await send();
    done?.(reply);
    return null;
  } catch (e) {
    const resend = e instanceof ProfileUncertain
      ? (e.again as (() => Promise<OpReply<S>>) | undefined)
      : undefined;
    return { text: words(e), again: resend ? () => attempt(resend, words, done) : undefined };
  }
}
const unconfirmed = (
  e: unknown,
) => (e instanceof ProfileUncertain || e instanceof ProfileExpired ? e.message : "");
/** Something the music profile reports outside a dialog: a queue edit the
 * server refused, or what Shuffle off did. The playbar shows it as a toast. */
export const notice = signal<
  { id: number; text: string; tone?: "good" | "fair" | "poor"; again?: () => void } | null
>(null);
let notices = 0;
function announce(text: string, tone?: "good" | "fair" | "poor", again?: () => void) {
  notice.set({ id: ++notices, text, tone, again });
}

function lovedMusic<S extends LovedSection>(section: S, label: string, initial: string[] = []) {
  const ids = signal(initial);
  const members = computed(() => new Set(ids()));
  const store = ownedSection(
    section,
    (state) => ids.set(state.order),
    () => {
      const shown = untracked(ids);
      return () => ids.set(shown);
    },
  );
  const has = (id: string) => members().has(id);
  async function toggle(id: string): Promise<EditFailure | null> {
    const on = untracked(members).has(id);
    const flip = () => ids.update((list) => (on ? list.filter((i) => i !== id) : [id, ...list]));
    if (untracked(fixtures)) {
      flip();
      return null;
    }
    return attempt(
      () => store.run(on ? { op: "remove", item: id } : { op: "add", items: [id] }, flip),
      (e) => `Could not update ${label}. ` + (unconfirmed(e) || describe(e)),
    );
  }
  return { ids, has, store, toggle };
}

export const { ids: loved, has: isLoved, store: lovedSection, toggle: toggleLoved } = lovedMusic(
  "loved",
  "Loved songs",
  ["ado/ado-zanmu/ado-zanmu-02", "9lana/9lana-doll/9lana-doll-01"],
);
export const {
  ids: lovedAlbums,
  has: isLovedAlbum,
  store: lovedAlbumsSection,
  toggle: toggleLovedAlbum,
} = lovedMusic("loved_albums", "Loved albums");
export const {
  ids: lovedArtists,
  has: isLovedArtist,
  store: lovedArtistsSection,
  toggle: toggleLovedArtist,
} = lovedMusic("loved_artists", "Loved artists");
let ordered: Playable[] = [];
// Shuffle reorders what comes after the playing item; turning it off
// restores the original order around the same item. The server shuffles a
// shared queue and restores its order.
export function toggleShuffle() {
  const now = playing();
  if (!now) return shuffled.update((v) => !v);
  if (mirrors()) return void (untracked(shuffled) ? unshuffleShared(now) : shuffleShared(now));
  batch(() => {
    if (!shuffled()) {
      const head = queue().slice(0, queueIndex() + 1);
      const rest = queue().slice(head.length);
      ordered = rest.slice();
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      queue.set([...head, ...rest]);
    } else if (ordered.length) {
      const head = queue().slice(0, queueIndex() + 1);
      const rest = queue().slice(head.length);
      const restored = ordered.flatMap((item) => {
        const index = rest.indexOf(item);
        return index < 0 ? [] : rest.splice(index, 1);
      });
      queue.set([...head, ...restored, ...rest]);
      ordered = [];
    }
    shuffled.update((v) => !v);
  });
}
async function shuffleShared(now: Playable) {
  const failed = await sendQueue(
    { op: "shuffle_upcoming", expected_current: trackId(now) },
    undefined,
    undefined,
    false,
  );
  if (failed) return announce("Could not shuffle the queue. " + failed.text, "poor");
  shuffled.set(true);
}
// Turning shuffle off on a shared queue: the server restores the order it
// shuffled, with songs added since after them. Another device's new current
// song does not change that intent.
async function unshuffleShared(now: Playable) {
  const unshuffle = (current: string | null) => ({
    op: "unshuffle_upcoming",
    expected_current: current,
  } satisfies ProfileOperation);
  const failed = await sendQueue(
    unshuffle(trackId(now)),
    undefined,
    (state) => {
      const q = state.entries.active;
      return unshuffle(q?.items[q.index] ?? null);
    },
    false,
  );
  if (failed) return announce("Could not turn shuffle off. " + failed.text, "poor");
  shuffled.set(false);
}
// Music reactions beside the heart: thumbs up or down per track.
export const reactions = signal<Record<string, 1 | -1>>({});
export function react(id: string, value: 1 | -1) {
  reactions.update((all) => {
    const next = { ...all };
    if (next[id] === value) delete next[id];
    else next[id] = value;
    return next;
  });
}
export interface Playlist {
  id: string;
  name: string;
  /** Song IDs in the playlist's order. */
  tracks: string[];
  /** Songs the account can see. */
  count: number;
  /** A smart playlist: the server picks its songs by these on each read, so `tracks` is empty. */
  rules?: SmartRules;
  /** Its place among the pinned playlists, from 0. */
  pinned?: number;
  /** The listener's own picture for it. */
  cover?: string;
  description?: string;
  tags?: string[];
}
/** The playlists that songs can be added to. */
export const songPlaylists = () => playlists().filter((p) => !p.rules);
const byArtists = (ids: string[], count: number) =>
  songs()
    .filter((s) => ids.includes(s.artist!.id))
    .slice(0, count)
    .map((s) => s.id);
const sample = (id: string, name: string, tracks: string[]): Playlist => ({
  id,
  name,
  tracks,
  count: tracks.length,
});
export const playlists = signal<Playlist[]>([
  sample("late-drive", "Late drive", byArtists(["pink-floyd", "the-beatles"], 11)),
  sample("on-repeat", "On repeat", byArtists(["ado", "9lana"], 12)),
]);
export const playlistSection = ownedSection(
  "playlists",
  (state) =>
    playlists.set(
      Object.entries(state.entries).map(([id, p]) => ({
        id,
        name: p.name,
        tracks: p.tracks,
        count: p.count ?? p.tracks.length,
        rules: p.rules,
        pinned: p.pinned,
        cover: p.cover?.replace("?v=", "?w=480&v="),
        description: p.description,
        tags: p.tags,
      })).sort((a, b) => (a.pinned ?? Infinity) - (b.pinned ?? Infinity) || 0),
    ),
  () => {
    const shown = untracked(playlists);
    return () => playlists.set(shown);
  },
);
const reshape = (id: string, change: (p: Playlist) => Playlist) =>
  playlists.update((all) => all.map((p) => (p.id === id ? change(p) : p)));
// The server's refusals, in words.
function playlistError(e: unknown, name?: string) {
  const f = failure(e);
  if (unconfirmed(e)) return unconfirmed(e);
  if (f.code === "name_taken") {
    return "You already have a playlist named " + (name ?? "").trim() + ".";
  }
  if (f.code === "invalid_name") {
    return "The server refused this name. Use 1 to 120 characters with no control characters, other than Loved songs.";
  }
  if (f.code === "not_found") return "This playlist or song is no longer available.";
  if (f.status === 400) return "The server refused the change. A playlist holds up to 500 songs.";
  if (e instanceof ProfileConflict) {
    return "This playlist changed on another device. Check it and try again.";
  }
  return describe(e);
}
/** Adds songs by `trackId`. Resolves to null, or to why it failed. */
export async function addToPlaylist(id: string, tracks: string[]): Promise<EditFailure | null> {
  const add = (p: Playlist) => {
    const fresh = tracks.filter((t, i) => !p.tracks.includes(t) && tracks.indexOf(t) === i);
    return fresh.length
      ? { ...p, tracks: [...p.tracks, ...fresh], count: p.count + fresh.length }
      : p;
  };
  if (untracked(fixtures)) return reshape(id, add), null;
  return attempt(
    () => playlistSection.run({ op: "add", id, items: tracks }, () => reshape(id, add)),
    (e) => playlistError(e),
  );
}
// Sample playlists only: names are unique whatever their case or outer
// spaces, and Loved songs keeps its own. A server checks names itself.
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const nameTaken = (name: string, except?: string) =>
  sameName(name, "Loved songs") ||
  playlists().some((p) => p.id !== except && sameName(p.name, name));
/** Why a sample playlist cannot have `name`, or "". On a server the answer to the edit says why. */
export function playlistNameProblem(name: string, except?: string) {
  if (!fixtures()) return "";
  const text = name.trim();
  if (!text) return "Enter a name.";
  if ([...text].length > 120) return "Use 120 characters or fewer.";
  if (nameTaken(text, except)) return "You already have a playlist named " + text + ".";
  return "";
}
/** The first free name for a new sample playlist: "New playlist 3". A server names an unnamed playlist itself. */
export function newPlaylistName() {
  if (!fixtures()) return "";
  let n = playlists().length + 1;
  while (nameTaken("New playlist " + n)) n++;
  return "New playlist " + n;
}
let made = 0;
/** A new playlist, once the server made it, or why it did not. */
export interface MadePlaylist {
  id?: string;
  name?: string;
  failure: EditFailure | null;
}
/** Creates a playlist with songs by `trackId`. Without a name the server picks "New playlist N".
 * A Try again (`failure.again`) fills in the same result. */
export async function createPlaylist(
  name: string | undefined,
  tracks: string[],
  rules?: SmartRules,
): Promise<MadePlaylist> {
  if (untracked(fixtures)) {
    const id = "playlist-" + Date.now().toString(36) + "-" + (++made).toString(36);
    const base = (name ?? "").trim() || untracked(newPlaylistName);
    let unique = base;
    for (let n = 2; untracked(() => nameTaken(unique)); n++) unique = base + " " + n;
    playlists.update((all) => [...all, sample(id, unique, tracks)]);
    return { id, name: unique, failure: null };
  }
  const result: MadePlaylist = { failure: null };
  result.failure = await attempt(
    () =>
      playlistSection.run(
        {
          op: "create",
          items: tracks,
          ...(name?.trim() ? { name } : {}),
          ...(rules ? { rules } : {}),
        },
      ),
    (e) => playlistError(e, name),
    (reply) => {
      result.id = reply.id!;
      result.name = (reply.entry as { name: string } | null)?.name ??
        untracked(playlists).find((p) => p.id === reply.id)?.name ?? name?.trim();
    },
  );
  return result;
}
/** A playlist page's area in Music: "playlist/<id>", so a rename keeps the route. */
export const playlistArea = (id: string) => "playlist/" + id;
export function openPlaylist(id: string) {
  openSection("Music", playlistArea(id));
}
/** Resolves to null, or to why the rename failed. */
export async function renamePlaylist(id: string, name: string): Promise<EditFailure | null> {
  if (untracked(fixtures)) return reshape(id, (p) => ({ ...p, name: name.trim() })), null;
  return attempt(
    () => playlistSection.run({ op: "rename", id, name }),
    (e) => playlistError(e, name),
  );
}
/** Sets a playlist's description and tags; empty ones clear them. */
export async function describePlaylist(
  id: string,
  description: string,
  tags: string[],
): Promise<EditFailure | null> {
  const failed = await attempt(
    () => playlistSection.run({ op: "describe", id, description, tags }),
    (e) => playlistError(e),
  );
  if (!failed) await playlistSection.load();
  return failed;
}
/** Pins a playlist before another pinned one, or last. Resolves to null, or to why it failed. */
export async function pinPlaylist(id: string, before?: string): Promise<EditFailure | null> {
  const failed = await attempt(
    () => playlistSection.run({ op: "pin", id, before }),
    (e) => playlistError(e),
  );
  if (!failed) await playlistSection.load();
  return failed;
}
export async function unpinPlaylist(id: string): Promise<EditFailure | null> {
  const failed = await attempt(
    () => playlistSection.run({ op: "unpin", id }),
    (e) => playlistError(e),
  );
  if (!failed) await playlistSection.load();
  return failed;
}
/** Changes the rules of a smart playlist. Resolves to null, or to why it failed. */
export async function setPlaylistRules(id: string, rules: SmartRules): Promise<EditFailure | null> {
  return attempt(
    () => playlistSection.run({ op: "set_rules", id, rules }),
    (e) => playlistError(e),
  );
}
type PlaylistContent = Pick<Playlist, "name" | "tracks" | "rules">;
const sameSongs = (a: Playlist, b?: PlaylistContent) =>
  !!b && a.name === b.name && a.tracks.join("\n") === b.tracks.join("\n") &&
  JSON.stringify(a.rules) === JSON.stringify(b.rules);
/** Deletes a playlist as the person saw it. Resolves to it and its place, for Undo, or to why it failed. */
export async function deletePlaylist(
  id: string,
): Promise<{ list: Playlist; index: number } | EditFailure> {
  const all = untracked(playlists);
  const index = all.findIndex((p) => p.id === id);
  if (index < 0) return { text: "This playlist no longer exists." };
  const list = all[index];
  const drop = () => playlists.set(untracked(playlists).filter((p) => p.id !== id));
  if (untracked(fixtures)) return drop(), { list, index };
  const clicked = playlistSection.latest()?.revision ?? "0";
  // The guard names the revision when the edit's turn comes, if this
  // playlist is still what the person saw, so this device's earlier edits pass.
  const guard = (revision: string, now?: PlaylistContent) => ({
    op: "delete",
    id,
    expected_revision: sameSongs(list, now) ? revision : clicked,
  } satisfies ProfileOperation);
  const failed = await attempt(
    () =>
      playlistSection.run(
        () => {
          const now = playlistSection.latest();
          return guard(now?.revision ?? clicked, now?.entries[id]);
        },
        drop,
        (state) => (sameSongs(list, state.entries[id])
          ? guard(state.revision, state.entries[id])
          : undefined),
      ),
    (e) => playlistError(e),
  );
  return failed ?? { list, index };
}
/** Puts a deleted playlist back: in its place in the sample, as a new playlist on a server. */
export async function restorePlaylist(list: Playlist, index: number): Promise<EditFailure | null> {
  if (untracked(fixtures)) {
    playlists.update((all) =>
      all.some((p) => p.id === list.id) ? all : [...all.slice(0, index), list, ...all.slice(index)]
    );
    return null;
  }
  return (await createPlaylist(list.name, list.tracks, list.rules)).failure;
}
/** The song after `track` in a playlist, or null at the end: where Undo puts it back. */
export function followingTrack(id: string, track: string) {
  const tracks = untracked(playlists).find((p) => p.id === id)?.tracks ?? [];
  const at = tracks.indexOf(track);
  return at >= 0 ? (tracks[at + 1] ?? null) : null;
}
// `track` placed before `before`, or last.
const placed = (p: Playlist, track: string, before: string | null) => {
  const tracks = p.tracks.filter((t) => t !== track);
  const at = before ? tracks.indexOf(before) : -1;
  tracks.splice(at >= 0 ? at : tracks.length, 0, track);
  return { ...p, tracks, count: p.count + (tracks.length - p.tracks.length) };
};
/** Takes a song out of a playlist. Resolves to null, or to why it failed. */
export async function removeFromPlaylist(id: string, track: string): Promise<EditFailure | null> {
  const drop = (p: Playlist) =>
    p.tracks.includes(track)
      ? { ...p, tracks: p.tracks.filter((t) => t !== track), count: Math.max(0, p.count - 1) }
      : p;
  if (untracked(fixtures)) return reshape(id, drop), null;
  return attempt(
    () => playlistSection.run({ op: "remove", id, item: track }, () => reshape(id, drop)),
    (e) => playlistError(e),
  );
}
/** Puts a song back before `before`, or last (Undo). Resolves to null, or to why it failed. */
export async function insertIntoPlaylist(
  id: string,
  track: string,
  before: string | null,
): Promise<EditFailure | null> {
  const put = (p: Playlist) => (p.tracks.includes(track) ? p : placed(p, track, before));
  if (untracked(fixtures)) return reshape(id, put), null;
  return attempt(
    () =>
      playlistSection.run(
        { op: "add", id, items: [track], before },
        () => reshape(id, put),
        // The song that followed it is gone: put it back last.
        () => (before ? { op: "add", id, items: [track], before: null } : undefined),
      ),
    (e) => playlistError(e),
  );
}
/** Moves a song before `before`, or last. A move is never repeated after a conflict. */
export async function moveInPlaylist(
  id: string,
  track: string,
  before: string | null,
): Promise<EditFailure | null> {
  const move = (p: Playlist) => (p.tracks.includes(track) ? placed(p, track, before) : p);
  if (untracked(fixtures)) return reshape(id, move), null;
  return attempt(
    () => playlistSection.run({ op: "move", id, item: track, before }, () => reshape(id, move)),
    (e) =>
      e instanceof ProfileConflict
        ? "This playlist changed on another device, so the song stayed in its place."
        : playlistError(e),
  );
}
const moved = <T>(list: T[], from: number, to: number) => {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

// A music queue on a server is the account's queue (one for all its
// devices). Edits become queue operations; the answer or the change feed
// replaces the local order. A video, an episode or radio plays here only.
/** The account's queue on the server, while it has songs. */
export const serverQueue = signal<QueueEntry | undefined>(undefined);
/** Where the server's current song waits, in milliseconds. */
let queuedAt = 0;
export const queueSection = ownedSection(
  "queue",
  (state) => {
    const entry = state.entries.active && { ...state.entries.active };
    // A new place alone is not a changed queue.
    queuedAt = entry?.position_ms ?? 0;
    delete entry?.position_ms;
    const next = entry?.items.length ? entry : undefined;
    const changed = JSON.stringify(next) !== JSON.stringify(untracked(serverQueue));
    if (changed) serverQueue.set(next);
    if (!entry || !mirrors() || openingQueue) return;
    const items = untracked(queue);
    // An optimistic edit may still differ from the last confirmed state.
    if (
      changed || entry.items.length !== items.length ||
      entry.items.some((id, i) => id !== trackId(items[i]))
    ) void follow(entry);
  },
  () => {
    const items = untracked(queue);
    const index = untracked(queueIndex);
    const sharedItems = shared.items;
    // A failed edit before the queue arrived puts back what showed, while
    // the same song still plays.
    return () => {
      if (untracked(playing) !== items[index] || !shared.items) return;
      shared.items = sharedItems;
      batch(() => {
        queue.set(items);
        queueIndex.set(index);
      });
    };
  },
);
// The playing queue that mirrors the server's, and its current song as last sent.
const shared = { items: undefined as Playable[] | undefined, current: "" };
const mirrors = () => !!shared.items && untracked(queue) === shared.items;
// A sign-out or an account switch lets go of the account's queue.
onLibraryChange(() => {
  audioTurn++;
  openingQueue = 0;
  selectingAudio.set(null);
  shared.items = undefined;
  shared.current = "";
  localPodcastQueue.set(false);
});

function showLocalQueue(items: Playable[]) {
  batch(() => {
    if (items.some((item) => !!item.podcast)) {
      shared.items = undefined;
      localPodcastQueue.set(true);
    }
    queue.set(items);
  });
}

/** Shows an edit of the shared queue until the server answers. */
function shareEdit(items: Playable[], index = untracked(queueIndex)) {
  shared.items = items;
  batch(() => {
    queue.set(items);
    queueIndex.set(index);
  });
}
// One queue operation. Resolves to null once the server applied it. A
// caller that does not handle the failure lets the playbar announce it.
function sendQueue(
  op: ProfileOperation,
  edit?: () => void,
  retry?: (state: SectionState<"queue">) => ProfileOperation | undefined,
  tell = true,
): Promise<EditFailure | null> {
  const words = (e: unknown) => {
    if (failure(e).code === "unsupported_queue_item") return "Play podcast episodes in Listen.";
    return unconfirmed(e) ||
      (e instanceof ProfileConflict ? "The queue changed on another device." : describe(e));
  };
  return attempt(() => queueSection.run(op, edit, retry), words).then((failed) => {
    if (failed && tell) tellQueue(failed);
    return failed;
  });
}
function tellQueue(failed: EditFailure) {
  const again = failed.again;
  announce(
    "Could not change the queue. " + failed.text,
    "poor",
    again ? () => void again().then((next) => next && tellQueue(next)) : undefined,
  );
}
// Adds songs after the current one; another device's new current song
// still takes them.
/** The files of the edition that the listener chose, for the songs that have one. */
const editionFiles = (items: Playable[]) => {
  const files = items.flatMap((item) => item.editionFile ?? []);
  return files.length ? files : undefined;
};
const insertNext = (ids: string[], current: string, files?: string[]) => ({
  op: "insert_next",
  items: ids,
  files,
  expected_current: current,
} satisfies ProfileOperation);
const nextAfter = (ids: string[], files?: string[]) => (state: SectionState<"queue">) => {
  const q = state.entries.active;
  return q?.items[q.index] ? insertNext(ids, q.items[q.index], files) : undefined;
};
let following = 0;
// The server's entries as playable items, position by position: a repeated
// ID keeps each occurrence, and the resolver supplies what `known` lacks.
// An entry the account can no longer play is left out.
async function entries(ids: string[], known: Playable[] = []) {
  const spare = (list: Playable[]) => {
    const byId = new Map<string, Playable[]>();
    for (const p of list) byId.set(trackId(p), [...(byId.get(trackId(p)) ?? []), p]);
    return byId;
  };
  const local = spare(known);
  const slots = ids.map((id) => local.get(id)?.shift());
  const missing = ids.filter((_, i) => !slots[i]);
  const found = spare(missing.length ? await catalog.resolveQueueEntries(missing) : []);
  return ids.map((id, i) => slots[i] ?? found.get(id)?.shift());
}
// The server's queue replaces the local one. What plays here keeps playing
// while the queue still holds it; otherwise the server's current entry plays.
async function follow(entry: QueueEntry) {
  if (untracked(parked)) return void parkServerQueue().catch(() => {});
  const turn = ++following;
  const version = untracked(sessionVersion);
  const local = untracked(queue);
  const placed = await entries(entry.items, local).catch(() => undefined);
  if (
    !placed || turn !== following || version !== untracked(sessionVersion) ||
    untracked(queue) !== local || openingQueue
  ) return;
  const items = placed.filter((p): p is Playable => !!p);
  if (!items.length) {
    shared.items = undefined;
    return;
  }
  const now = untracked(playing);
  const at = now ? items.indexOf(now) : -1;
  if (at >= 0) {
    const same = items.length === local.length && items.every((p, i) => p === local[i]);
    shared.items = same ? local : items;
    shared.current = trackId(now!);
    batch(() => {
      if (!same) queue.set(items);
      queueIndex.set(at);
    });
    return;
  }
  const index = Math.max(0, items.indexOf(placed[entry.index]!));
  const wasPaused = untracked(paused);
  shared.items = items;
  shared.current = trackId(items[index]);
  const begins = alwaysBegins(items[index]);
  batch(() => {
    beginPlayback(items, index, begins, {
      intent: queueIntent(items[index], begins ? "start" : "resume"),
      queueRevision: queueSection.revision(),
    }, null);
    if (wasPaused) paused.set(true);
  });
}
/** The saved queue's song, shown paused before anyone pressed play. The server
 * opens no stream for it until then. */
export const parked = signal<Playable | null>(null);
let parkedAt = 0;

/** Shows the account's saved queue in the player, paused at its place. */
export async function parkServerQueue() {
  const entry = untracked(serverQueue);
  // A queue that is about to play does not wait first.
  if (!entry || openingQueue || untracked(selectingAudio)) return;
  const turn = audioTurn;
  const version = untracked(sessionVersion);
  const placed = await entries(entry.items);
  if (
    turn !== audioTurn || version !== untracked(sessionVersion) ||
    entry !== untracked(serverQueue) || (untracked(playing) && !untracked(parked))
  ) return;
  const items = placed.filter((p): p is Playable => !!p);
  const index = Math.max(0, items.indexOf(placed[entry.index]!));
  if (!items[index]?.serverAudio) return;
  shared.items = items;
  shared.current = trackId(items[index]);
  continuingQueuePage = undefined;
  batch(() => {
    localPodcastQueue.set(false);
    beginPlayback(items, index, false, undefined, null);
    paused.set(true);
    parked.set(items[index]);
    if (alwaysBegins(items[index])) position.set(queuedAt / 1000);
    parkedAt = untracked(position);
  });
}

/** Plays the parked queue, from where someone dragged the position to. */
export function startParked() {
  const item = untracked(parked);
  if (!item) return;
  parked.set(null);
  if (item !== untracked(playing)) return;
  audioTurn++;
  const at = untracked(position);
  beginPlayback(untracked(queue), untracked(queueIndex), false, {
    intent: queueIntent(item, "resume"),
    queueRevision: queueSection.revision(),
    seek: at === parkedAt ? undefined : at,
  }, null);
}

/** Plays the account's queue from the server at its current entry, from `seek` seconds when given. */
export async function resumeServerQueue(seek?: number) {
  const entry = untracked(serverQueue);
  if (!entry) return;
  const turn = ++audioTurn;
  const version = untracked(sessionVersion);
  const placed = await entries(entry.items);
  // A sign-out or another account in the meantime ends the resume.
  if (
    turn !== audioTurn || version !== untracked(sessionVersion) || entry !== untracked(serverQueue)
  ) return;
  const items = placed.filter((p): p is Playable => !!p);
  if (!items.length) return announce("The saved queue is no longer available.", "poor");
  const index = Math.max(0, items.indexOf(placed[entry.index]!));
  shared.items = items;
  shared.current = trackId(items[index]);
  continuingQueuePage = undefined;
  batch(() => {
    localPodcastQueue.set(false);
    beginPlayback(items, index, false, {
      intent: queueIntent(items[index], "resume"),
      queueRevision: queueSection.revision(),
      seek,
    }, null);
  });
}

function queueIntent(item: Playable, intent: AudioIntent["intent"]): AudioIntent {
  return { item: item.serverAudio!.id, member: trackId(item), context: "queue", intent };
}

export function currentAudioOrder(audio: ActiveAudio) {
  return !localPodcastQueue() && audio.repeat === repeat() &&
    (audio.queueRevision == null || audio.queueRevision === queueSection.revision());
}

let pendingAudioOrder: { key: string; done: Promise<ActiveAudio | null> } | undefined;
/** A queue edit or repeat change invalidates the displayed neighbors, even without an audio device. */
export function refreshAudioOrder(): Promise<ActiveAudio | null> {
  const audio = untracked(activeAudio);
  const item = untracked(playing);
  if (!audio || !item?.serverAudio) return Promise.resolve(null);
  if (untracked(localPodcastQueue)) {
    // Local playback uses the visible order. Clear the server queue guard so
    // Music can hide actions that would edit the account queue here.
    if (audio.queueRevision !== undefined) activeAudio.set({ ...audio, queueRevision: undefined });
    return Promise.resolve(null);
  }
  if (untracked(() => currentAudioOrder(audio))) return Promise.resolve(audio);
  const repeatMode = untracked(repeat);
  const revision = audio.queueRevision == null ? undefined : queueSection.revision();
  const context = audio.context;
  const input: AudioIntent =
    context.kind === "queue" || (revision !== undefined && revision !== audio.queueRevision)
      ? queueIntent(item, "start")
      : {
        item: context.kind === "album" ? context.id ?? audio.item.id : audio.item.id,
        member: audio.chapter?.id ?? (context.kind === "album" ? audio.item.id : undefined),
        intent: "start",
      };
  const version = untracked(sessionVersion);
  const key = [version, audio.playback.id, repeatMode, revision].join("/");
  if (pendingAudioOrder?.key === key) return pendingAudioOrder.done;
  const owns = () =>
    version === untracked(sessionVersion) &&
    audio.playback.id === untracked(activeAudio)?.playback.id;
  const done = readAudioOrder({ ...input, repeat: repeatMode }).then((order) => {
    if (!owns()) return null;
    if (
      repeatMode !== untracked(repeat) || untracked(localPodcastQueue) ||
      (revision !== undefined && revision !== queueSection.revision())
    ) return null;
    const updated = {
      ...audio,
      context: order.context,
      index: order.index,
      total: order.total,
      previous_id: order.previous_id,
      next_id: order.next_id,
      repeat: repeatMode,
      queueRevision: revision,
    };
    activeAudio.set(updated);
    return updated;
  }).catch((e) => {
    if (owns()) announce("Could not read the playback order. " + describe(e), "poor");
    return null;
  }).finally(() => {
    if (pendingAudioOrder?.done === done) pendingAudioOrder = undefined;
  });
  pendingAudioOrder = { key, done };
  return done;
}

async function startServerAudio(
  items: Playable[],
  index: number,
  intent: AudioIntent["intent"],
  turn: number,
  { album, seek, selectOnly = false, source = untracked(queueSource) }: {
    album?: string;
    seek?: number;
    selectOnly?: boolean;
    source?: QueueSource | null;
  } = {},
) {
  const item = items[index];
  const version = untracked(sessionVersion);
  const owns = () => turn === audioTurn && version === untracked(sessionVersion);
  const sameQueue = selectOnly || items === untracked(queue) && mirrors();
  const sharedQueue = !untracked(localPodcastQueue) && items.every(queueable);
  // The album route plays the preferred edition. A chosen one plays from the queue.
  const direct = (!!album && !item.editionFile) || (!!item.serverChapter && !sameQueue) ||
    !sharedQueue;
  const request: AudioIntent = direct
    ? {
      item: album ?? item.serverAudio!.id,
      member: item.serverChapter?.id ?? (album ? trackId(item) : undefined),
      intent,
    }
    : queueIntent(item, intent);
  const fromStart = intent === "start";

  if (!sharedQueue) {
    openingQueue = 0;
    selectingAudio.set(null);
    shared.items = undefined;
    beginPlayback(items, index, fromStart, { intent: request, seek }, source);
    return;
  }

  openingQueue = turn;
  selectingAudio.set(request);
  const id = trackId(item);
  const select = sameQueue && !album;
  const current = untracked(serverQueue);
  const first = Math.max(0, Math.min(index - 100, items.length - 500));
  const replace = (revision: string) => {
    const page = first + 500 >= items.length && item.serverAudio?.kind === "track"
      ? catalog.nextSongs(items[items.length - 1])
      : undefined;
    const songPage = page && page.view != null && page.group != null && page.limit != null &&
        page.offset != null
      ? {
        view: page.view,
        group: page.group,
        limit: page.limit,
        offset: page.offset,
        library_id: page.library_id,
        id: page.id,
        list: page.list,
        genre: page.genre,
        sort: page.sort,
        order: page.order,
      }
      : undefined;
    // A shuffle puts the whole list in the queue, not only what plays soon.
    fillingQueue.set(!!songPage?.sort?.startsWith("shuffle:"));
    return {
      op: "replace",
      items: items.slice(first, first + 500).map(trackId),
      files: editionFiles(items.slice(first, first + 500)),
      index: index - first,
      purpose: album ? "album_playback" : undefined,
      expected_revision: revision,
      song_page: songPage,
    } satisfies ProfileOperation;
  };
  const accept = async () => {
    const entry = untracked(serverQueue);
    if (!owns()) return;
    if (!entry || entry.items[entry.index] !== id) {
      announce("The queue changed before playback could start.", "poor");
      return;
    }
    const placed = await entries(entry.items, items);
    if (!owns() || entry !== untracked(serverQueue)) return;
    const picked = placed[entry.index];
    if (!picked) return;
    const accepted = placed.filter((value): value is Playable => !!value);
    const visible =
      accepted.length === items.length && accepted.every((value, i) => value === items[i])
        ? items
        : accepted;
    shared.items = visible;
    shared.current = id;
    beginPlayback(visible, visible.indexOf(picked), fromStart, {
      intent: request,
      queueRevision: queueSection.revision(),
      seek,
    }, source);
  };
  const endSelection = () => {
    if (openingQueue === turn) {
      openingQueue = 0;
      selectingAudio.set(null);
    }
  };
  try {
    if (!queueSection.ready()) await queueSection.load();
    if (!owns()) return;
    const revision = queueSection.revision();
    const failed = select
      ? current?.items[current.index] === id ? null : await sendQueue(
        { op: "select", item: id, expected_revision: revision },
        undefined,
        undefined,
        false,
      )
      // A new queue replaces whatever another device made of the old one.
      : await sendQueue(
        replace(revision),
        undefined,
        (state) => owns() ? replace(state.revision) : undefined,
        false,
      );
    if (!owns()) return;
    if (!failed) await accept();
    else if (sameQueue && playStored(0, index)) return;
    else if (direct) {
      shared.items = undefined;
      beginPlayback(items, index, fromStart, { intent: request, seek }, source);
    } else tellQueue(failed);
  } catch (e) {
    if (owns()) announce("Could not load the queue. " + describe(e), "poor");
  } finally {
    endSelection();
  }
}

async function playAudioNeighbor(
  by: number,
  context: ActiveAudio["context"],
  member: string,
  turn: number,
) {
  const items = untracked(queue);
  const index = items.findIndex((item) => trackId(item) === member);
  if (index >= 0) return startServerAudio(items, index, "start", turn);
  const version = untracked(sessionVersion);
  const [picked] = await catalog.resolveQueueEntries([member]).catch(() => []);
  if (!picked || turn !== audioTurn || version !== untracked(sessionVersion)) return;
  const visible = by > 0 ? [...items, picked] : [picked, ...items];
  await startServerAudio(visible, visible.indexOf(picked), "start", turn, {
    album: context.kind === "album" ? context.id ?? undefined : undefined,
    selectOnly: context.kind === "queue",
  });
}

/** Reflect a deck that already started. Selecting it must not open another stream. */
export function promoteAudio(items: Playable[], index: number, intent: AudioIntent) {
  audioTurn++;
  openingQueue = 0;
  selectingAudio.set(null);
  const item = items[index];
  const revision = mirrors() ? queueSection.revision() : undefined;
  if (revision !== undefined && shared.current !== trackId(item)) {
    shared.current = trackId(item);
    selectShared();
  }
  beginPlayback(items, index, true, { intent, queueRevision: revision });
}

// The server does not know yet which song of its queue plays.
let unselected = false;
function selectShared() {
  unselected = false;
  const op = { op: "select", item: shared.current, expected_revision: queueSection.revision() };
  void sendQueue(op as ProfileOperation, undefined, undefined, false).then((failed) => {
    if (!failed) return;
    if (untracked(link) === "offline") unselected = true;
    else tellQueue(failed);
  });
}
/** Tells a server that is back which song plays now. */
export function selectAgain() {
  if (unselected && mirrors()) selectShared();
}

/** Without the server, plays the nearest song on disk in a direction, or the
 * one at `index`. False when the server answers or no song is there. */
function playStored(by: number, index = -1) {
  if (untracked(link) !== "offline" || untracked(parked)) return false;
  const items = untracked(queue);
  const at = index < 0 ? storedNeighbor(by) : isStored(items[index]) ? index : -1;
  if (at < 0) return false;
  audioTurn++;
  openingQueue = 0;
  selectingAudio.set(null);
  const revision = mirrors() ? queueSection.revision() : undefined;
  if (revision !== undefined) {
    shared.current = trackId(items[at]);
    unselected = true;
  }
  beginPlayback(items, at, true, {
    intent: queueIntent(items[at], "start"),
    queueRevision: revision,
  });
  return true;
}
/** The queue asks for all pages of its list now, without waiting for its end. */
export const fillingQueue = signal(false);
let continuingQueuePage: QueueEntry | undefined;
/** Adds the next page of a music queue as it nears its end. */
export function continueQueue(revision: string, current: string) {
  const item = untracked(playing);
  const saved = untracked(serverQueue);
  if (
    !mirrors() || !item || trackId(item) !== current || openingQueue ||
    !saved || continuingQueuePage === saved || revision !== queueSection.revision()
  ) return;
  // After a failure, wait for the queue to change. Other profile writes can
  // advance the account revision while leaving this queue where it was.
  continuingQueuePage = saved;
  void sendQueue({ op: "continue_queue", expected_revision: revision, expected_current: current })
    .then((failed) => {
      if (!failed && continuingQueuePage === saved) continuingQueuePage = undefined;
    });
}
const local = (change: () => void) => {
  change();
  return Promise.resolve(null);
};
/** Takes an item out of the queue; the playing item stays. Resolves to null once applied, or to why it failed. */
export function removeFromQueue(index: number): Promise<EditFailure | null> {
  const item = queue()[index];
  if (index === queueIndex() || !item) return Promise.resolve(null);
  const next = queue().filter((_, i) => i !== index);
  const at = index < queueIndex() ? queueIndex() - 1 : queueIndex();
  if (mirrors()) {
    return sendQueue(
      { op: "remove", item: trackId(item) },
      () => shareEdit(next, at),
      undefined,
      false,
    );
  }
  return local(() =>
    batch(() => {
      queue.set(next);
      queueIndex.set(at);
    })
  );
}
/** Moves an upcoming item from `from` to `to`; both come after the playing item. Resolves like `removeFromQueue`. */
export function moveInQueue(from: number, to: number): Promise<EditFailure | null> {
  const at = queueIndex();
  if (from === to || from <= at || to <= at || !queue()[from] || !queue()[to]) {
    return Promise.resolve(null);
  }
  const next = moved(queue(), from, to);
  const after = next[to + 1];
  if (mirrors()) {
    return sendQueue(
      { op: "move", item: trackId(next[to]), before: after ? trackId(after) : null },
      () => shareEdit(next),
      undefined,
      false,
    );
  }
  return local(() => queue.set(next));
}
/** Removes everything after the playing item. Resolves like `removeFromQueue`. */
export function clearUpcoming(): Promise<EditFailure | null> {
  if (!queue()[queueIndex() + 1]) return Promise.resolve(null);
  const next = queue().slice(0, queueIndex() + 1);
  if (mirrors()) {
    return sendQueue(
      { op: "clear_upcoming", expected_current: trackId(playing()) },
      () => shareEdit(next),
      undefined,
      false,
    );
  }
  return local(() => queue.set(next));
}
/** Puts removed items back (Undo): before `before`, the item that followed
 * them, while it is still upcoming, or else last. Resolves like `removeFromQueue`. */
export async function restoreToQueue(
  items: Playable[],
  before: Playable | null,
): Promise<EditFailure | null> {
  if (!playing() || !items.length) return null;
  const list = queue();
  const back = items.filter((i) => !list.some((q) => trackId(q) === trackId(i)));
  const spot = before ? list.indexOf(before) : -1;
  const at = spot > queueIndex() ? spot : list.length;
  const next = [...list.slice(0, at), ...back, ...list.slice(at)];
  if (!mirrors() || !back.every(queueable)) return local(() => showLocalQueue(next));
  // The inverse of a removal: add the songs again, then move them before
  // the item that followed them, once the server has them.
  const failed = await sendQueue(
    { op: "append", items: back.map(trackId), files: editionFiles(back) },
    () => shareEdit(next),
    undefined,
    false,
  );
  if (failed || at === list.length) return failed;
  for (const p of back) {
    const moved = await sendQueue(
      { op: "move", item: trackId(p), before: trackId(before!) },
      undefined,
      undefined,
      false,
    );
    if (moved) return moved;
  }
  return null;
}
/** Moves a queued item to play after the current one. Resolves like `removeFromQueue`. */
export function playNext(index: number): Promise<EditFailure | null> {
  if (index <= queueIndex()) return Promise.resolve(null);
  const item = queue()[index];
  const next = queue().slice();
  next.splice(index, 1);
  next.splice(queueIndex() + 1, 0, item);
  if (mirrors()) {
    const ids = [trackId(item)];
    const files = editionFiles([item]);
    return sendQueue(
      insertNext(ids, trackId(playing()), files),
      () => shareEdit(next),
      nextAfter(ids, files),
      false,
    );
  }
  return local(() => queue.set(next));
}
// Sleep timer: pause after a number of minutes of playback, or when the
// current track ends.
export const sleep = signal<{ kind: "minutes"; left: number } | { kind: "track" } | null>(null);

/** Adds songs after the queue, or starts them when nothing plays. */
export function enqueue(items: Playable[]) {
  if (forParty(items.map(songId), false)) return;
  if (!playing()) return start(items, 0, true);
  const list = queue();
  const next = [...list, ...items.filter((i) => !list.some((q) => trackId(q) === trackId(i)))];
  if (mirrors() && items.every(queueable)) {
    void sendQueue(
      { op: "append", items: items.map(trackId), files: editionFiles(items) },
      () => shareEdit(next),
    );
  } else showLocalQueue(next);
}
export function cycleRepeat() {
  repeat.update((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"));
}
/** `near` allows a video to land a few seconds early where an exact jump takes long. */
export function seek(seconds: number, near = false) {
  const party = untracked(partyControls);
  if (party) return party.seek(Math.max(0, Math.min(length() || Infinity, seconds)));
  const video = videoTransport();
  if (video) return video.seek(seconds, near);
  if (playing() && !playing().live) position.set(Math.max(0, Math.min(length(), seconds)));
  if (nativeOwns(playing())) native()!.seek(position());
}
export function togglePause() {
  const party = untracked(partyControls);
  if (party) return party.toggle();
  if (!playing().live && position() >= length()) position.set(0);
  paused.update((v) => !v);
}
export function tick() {
  const p = playing();
  if (!p || paused()) return;
  if (p.live) {
    position.update((n) => n + 1);
    return;
  }
  const own = !!p.serverAudio || nativeOwns(p);
  if (!own) seek(position() + (spoken(p) ? rate() : p.album ? audioRate() : 1));
  const timer = sleep();
  if (timer?.kind === "minutes") {
    if (timer.left <= 1) {
      batch(() => {
        sleep.set(null);
        paused.set(true);
      });
      savePosition();
      return;
    }
    sleep.set({ kind: "minutes", left: timer.left - 1 });
  }
  if (own || position() < p.duration) return;
  if (timer?.kind === "track") {
    batch(() => {
      sleep.set(null);
      paused.set(true);
    });
    savePosition();
    return;
  }
  if (repeat() === "one") position.set(0);
  else if (
    !p.video && (queue()[queueIndex() + 1] || repeat() === "all")
  ) advance(1);
  else {
    paused.set(true);
    savePosition();
  }
}
export function back() {
  if (expanded()) stop();
  else nav.back();
}
export function forward() {
  if (!expanded()) nav.forward();
}

// Listening: podcasts, audiobooks, and radio.
const chosenRatesKey = "heya.spokenRates";
/** Speeds chosen on this device, per show (`podcast:<id>`) and audiobook
 * (`book:<id>`), and `last` for the latest choice of any. */
const chosenRates: Record<string, number> = {};
const chosenRatesLoaded = signal(false);
void Storage.getItem(chosenRatesKey).catch(() => null).then((saved) => {
  try {
    for (const [key, value] of Object.entries(JSON.parse(saved ?? "{}"))) {
      if (typeof value === "number" && value > 0) chosenRates[key] ??= value;
    }
  } catch {
    // A damaged entry only forgets the speeds.
  }
  chosenRatesLoaded.set(true);
});
const rateShow = (p?: Playable) =>
  p?.podcast ? "podcast:" + p.podcast.id : p?.audiobook ? "book:" + p.audiobook.id : undefined;
const playingShow = computed(() => rateShow(playing()));
/**
 * The playback speed of spoken audio: podcast episodes and audiobooks. Music has `audioRate`.
 * A show or audiobook plays at the speed last chosen for it; one never chosen for keeps the
 * latest choice. Set it with `chooseRate` to remember it.
 */
export const rate = linkedSignal(() => {
  chosenRatesLoaded();
  const show = playingShow();
  return (show && chosenRates[show]) || chosenRates.last || 1;
});
/** Forgets every chosen speed, for Reset settings: everything plays at 1× again. */
export function forgetChosenRates() {
  for (const key of Object.keys(chosenRates)) delete chosenRates[key];
  rate.set(1);
  void Storage.removeItem(chosenRatesKey).catch(() => {});
}
/** Sets the speed someone chose, and remembers it for the playing show or audiobook. */
export function chooseRate(value: number) {
  rate.set(value);
  chosenRates.last = value;
  const show = untracked(playingShow);
  if (show) chosenRates[show] = value;
  void Storage.setItem(chosenRatesKey, JSON.stringify(chosenRates)).catch(() => {});
}
/** The playback speed of music, 0.5× to 2× with the pitch kept. Separate from spoken audio. */
export const audioRate = signal(1);
const fixtureSpokenRates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
/** The native audio engine and AudioPlayer both cap playback at 2×. */
export const spokenRates = computed(() =>
  fixtures() ? fixtureSpokenRates : fixtureSpokenRates.filter((speed) => speed <= 2)
);
/** The music speeds the playbar offers. */
export const musicRates = [0.5, 0.75, 1, 1.25, 1.5, 2];
export const spoken = (p?: Playable) => !!(p?.podcast || p?.audiobook);
/** The speed of what plays: the film's, the spoken or the music one. A station has none. */
export const playingSpeed = () => {
  const item = playing();
  if (!item) return 1;
  const speed = item.video || item.serverVideo
    ? videoTransport()?.rate() ?? 1
    : spoken(item)
    ? rate()
    : item.live
    ? 1
    : audioRate();
  return Number.isFinite(speed) && speed > 0 ? speed : 1;
};
/** Moves the playing item by a number of seconds, such as -15 or 30. */
export function skipBy(seconds: number) {
  seek(position() + seconds);
}
positions.update((all) => ({ ...listened, ...chaptersListened, ...all }));
/** Episodes and chapters marked as played. A finished item counts as played too. */
export const played = signal<string[]>([...finished, ...chaptersFinished]);
/** Seconds heard of an item: the live position while it plays. */
export function heard(item: Playable) {
  if (playing()?.id === item.id) return position();
  if (item.serverChapter) return item.serverChapter.resume_position / 1000;
  return positions()[item.id] ?? 0;
}
export function isPlayed(item: Playable) {
  if (item.serverChapter) return item.serverChapter.finished;
  return played().includes(item.id) || (item.duration > 0 && heard(item) >= item.duration);
}
/** Marks items played or unplayed. Either way, the next play starts from the beginning. */
export function setPlayed(items: Playable[], value: boolean) {
  const ids = items.map((i) => i.id);
  batch(() => {
    played.update((
      list,
    ) => (value ? [...new Set([...list, ...ids])] : list.filter((id) => !ids.includes(id))));
    positions.update((all) => {
      const next = { ...all };
      for (const id of ids) delete next[id];
      return next;
    });
    const now = playing();
    if (!value && now && ids.includes(now.id) && position() >= now.duration) position.set(0);
  });
}
/** Puts items right after the playing one, or starts them when nothing plays. */
export function addUpNext(items: Playable[]) {
  const now = playing();
  if (!now) return start(items);
  const ids = items.map(trackId).filter((id) => id !== trackId(now));
  const list = queue();
  const index = queueIndex();
  const kept = list.filter((q, i) => i <= index || !ids.includes(trackId(q)));
  const added = items.filter((i) => ids.includes(trackId(i)));
  const next = [...kept.slice(0, index + 1), ...added, ...kept.slice(index + 1)];
  if (mirrors() && items.every(queueable)) {
    const files = editionFiles(added);
    void sendQueue(
      insertNext(ids, trackId(now), files),
      () => shareEdit(next),
      nextAfter(ids, files),
    );
  } else showLocalQueue(next);
}
export const subscriptions = signal<string[]>(subscribed);
export function toggleSubscribed(id: string) {
  subscriptions.update((
    list,
  ) => (list.includes(id) ? list.filter((i) => i !== id) : [...list, id]));
}
/** Favorite radio stations, by station ID. */
export const favorites = signal<string[]>(favored);
export function toggleFavorite(id: string) {
  favorites.update((list) => (list.includes(id) ? list.filter((i) => i !== id) : [id, ...list]));
}
/** Stations by when they were last tuned in, newest first. */
export const tunedIn = signal<string[]>([]);
/** The "Play radio streams" setting: open a station's public stream instead of the simulated transport. */
export const radioStreams = signal(false);
export function tuneIn(station: Station) {
  tunedIn.update((list) => [station.id, ...list.filter((id) => id !== station.id)].slice(0, 12));
  start([stationItem(station)], 0, false, {
    source: { name: station.title, open: () => openStation(station) },
  });
}
/** A saved place in an audiobook chapter or podcast episode. */
export interface AudioBookmark {
  id: string;
  /** The audiobook or show. */
  parent: string;
  item: string;
  title: string;
  at: number;
}
export const audioBookmarks = signal<AudioBookmark[]>([
  {
    id: "audiobook-alice-in-wonderland/01@412",
    parent: "audiobook-alice-in-wonderland",
    item: "audiobook-alice-in-wonderland/01",
    title: "Down the Rabbit-Hole",
    at: 412,
  },
]);
export function addAudioBookmark(item: Playable, at: number) {
  const parent = item.audiobook?.id ?? item.podcast?.id;
  if (!parent) return;
  const id = item.id + "@" + Math.floor(at);
  audioBookmarks.update((list) =>
    list.some((b) => b.id === id)
      ? list
      : [{ id, parent, item: item.id, title: item.title, at: Math.floor(at) }, ...list]
  );
}
export function removeAudioBookmark(id: string) {
  audioBookmarks.update((list) => list.filter((b) => b.id !== id));
}

/** A title in Continue: a movie or episode, a book at its place, or an audiobook at its chapter. */
export type Resume =
  | { kind: "video"; item: Playable }
  | { kind: "book"; book: Book }
  | { kind: "audiobook"; book: Audiobook };
export const continueId = (r: Resume) => (r.kind === "video" ? progressId(r.item) : r.book.id);
const continueKey = (
  r: Resume,
) => (r.kind === "video" ? (r.item.video?.id ?? r.item.id) : r.book.id);
export function resumeOf(item: catalog.HomeItem): Resume | undefined {
  if (item.kind === "episode") return { kind: "video", item: videoItem(item.series, item.episode) };
  if (item.kind === "audiobook") return { kind: "audiobook", book: item.book };
  if (item.kind === "title" && item.title.kind === "movie") {
    return { kind: "video", item: videoItem(item.title) };
  }
  if (item.kind === "title" && item.title.kind === "book") {
    return { kind: "book", book: item.title };
  }
}
/** Where a listener is in an audiobook: the chapter to resume, its place, and the share of the book heard. None before the first chapter or after the last. */
export function listening(book: Audiobook) {
  if (book.server) {
    const record = catalog.latest(book.server);
    const next = nextAudiobookChapter(book, record);
    if (!next || record.finished || record.watch_state !== "in_progress") return undefined;
    return {
      chapters: [next],
      index: 0,
      at: record.next!.position / 1000,
      fraction: record.progress_fraction ?? 0,
    };
  }
  const chapters = chapterQueue(book);
  const at = (c: Playable) => positions()[c.id] ?? 0;
  const over = (c: Playable) => played().includes(c.id) || (c.duration > 0 && at(c) >= c.duration);
  const going = chapters.findIndex((c) => at(c) > 0 && !over(c));
  const done = chapters.filter(over);
  if (going < 0 && (!done.length || done.length === chapters.length)) return undefined;
  const index = going >= 0 ? going : chapters.findIndex((c) => !over(c));
  const total = chapters.reduce((s, c) => s + c.duration, 0);
  const spent = done.reduce((s, c) => s + c.duration, 0) + (going >= 0 ? at(chapters[going]) : 0);
  return {
    chapters,
    index,
    at: going >= 0 ? at(chapters[going]) : 0,
    fraction: total ? spent / total : 0,
  };
}
type ContinueEdit = { hidden: boolean; restored?: Resume; through: number };
const continueEdits = signal(new Map<string, ContinueEdit>());

/** Project local Continue edits onto a shelf until it has been read after the write. */
export function withContinueEdits(
  list: Resume[],
  page?: catalog.BrowsePage,
  seen?: ReadonlySet<string>,
) {
  const read = catalog.browseRead(page);
  const edits = continueEdits();
  const available = new Set(list.map(continueId));
  const restored = Array.from(edits).reverse().flatMap(([id, edit]) =>
    edit.restored && read <= edit.through && !available.has(id) && (!seen || seen.has(id))
      ? [edit.restored]
      : []
  );
  return [
    ...restored,
    ...list.filter((entry) => {
      const edit = edits.get(continueId(entry));
      return !edit?.hidden || read > edit.through;
    }),
  ];
}

/** Continue: movies, episodes, books and audiobooks in progress, the most recent first. */
export const continuing = computed((): Resume[] => {
  if (!fixtures()) {
    const model = catalog.home();
    return withContinueEdits(
      model.homeItemsOn("continuing").flatMap((item) => resumeOf(item) ?? []),
      model.page,
    );
  }
  const all: Resume[] = [
    ...unfinished().map((item): Resume => ({ kind: "video", item })),
    ...sampleReading().map((book): Resume => ({ kind: "book", book })),
    ...catalog
      .audiobooks()
      .filter((book) => !hiddenItems()[book.id] && listening(book))
      .map((book): Resume => ({ kind: "audiobook", book })),
  ];
  // Titles with no recorded activity keep their place after the rest.
  const rank = new Map(lately().map((key, i) => [key, i]));
  return all
    .map((r, i) => ({ r, at: rank.get(continueKey(r)) ?? rank.size + i }))
    .sort((a, b) => a.at - b.at)
    .map(({ r }) => r);
});
/** Books in Continue, in its order. */
export const continueReading = computed(() =>
  (fixtures() ? sampleReading() : continuing().flatMap((r) => (r.kind === "book" ? [r.book] : [])))
    .map((book) => ({ book, place: readingPlace(book) }))
);
/** Takes a title out of Continue, or puts it back. Its progress stays either way. */
export function setContinueHidden(entry: Resume, hidden: boolean) {
  const id = continueId(entry);
  if (untracked(fixtures)) {
    batch(() => {
      hiddenItems.update((all) => ({ ...all, [id]: hidden }));
      if (
        !hidden && entry.kind === "video" && !untracked(recent).some((r) => r.id === entry.item.id)
      ) {
        recent.update((
          list,
        ) => [entry.item, ...list.filter((r) => r.video?.id !== entry.item.video?.id)]);
      }
    });
    return;
  }
  const edit = { hidden, restored: hidden ? undefined : entry, through: Infinity };
  continueEdits.update((all) => {
    const next = new Map(all);
    next.delete(id);
    return next.set(id, edit);
  });
  writePosition(
    id,
    () => request("PUT", "/v1/items/{id}/continue", { path: { id }, body: { hidden } }),
    () =>
      continueEdits.update((all) => {
        const next = new Map(all);
        next.delete(id);
        return next;
      }),
    () => {
      if (untracked(continueEdits).get(id) === edit) {
        continueEdits.update((all) =>
          new Map(all).set(id, { ...edit, through: catalog.browseRead() })
        );
      }
      const item = entry.kind === "video"
        ? entry.item.episode?.server ?? entry.item.video?.server
        : entry.book.server;
      void (item ? catalog.refreshPlayed(item) : catalog.refresh());
    },
  );
}

// Settings › Music, Playback, Appearance and Home. The native audio path
// applies loudness and bass; the others apply in the app's own views.
/** Loudness normalization to -18 LUFS from ReplayGain tags or a measurement. The engine's default is on. */
export const normalize = signal(true);
export type LoudnessMode = "track" | "album" | "auto";
/** Which gain a server song gets while `normalize` is on. Automatic takes the
 * album's while the listener plays an album in order, else the song's. */
export const loudnessMode = signal<LoudnessMode>("auto");
/** The level server songs are adjusted to, in LUFS. */
export const loudnessTarget = signal(-18);
export function setLoudness(mode: LoudnessMode | "off") {
  batch(() => {
    normalize.set(mode !== "off");
    if (mode !== "off") loudnessMode.set(mode);
  });
}
export function setLoudnessTarget(lufs: number) {
  loudnessTarget.set(Math.max(-23, Math.min(-11, lufs)));
}
/** Headphone crossfeed in the desktop app's music player. */
export const crossfeed = signal(false);
export function setCrossfeed(on: boolean) {
  crossfeed.set(on);
}
/** The desktop app's streaming quality on this device, in kbps; 0 is the original file. */
export const musicQuality = signal(0);
/** Songs after the playing one that this device keeps ready to play without the server. */
export const songsAhead = signal(5);
/** The most space for songs on this device, in GB. 0 keeps none. */
export const songSpace = signal(5);
/** Name a new song in a system notification while another app is in front. */
export const songNotices = signal(false);
/** The bass enhancer, from 0 (off) to 1. */
export const bass = signal(0);
/** While someone holds Compare, the music plays without what shapes its tone. */
export const comparing = signal(false);
/** Whether something shapes the tone: what Compare leaves out. */
export const toneShaped = computed(() =>
  outputTone().on || !!outputCorrection()?.enabled || bass() > 0 || crossfeed()
);
/** Subtitle text size in the player. */
export const subtitleSize = signal<"Small" | "Medium" | "Large">("Medium");
/** The style that was chosen, or nothing: only a choice is saved with the account. */
export const subtitleStyle = signal<SubtitleStyle | undefined>(undefined);
/** The style that shows. The outline reads well over almost every picture. */
export const shownSubtitleStyle = (): SubtitleStyle => subtitleStyle() ?? "Outline";
/** The edition a title opens with when it has several, such as "Director's Cut"; "" for the first. */
export const preferredEdition = signal("");
/** The tallest picture Automatic picks on this device; 0 has no limit. */
export const pictureLimit = signal(0);
export const pictureLimits = [1080, 720, 480];
/** What a server converts music to, in kbit/s. */
export const musicBitrates = [320, 256, 192, 128];
/** The interface text size relative to the system's; 0 follows the system. */
export const textScale = signal(0);
/** What the large banner on Home shows. */
export const homeBanner = signal<HomeBanner>("mixed");
/** The rows of Home in order, and whether each shows. */
export const homeRows = signal<{ id: string; shown: boolean }[]>(
  [
    "watching",
    "for-you",
    "movies",
    "top-rated",
    "series",
    "albums",
    "artists",
    "anime",
    "books",
  ].map((id) => ({ id, shown: true })),
);

// Only seed fixtures on entry to fixture mode. No sample IDs, saved lists or
// bookmarks cross the boundary to a server account.
const defaults = {
  audioBookmarks: audioBookmarks(),
  played: played(),
  subscriptions: subscriptions(),
  favorites: favorites(),
  saved: saved(),
  loved: loved(),
  playlists: playlists(),
  places: places(),
  positions: positions(),
};
export function resetPreferencesForLibrary() {
  const offline = fixtures();
  saved.set(offline ? defaults.saved : []);
  loved.set(offline ? defaults.loved : []);
  lovedAlbums.set([]);
  lovedArtists.set([]);
  playlists.set(offline ? defaults.playlists : []);
  serverQueue.set(undefined);
  places.set(offline ? defaults.places : {});
  positions.set(offline ? defaults.positions : {});
  bookmarks.set({});
  audioBookmarks.set(offline ? defaults.audioBookmarks : []);
  played.set(offline ? defaults.played : []);
  favorites.set(offline ? defaults.favorites : []);
  subscriptions.set(offline ? defaults.subscriptions : []);
  tunedIn.set([]);
  unfolded.set({});
  recent.set(offline ? samples : []);
  hiddenItems.set({});
  continueEdits.set(new Map());
  lately.set([]);
  reactions.set({});
}
// Video, reading, and chapter records carry their own progress. A music
// page updates only its own tracks, including any whose positions were reset.
catalog.onCatalogReady((page) => {
  if (!page.tracks.length) return;
  positions.update((all) => {
    const values = { ...all };
    for (const { id, serverAudio, duration } of page.tracks) {
      if (serverAudio?.finished) values[id] = duration;
      else if (serverAudio?.position) values[id] = serverAudio.position / 1000;
      else delete values[id];
    }
    return values;
  });
});
