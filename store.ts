import { audioBookmarks, bookmarks, places } from "./reading";
import { pictureLimit } from "./preferences";
import { playlistArea, playlists } from "./api/playlists";
import { attempt, type EditFailure, unconfirmed } from "./api/edits";
import { batch, computed, linkedSignal, signal, Storage, untracked, type ViewRef } from "nsh";
import {
  beginStart,
  dropStart,
  playbackError,
  playbackRetry,
  type Start,
  startPending,
} from "./starting";
import { later, said, t } from "./i18n";
import {
  describe,
  failure,
  link,
  onLibraryChange,
  request,
  sessionVersion,
  signedIn,
} from "./api/client";
import {
  type MarkSection,
  ownedSection,
  ProfileConflict,
  type ProfileOperation,
  type QueueEntry,
  type SectionState,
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
import {
  type ActiveAudio,
  activeAudio,
  type AudioIntent,
  audioPlayProblem,
  readAudioOrder,
  serverAway,
} from "./api/music";
import { isStored, storedNeighbor } from "./api/songStore";
import { songPlace } from "./api/songPlace";
import { defaultQuery, type SortField, sortLabels, startsDescending } from "./api/libraryQuery";
import * as catalog from "./api/catalog";
import { Video } from "heya-native";
import { history } from "./shell/history";
import {
  caption,
  landscape,
  movieItem,
  nextAudiobookChapter,
  type Playable,
  seriesEpisodes,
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

export const tabs = [
  later("Home"),
  later("Movies"),
  "TV",
  later("Music"),
  later("Books"),
  later("Podcasts"),
  later("Radio"),
] as const;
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
export function entry(route: Route, tab: Tab): Entry {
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
/** How soft the picture behind the pages is, and how much of it shows, from 0 to 100.
 * On dark themes no part of it is darker or lighter than the two limits, from black (0) to white (100). */
export const backdropDefaults = { blur: 55, shown: 50, darkest: 0, lightest: 30 };
export const backdropBlur = signal(backdropDefaults.blur);
export const backdropShown = signal(backdropDefaults.shown);
export const backdropDarkest = signal(backdropDefaults.darkest);
export const backdropLightest = signal(backdropDefaults.lightest);
/** How much smaller the picture is drawn before it is enlarged. A blurred one loses nothing,
 * and at the size of the window its shader would take longer than a frame. */
export const backdropShrink = computed(() => {
  const radius = backdropBlur() * 0.5;
  return radius >= 12 ? 6 : radius >= 5 ? 4 : 1;
});
export const bannerHeights = ["low", "normal", "tall"] as const;
/** Play a local trailer in the banner on Home, without sound at first. */
export const bannerTrailer = signal(true);
/** The height of the banner on Home. */
export const bannerHeight = signal<typeof bannerHeights[number]>("normal");
export const saved = signal<string[]>([]);
/** Detail sections the viewer expanded this session, by kind ("cast", "clips"…). */
export const unfolded = signal<Record<string, boolean>>({});
export function toggleSaved(id: string) {
  saved.update((list) => (list.includes(id) ? list.filter((i) => i !== id) : [id, ...list]));
}
export const horizontal = new Set<object>();

export function openSection(name: Screen, area = "", views?: Entry["views"]) {
  const previous = current();
  const tab = tabs.find((subject) => subject === name) ?? previous.tab;
  if (
    previous.route.page === "section" && previous.route.name === name && previous.area === area &&
    !views && !previous.adminLibrary && !previous.views?.["now-playing"]
  ) {
    return;
  }
  const next = entry({ page: "section", name }, tab);
  next.area = area;
  if (views) next.views = views;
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
  music: later("Artists"),
  albums: later("Albums"),
  songs: later("Songs"),
  audiobooks: later("Audiobooks"),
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
export function openStation(station: Station) {
  nav.push(entry({ page: "station", station }, "Radio"));
}
export function openAudiobook(book: Audiobook) {
  openScoped(
    { page: "audiobook", book },
    "Books",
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

export const positions = signal<Record<string, number>>({});
const inProgress = (item: Playable) =>
  positions()[item.id] > 0 && positions()[item.id] < item.duration;
/** The ID that holds a movie's or episode's progress: the server's. */
const progressId = (item: Playable) => item.episode?.server?.id ?? item.id;
// A movie or episode shows its own record's progress.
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
/** "S1 E2" for an episode: the server's numbers. */
export function episodeLabel(item: Playable) {
  const e = item.episode;
  if (e?.server) return episodeCode(e.server);
  const subject = item.video;
  if (!e || !subject || subject.kind === "movie") return "";
  const season = subject.seasons.find((s) => s.episodes.some((x) => x.id === e.id));
  return season ? "S" + season.number + " E" + e.number : "";
}
/** The player's item for a movie or one episode. A server episode's label uses the server's numbers. */
export function videoItem(subject: ScreenTitle, episode?: Episode, file?: MediaFile): Playable {
  if (subject.kind === "movie" || !subject.server) return movieItem(subject, episode, file);
  if (!episode) {
    return {
      id: subject.id,
      title: subject.title,
      subtitle: caption(subject),
      video: subject,
      image: landscape(subject),
      duration: 0,
    };
  }
  return {
    ...movieItem(subject, episode),
    subtitle: [episodeCode(episode.server), absoluteCode(subject, episode.server), episode.title]
      .filter(Boolean).join("  ·  "),
  };
}
/** "No. 29" for an anime episode past the first season, as fans and release names count. */
function absoluteCode(subject: ScreenTitle, r?: Episode["server"]) {
  const number = r?.absolute_number;
  return subject.kind === "anime" && number && number !== r?.number
    ? t("No. {number}", { number })
    : "";
}
/** A server title's watch state; for a series, whether every available episode is finished. */
export function isWatched(subject: ScreenTitle) {
  if (subject.server) return catalog.latest(subject.server).watch_state === "watched";
  return false;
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
/** Puts back what a watched change replaced. In its place, null says that the change failed. Resolves with the number of episodes kept because they played since. */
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
  return new Promise<WatchedUndo | undefined | null>((resolve) => {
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
        resolve(null);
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
/** Marks a season watched or unwatched: every available episode in it. */
export function markSeasonWatched(series: Series, season: number, on: boolean) {
  const s = series.seasons[season];
  if (!s) return Promise.resolve(undefined);
  if (s.server) return markServerWatched(s.id, on, s.episodes.map((e) => e.id));
  return Promise.resolve(undefined);
}
/** Marks a movie, or every available episode of a series, watched or unwatched. */
export function markWatched(subject: ScreenTitle, on: boolean) {
  if (subject.server) {
    return markServerWatched(
      subject.id,
      on,
      subject.kind === "movie"
        ? []
        : subject.seasons.flatMap((s) => [s.id, ...s.episodes.map((e) => e.id)]),
    );
  }
  return Promise.resolve(undefined);
}
/** Apply a row action to one episode, leaving the rest of the series alone. */
export function markItemWatched(item: Playable, on: boolean) {
  const title = item.video;
  if (!title) return Promise.resolve(undefined);
  if (!item.episode) return markWatched(title, on);
  if (item.episode.server) return markServerWatched(item.episode.server.id, on);
  return Promise.resolve(undefined);
}
/** The episode the server picked for a series or season, loaded or not, as the player's item. */
function nextFrom(subject: Series, n?: NextEpisode | null) {
  if (!n) return videoItem(subject);
  const loaded = subject.seasons.flatMap((s) => s.episodes).find((e) => e.id === n.id);
  const episode: Episode = loaded ?? {
    id: n.id,
    number: n.number ?? 0,
    title: n.title,
    minutes: Math.round((n.duration_ms ?? 0) / 60000),
    server: {
      id: n.id,
      library_id: subject.server!.library_id,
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
  return videoItem(subject, episode);
}
/** What Play starts: a movie, or the server's next episode of a series. */
export function nextItem(subject: ScreenTitle) {
  if (subject.server) {
    return subject.kind === "movie"
      ? movieItem(subject)
      : nextFrom(subject, catalog.latest(subject.server).next);
  }
  return movieItem(subject);
}
/** What Play starts in a season: the server's pick. */
export function seasonNext(subject: Series, s: Season): Playable | undefined {
  if (subject.server) {
    return s.server ? nextFrom(subject, catalog.latest(s.server).next) : undefined;
  }
  const items = s.episodes.map((e) => movieItem(subject, e));
  return items.find((i) => resumeAt(i) > 0) ?? items.find((i) => !itemWatched(i));
}
/** Whether every episode of a season is watched: the server's state. */
export function seasonWatched(subject: Series, s: Season) {
  if (s.server) return catalog.latest(s.server).watch_state === "watched";
  return s.episodes.length > 0 && s.episodes.every((e) => itemWatched(movieItem(subject, e)));
}
/** Whether Play can start: the server found a usable file for the movie or the next episode. */
export function canPlay(subject: ScreenTitle, item: Playable, file?: MediaFile) {
  if (!subject.server) return subject.kind === "movie" || !!item.episode;
  if (subject.kind === "movie") {
    return subject.server.playable !== false && file?.available !== false;
  }
  if (!item.episode) return false;
  // The server's own flag for its pick, else the episode's record.
  const next = catalog.latest(subject.server).next;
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
  /** Nobody pressed anything for an `unasked` start, such as the next episode of a podcast. */
  options?: { album?: string; seek?: number; source?: QueueSource; unasked?: boolean },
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
  const fromSilence = !untracked(playing);
  let waiting: Start | undefined;
  if (
    !options?.unasked &&
    (item.serverAudio || item.live || (item.podcast && item.episode && "audio" in item.episode))
  ) {
    waiting = beginStart(item.title, {
      fromSilence,
      again: () => start(items, index, begin, options),
    });
  } else dropStart();
  batch(() => {
    if (!sameQueue) localPodcastQueue.set(items.some((entry) => !!entry.podcast));
    if (item.serverAudio) {
      void startServerAudio(items, index, fromStart ? "start" : "resume", turn, {
        ...options,
        source,
        waiting,
      });
      return;
    }
    openingQueue = 0;
    selectingAudio.set(null);
    shared.items = undefined;
    beginPlayback(items, index, fromStart, undefined, source);
    waiting?.begun(() => takeBack(fromSilence));
  });
}
/** Ends what began without a sound yet. */
function takeBack(fromSilence: boolean) {
  if (fromSilence) stop();
  else paused.set(true);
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
    : positions()[item.id] ?? 0;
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
    audioTrack.set(Math.max(0, (item.file?.audio ?? []).findIndex((a) => a.default)));
    expanded.set(!!(item.video || item.serverVideo));
  });
}
export { playbackError, playbackRetry };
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
    title: r.kind === "episode" ? r.series_title ?? shown.title : r.title,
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
  const waiting = wanted ? undefined : beginStart(shown.title, {
    onPage: true,
    again: () => void streamPlay(choice, shown, preview),
  });
  const operation = ++opening;
  const version = sessionVersion();
  const page = current().key;
  const currentRequest = () =>
    operation === opening && version === untracked(sessionVersion) &&
    (waiting ? waiting.wanted() && page === untracked(current).key : wanted!());
  const fail = (text: string, retry = false) =>
    waiting ? waiting.fail(text, retry) : playbackError.set(text);
  try {
    const { platform } = await import("nsh");
    const web = platform.os === "web";
    if (!web && !Video.available()) {
      return void fail(
        t("Video plays in the Heya desktop app. This copy was made without its player."),
      );
    }
    const session = await openPlay(
      choice,
      {
        ...(web ? webPlaybackProfile() : nativePlaybackProfile()),
        ...(pictureLimit() ? { max_height: pictureLimit() } : {}),
      },
      preview,
      waiting?.signal,
    );
    if (!currentRequest()) return void session.close();
    waiting?.end();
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
    fail(problem.message, problem.retry || serverAway(e));
  } finally {
    waiting?.end();
  }
}
/** Opens the file that a party plays, paused. `wanted` turns false when the party moved on. */
export const playForParty = (
  item: string,
  file_id: string | undefined,
  shown: Playable,
  wanted: () => boolean,
) => streamPlay({ item, intent: "start", ...(file_id ? { file_id } : {}) }, shown, false, wanted);
const contextOf = (subject: ScreenTitle, season?: Season): PlayContext | undefined =>
  subject.kind === "movie"
    ? undefined
    : season?.server
    ? { kind: "season", id: season.id }
    : { kind: "series", id: subject.id };
/**
 * Plays a movie, or an episode of a series. On a server, the request names the
 * movie or the episode and its context: a season stops at the season's end.
 */
export function playVideo(
  subject: ScreenTitle,
  item = nextItem(subject),
  fromStart = false,
  season?: Season,
) {
  if (subject.server) {
    const episode = subject.kind === "movie" ? undefined : item.episode?.server?.id;
    if (subject.kind !== "movie" && !episode) {
      return playbackError.set(t("This series has no episodes yet."));
    }
    const choice: PlayRequest = subject.kind === "movie"
      ? {
        item: subject.id,
        intent: fromStart ? "start" : "resume",
        // An edition picked on the title's page; otherwise the server picks.
        ...(untracked(current).edition ? { file_id: untracked(current).edition } : {}),
      }
      : {
        item: episode!,
        intent: fromStart ? "start" : "episode",
        context: contextOf(subject, season),
      };
    void streamPlay(choice, item);
    return;
  }
  const items = subject.kind === "movie"
    ? [item]
    : seriesEpisodes(subject).map(({ episode }) => movieItem(subject, episode));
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
export function playRandom(subject: Series, season?: Season) {
  void streamPlay(
    { item: season?.id ?? subject.id, intent: "random", context: contextOf(subject, season) },
    videoItem(subject),
  );
}
/** Plays what a detail page's Play names: the root title, season or episode, resumed or from the start. The server picks the episode. */
export function playRoot(
  subject: ScreenTitle,
  root: string,
  intent: "resume" | "start" | "episode",
  season?: Season,
  versions?: ServerItem["video_versions"],
  /** What to go on with afterwards, such as an order of a collection. */
  context?: PlayContext,
) {
  const selected = untracked(current).edition;
  const version = versions?.find((v) => v.file_id === selected);
  const file = version?.file_id ?? (!versions && subject.kind === "movie" ? selected : undefined);
  void streamPlay(
    {
      item: version?.item_id ?? root,
      intent,
      context: context ??
        (version?.series_id
          ? { kind: "series", id: version.series_id }
          : contextOf(subject, season)),
      ...(file ? { file_id: file } : {}),
    },
    (untracked(partyControls) && subject.kind !== "movie" &&
      (season ? seasonNext(subject, season) : nextItem(subject))) || videoItem(subject),
  );
}
/** Plays a season to its end: the episode in progress or the next unwatched one. A watched season, or `fromStart`, begins at the first. */
export function playSeason(subject: Series, season: Season, fromStart = false) {
  const first = fromStart || seasonWatched(subject, season);
  if (season.server) return playRoot(subject, season.id, first ? "start" : "resume", season);
  const episode = season.episodes[0];
  if (!episode) return;
  playVideo(
    subject,
    (first ? undefined : seasonNext(subject, season)) ?? movieItem(subject, episode),
    first,
    season,
  );
}
export function endRevokedStream() {
  stop();
  if (!untracked(signedIn)) return;
  nav.reset(entry({ page: "section", name: "Home" }, "Home"));
  playbackError.set(t("Playback ended. The server closed the session or access changed."));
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
  dropStart();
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
      // A song that was just queued to play next counts. A server that does not
      // answer holds this up for a moment only.
      if (queueSection.busy()) {
        await Promise.race([
          queueSection.settled(),
          new Promise((done) => setTimeout(done, 3000)),
        ]);
        if (moves.turn !== audioTurn) return;
      }
      const waiting = untracked(parked);
      if (!waiting && untracked(link) === "offline") {
        return announce(
          by > 0
            ? t("The next song is not on this device. The server does not answer.")
            : t("The previous song is not on this device. The server does not answer."),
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
        ? await readAudioOrder({ ...orderIntent(command), repeat: untracked(repeat) })
        : null;
      if (moves.turn !== audioTurn || !audio) return;
      const member = by > 0 ? audio.next_id : audio.previous_id;
      if (member) {
        moves.turn = ++audioTurn;
        await playAudioNeighbor(by, audio.context, member, moves.turn);
      }
    }).catch((e) => {
      if (moves.turn === audioTurn && !playStored(by)) {
        announce(
          t("Could not read the playback order. {describe}", { describe: describe(e) }),
          "poor",
        );
      }
    });
    return;
  }
  const index = queueIndex() + by;
  if (queue()[index]) start(queue(), index, true, { unasked: true });
  else if (repeat() === "all" && queue().length) {
    start(queue(), by > 0 ? 0 : queue().length - 1, true, { unasked: true });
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
// Native music (player/ServerAudio.tsx), where the engine is available: while it
// plays the item, it reports the position, the file's length and the end,
// and the local clock counts only the sleep timer.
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
  return nativeOwns(p) && native()!.length > 0 ? native()!.length : p?.duration ?? 0;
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

/** Something the music profile reports outside a dialog: a queue edit the
 * server refused, or what Shuffle off did. The playbar shows it as a toast. */
export const notice = signal<
  { id: number; text: string; tone?: "good" | "fair" | "poor"; again?: () => void } | null
>(null);
let notices = 0;
function announce(text: string, tone?: "good" | "fair" | "poor", again?: () => void) {
  notice.set({ id: ++notices, text, tone, again });
}

function marks<S extends MarkSection>(section: S, label: string) {
  const ids = signal<string[]>([]);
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
    return attempt(
      () => store.run(on ? { op: "remove", item: id } : { op: "add", items: [id] }, flip),
      (e) =>
        t("Could not update {label}. {unconfirmed}", {
          label: said(label),
          unconfirmed: unconfirmed(e) || describe(e),
        }),
    );
  }
  return { ids, has, store, toggle };
}

export const { ids: loved, has: isLoved, store: lovedSection, toggle: toggleLoved } = marks(
  "loved",
  later("Loved songs"),
);
export const {
  ids: lovedAlbums,
  has: isLovedAlbum,
  store: lovedAlbumsSection,
  toggle: toggleLovedAlbum,
} = marks("loved_albums", later("Loved albums"));
export const {
  ids: lovedArtists,
  has: isLovedArtist,
  store: lovedArtistsSection,
  toggle: toggleLovedArtist,
} = marks("loved_artists", later("Loved artists"));
/** Songs whose plays do not shape what Heya picks. Older servers have no such section. */
export const {
  ids: unlearned,
  has: isUnlearned,
  store: unlearnedSection,
  toggle: toggleUnlearned,
} = marks("unlearned", later("what Heya learns"));
/** Whether the server can leave songs out of what it learns. */
export const canUnlearn = () => unlearnedSection.ready();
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
  if (failed) {
    return announce(t("Could not shuffle the queue. {text}", { text: failed.text }), "poor");
  }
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
  if (failed) {
    return announce(t("Could not turn shuffle off. {text}", { text: failed.text }), "poor");
  }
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
export function openPlaylist(id: string) {
  openSection("Music", playlistArea(id));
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
    if (failure(e).code === "unsupported_queue_item") return t("Open Podcasts to play episodes.");
    return unconfirmed(e) ||
      (e instanceof ProfileConflict ? t("The queue changed on another device.") : describe(e));
  };
  return attempt(() => queueSection.run(op, edit, retry), words).then((failed) => {
    if (failed && tell) tellQueue(failed);
    return failed;
  });
}
function tellQueue(failed: EditFailure) {
  const again = failed.again;
  announce(
    t("Could not change the queue. {text}", { text: failed.text }),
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

/** Shows the account's saved queue in the player, paused at its place. After a reload
 * in the middle of a song, the song goes on. */
export async function parkServerQueue() {
  const entry = untracked(serverQueue);
  // A queue that is about to play does not wait first.
  if (!entry || openingQueue || untracked(selectingAudio)) return;
  const turn = audioTurn;
  const version = untracked(sessionVersion);
  const [placed, last] = await Promise.all([
    entries(entry.items),
    songPlace(entry.items[entry.index], entry.index),
  ]);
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
  const song = alwaysBegins(items[index]) && trackId(items[index]) === entry.items[entry.index];
  const known = queuedAt / 1000;
  // A place far from this device's own is from another device that played on.
  const own = song && last && (!known || Math.abs(known - last.seconds) < 30) &&
      last.seconds < items[index].duration - 3
    ? last
    : undefined;
  batch(() => {
    localPodcastQueue.set(false);
    beginPlayback(items, index, false, undefined, null);
    paused.set(!own?.goesOn);
    parked.set(items[index]);
    if (alwaysBegins(items[index])) position.set(known);
    // The server knows its own place. Any other is sent along when the song starts.
    parkedAt = untracked(position);
    if (own) position.set(own.seconds);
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
  if (!items.length) return announce(t("The saved queue is no longer available."), "poor");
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

/** What to ask for the neighbors of a song that still opens. An edited queue decides, not its album. */
function orderIntent(command: { intent: AudioIntent; queueRevision?: string }): AudioIntent {
  const item = untracked(playing);
  return item?.serverAudio && command.queueRevision != null &&
      command.queueRevision !== queueSection.revision()
    ? queueIntent(item, "start")
    : command.intent;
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
    if (owns()) {
      announce(
        t("Could not read the playback order. {describe}", { describe: describe(e) }),
        "poor",
      );
    }
    return null;
  }).finally(() => {
    if (pendingAudioOrder?.done === done) pendingAudioOrder = undefined;
  });
  pendingAudioOrder = { key, done };
  return done;
}

/** The music player opens a song here before the store shows it. */
export const songOpener: {
  open?: (
    item: Playable,
    intent: AudioIntent,
    seek: number | undefined,
    start: Start,
  ) => Promise<void>;
} = {};

/** The operation that makes `items` the queue of the account. */
function replaceQueue(
  items: Playable[],
  index: number,
  revision: string,
  purpose?: "album_playback",
) {
  const item = items[index];
  const first = Math.max(0, Math.min(index - 100, items.length - 500));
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
    purpose,
    expected_revision: revision,
    song_page: songPage,
  } satisfies ProfileOperation;
}

async function startServerAudio(
  items: Playable[],
  index: number,
  intent: AudioIntent["intent"],
  turn: number,
  { album, seek, selectOnly = false, source = untracked(queueSource), waiting }: {
    album?: string;
    seek?: number;
    selectOnly?: boolean;
    source?: QueueSource | null;
    /** Somebody pressed Play and waits. What plays goes on until this one is open. */
    waiting?: Start;
  } = {},
) {
  const item = items[index];
  const version = untracked(sessionVersion);
  // What plays may go on to its next song meanwhile. A pressed one still comes after it.
  const latest = () => turn === audioTurn && version === untracked(sessionVersion);
  const owns = () => waiting ? version === untracked(sessionVersion) && waiting.wanted() : latest();
  const fail = (text: string) => waiting ? waiting.fail(text) : announce(text, "poor");
  const before = untracked(playing) && mirrors() ? untracked(queue) : undefined;
  const fromSilence = !untracked(playing);
  const begun = () => waiting?.begun(() => takeBack(fromSilence));
  /** Opens the song while what plays goes on. False when nobody waits for it anymore. */
  const opened = async () => {
    if (!waiting) return true;
    try {
      await songOpener.open?.(item, request, seek, waiting);
    } catch (e) {
      if (owns()) fail(audioPlayProblem(e));
      return false;
    }
    return owns();
  };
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
    if (!await opened()) return;
    shared.items = undefined;
    beginPlayback(items, index, fromStart, { intent: request, seek }, source);
    begun();
    return;
  }

  openingQueue = turn;
  selectingAudio.set(request);
  const id = trackId(item);
  const select = sameQueue && !album;
  const current = untracked(serverQueue);
  const replace = (revision: string) =>
    replaceQueue(items, index, revision, album ? "album_playback" : undefined);
  const accept = async () => {
    const entry = untracked(serverQueue);
    if (!owns()) return;
    if (!entry || entry.items[entry.index] !== id) {
      fail(t("The queue changed before playback could start."));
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
    began = true;
    begun();
  };
  /** What still plays keeps its queue when the new one did not begin. */
  const putBack = async () => {
    if (!before || before !== untracked(queue)) return;
    const at = untracked(queueIndex);
    const back = (revision: string) =>
      sameQueue && !album
        ? {
          op: "select",
          item: trackId(before[at]),
          expected_revision: revision,
        } satisfies ProfileOperation
        : replaceQueue(before, at, revision);
    await sendQueue(
      back(queueSection.revision()),
      undefined,
      (state) => latest() ? back(state.revision) : undefined,
      false,
    );
  };
  let began = false;
  let sent = false;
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
    sent = !failed;
    if (!owns()) return;
    if (!failed) {
      if (await opened()) await accept();
    } else if (sameQueue && playStored(0, index)) return;
    else if (direct) {
      shared.items = undefined;
      beginPlayback(items, index, fromStart, { intent: request, seek }, source);
      began = true;
      begun();
    } else if (waiting) waiting.fail(failed.text);
    else tellQueue(failed);
  } catch (e) {
    if (owns()) fail(t("Could not load the queue. {describe}", { describe: describe(e) }));
  } finally {
    if (sent && !began && waiting && latest()) await putBack();
    endSelection();
    if (!began) waiting?.end();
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
  // The queue on the server may already be that of the song that somebody waits for.
  const pending = !!openingQueue && startPending();
  if (!pending) {
    audioTurn++;
    openingQueue = 0;
    selectingAudio.set(null);
  }
  const item = items[index];
  const revision = mirrors() ? queueSection.revision() : undefined;
  if (revision !== undefined && shared.current !== trackId(item)) {
    shared.current = trackId(item);
    if (!pending) selectShared();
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
  // A change from another device rebuilds the queue with new objects.
  // Match the following song by the same identity used by the move operation.
  const spot = before ? list.findIndex((item) => trackId(item) === trackId(before)) : -1;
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
/** The native audio engine and AudioPlayer both cap playback at 2×. */
export const spokenRates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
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
/** Episodes and chapters marked as played. A finished item counts as played too. */
export const played = signal<string[]>([]);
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
export const subscriptions = signal<string[]>([]);
/** Favorite radio stations, by station ID. */
export const favorites = signal<string[]>([]);
export function tuneIn(station: Station) {
  start([stationItem(station)], 0, false, {
    source: { name: station.title, open: () => openStation(station) },
  });
}

/** A title in Continue: a movie or episode, a book at its place, or an audiobook at its chapter. */
export type Resume =
  | { kind: "video"; item: Playable }
  | { kind: "book"; book: Book }
  | { kind: "audiobook"; book: Audiobook };
export const continueId = (r: Resume) => (r.kind === "video" ? progressId(r.item) : r.book.id);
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
  const record = catalog.latest(book.server);
  const next = nextAudiobookChapter(book, record);
  if (!record || !next || record.finished || record.watch_state !== "in_progress") return;
  return {
    chapters: [next],
    index: 0,
    at: record.next!.position / 1000,
    fraction: record.progress_fraction ?? 0,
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
  const model = catalog.home();
  return withContinueEdits(
    model.homeItemsOn("continuing").flatMap((item) => resumeOf(item) ?? []),
    model.page,
  );
});
/** Takes a title out of Continue, or puts it back. Its progress stays either way. */
export function setContinueHidden(entry: Resume, hidden: boolean, failed?: () => void) {
  const id = continueId(entry);
  const edit = { hidden, restored: hidden ? undefined : entry, through: Infinity };
  continueEdits.update((all) => {
    const next = new Map(all);
    next.delete(id);
    return next.set(id, edit);
  });
  writePosition(
    id,
    () => request("PUT", "/v1/items/{id}/continue", { path: { id }, body: { hidden } }),
    () => {
      continueEdits.update((all) => {
        const next = new Map(all);
        next.delete(id);
        return next;
      });
      failed?.();
    },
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
export function resetPreferencesForLibrary() {
  saved.set([]);
  loved.set([]);
  lovedAlbums.set([]);
  lovedArtists.set([]);
  unlearned.set([]);
  playlists.set([]);
  serverQueue.set(undefined);
  places.set({});
  positions.set({});
  bookmarks.set({});
  audioBookmarks.set([]);
  played.set([]);
  favorites.set([]);
  subscriptions.set([]);
  unfolded.set({});
  continueEdits.set(new Map());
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
