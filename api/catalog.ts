/** Both sources build the same screen models. All identities are local Heya
 * IDs, even when two libraries share a metadata match. */
import { batch, computed, effect, lifecycle, signal, untracked } from "nsh";
import { plural } from "../i18n";
import {
  ApiError,
  describe,
  editedLately,
  failure,
  onLibraryChange,
  passes,
  request,
  sessionVersion,
  signedIn,
} from "./client";
import { keepPage, keptPage, keptPages, mayKeep, type Revision, wipePages } from "./pageDisk";
import { codecName } from "./play";
import {
  advanceBrowseClock,
  type BrowseClock,
  emptyBrowseClock,
  homeRowsOf,
  onlyPlaying,
  scopedBrowseRevision,
} from "./browseScope";
import { type BrowseEvent, eventStreamLive, onRevision, type WatchChange } from "./events";
import type { Library } from "./types";
import type { Schema } from "./client";
import { chapterRecord, type MediaSource, type ServerItem, serverItem } from "./itemRecords";
import type {
  Album,
  Artist,
  ArtistDetails,
  Audiobook,
  Book,
  Episode,
  MediaFile,
  Movie,
  ScreenTitle,
  Season,
  Series,
  Title,
} from "../model";
import * as library from "../library";
import type { Domain } from "../model";

/** The class of a picture. Wide films have fewer lines than their name says, so the width counts too. */
const quality = (width = 0, height = 0) =>
  width >= 3200 || height >= 1800
    ? "4K"
    : width >= 1700 || height >= 900
    ? "1080p"
    : width >= 1200 || height >= 650
    ? "720p"
    : height
    ? height + "p"
    : "";

type Shelf = {
  titles: Title[];
  libraries: Record<string, string[]>;
  collections: Record<string, string[]>;
  playlists: Record<string, string[]>;
  suggested: string[];
};
type LibraryMap = Record<Domain, Shelf>;
const none = (): Shelf => ({
  titles: [],
  libraries: {},
  collections: {},
  playlists: {},
  suggested: [],
});
const serverShelves: LibraryMap = { Movies: none(), TV: none(), Books: none() };

function fileInfo(file: MediaSource): MediaFile {
  const streams = file.probe?.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const list = (kind: string) =>
    streams
      .filter((s) => s.codec_type === kind)
      .map((s) => ({
        codec: codecName(s.codec_name),
        language: library.languageKey(s.tags?.language ?? ""),
        title: s.tags?.title,
        // FFmpeg writes "5.1(side)" for where the rear speakers stand.
        channels: s.channel_layout?.replace("(side)", "") ||
          (s.channels ? plural(s.channels, "{n} channel", "{n} channels") : undefined),
      }));
  return {
    id: file.id,
    available: file.available,
    minutes: Math.round(Number(file.probe?.format?.duration || 0) / 60) || undefined,
    gigabytes: file.size_bytes / 1e9,
    container: file.extension.toUpperCase(),
    resolution: quality(video?.width, video?.height),
    video: codecName(video?.codec_name),
    audio: list("audio"),
    subtitles: list("subtitle"),
  };
}
const year = (r: ServerItem) => Number(r.release_date?.slice(0, 4)) || r.year || 0;
function common(r: ServerItem) {
  return {
    id: r.id,
    title: r.title,
    server: r,
    year: year(r),
    genres: r.genres ?? [],
    summary: plainText(r.overview ?? ""),
  };
}
// The item's flags describe its best file.
const hdrLabel = (r: ServerItem) =>
  r.dolby_vision ? "Dolby Vision" : r.hdr10_plus ? "HDR10+" : r.hdr ? "HDR" : undefined;
function videoFiles(r: ServerItem) {
  return r.files?.map((file, index) => {
    const info = fileInfo(file);
    const version = r.video_versions?.find((v) => v.file_id === file.id);
    if (version) return { ...info, hdr: version.hdr ? "HDR" : undefined };
    return index === 0 && !r.video_versions ? { ...info, hdr: hdrLabel(r) } : info;
  });
}
// The server names the pictures of an item by role, as sized addresses of its own.
const posterOf = (r: ServerItem) => {
  const a = r.artwork;
  return a?.poster ?? a?.cover ?? a?.portrait ?? undefined;
};
const backdropOf = (r: ServerItem) => r.artwork?.backdrop ?? r.artwork?.still ?? undefined;
/** A text without what is left of its markup: a last link in HTML, and MusicBrainz' own signs,
 * as in `'''[http://address|Name]'''`. */
export const plainText = (text: string) =>
  text.split("<a href=")[0]
    .replace(/\[(?:https?:\/\/|artist:|label:|release:)[^\s|\]]*\|([^\]|]+)\]/g, "$1")
    .replace(/'{2,5}(?=\S)([^\n]*?\S)'{2,5}/g, "$1")
    .trim();
/** Each source once that wants to be named for a picture, and the one of the text. */
function sourcesOf(r: ServerItem) {
  const all = Object.values(r.artwork_sources ?? {});
  return {
    sources: all.filter((s, i) => all.findIndex((other) => other.name === s.name) === i),
    textSource: r.overview_source ?? undefined,
    textLanguage: r.overview_language ?? undefined,
  };
}
function movieData(r: ServerItem) {
  const collection = r.details?.collection;
  return {
    ...r.details,
    ...common(r),
    collection: typeof collection === "string" ? collection : collection?.label,
    collectionId: typeof collection === "string" ? undefined : collection?.id,
    poster: posterOf(r),
    backdrop: backdropOf(r),
    logo: r.artwork?.logo ?? undefined,
    released: r.release_date ?? undefined,
    tagline: r.tagline ?? undefined,
    rating: r.content_rating ?? undefined,
    ratingCountry: r.content_rating_country ?? undefined,
    ratings: r.ratings ?? (r.rating ? [{ source: "TMDB", value: r.rating, scale: 10 }] : []),
    files: videoFiles(r),
  };
}
/** `pending`: its titles are on their way. `problem`: why they did not come. */
export type HomeSection = Schema["HomeSection"] & { problem?: string };
export type HomeBrowse = Schema["Home"];
export type DashboardDestination = Schema["Destination"];
export type DashboardSection = Schema["DashboardSection"];
export type DashboardBrowse = Schema["Dashboard"];
export type HomeItem =
  | { kind: "title"; id: string; title: Title }
  | { kind: "album"; id: string; artist: Artist; album: Album }
  | { kind: "audiobook"; id: string; book: Audiobook }
  | { kind: "season"; id: string; series: Series; season: Season }
  | { kind: "episode"; id: string; series: Series; season: Season; episode: Episode };
export type DetailSection = Schema["DetailSection"];
export type DetailPrimary = Schema["DetailPrimary"];
export type DetailView = Schema["VideoDetail"];
/** A detail view with its sections' records, for the page of `item_id`. */
export interface TitleDetail {
  view: DetailView;
  titles: (section: DetailSection) => Title[];
  episodes: (section: DetailSection) => { series: Series; season: Season; episode: Episode }[];
}
// The detail view rides on the title, season or episode it describes, so
// the pages read it from the record their route already holds.
const details = new WeakMap<object, TitleDetail>();
/** The server's detail view for a movie, series, season or episode record, when its page loaded one. */
export const detailOf = (record: object | undefined) => (record ? details.get(record) : undefined);

export type SearchQuery = Schema["SearchDestination"];
export type SearchSection = Schema["SearchSection"];
export type SearchView = Schema["Search"];
export type ListCard = Schema["ListCard"];
export type MediaShelf = Schema["MediaShelf"];

export type BrowsePage = Omit<Schema["BrowsePage"], "items"> & { items: ServerItem[] };

function browsePage(page: Schema["BrowsePage"]): BrowsePage {
  return { ...page, items: page.items.map(serverItem) };
}

export function build(libs: Library[], rows: ServerItem[], page?: BrowsePage) {
  const children = new Map<string, ServerItem[]>();
  for (const r of rows) {
    if (!r.parent_id) continue;
    const siblings = children.get(r.parent_id) ?? [];
    siblings.push(r);
    children.set(r.parent_id, siblings);
  }
  const parts = (id: string) => children.get(id) ?? [];
  const films: Movie[] = [],
    tv: Series[] = [],
    music: Artist[] = [],
    reading: Book[] = [],
    spoken: Audiobook[] = [];
  for (const r of rows) {
    if (r.parent_id) continue;
    if (r.kind === "movie") {
      films.push({
        ...movieData(r),
        kind: "movie",
        minutes: r.runtime_minutes ||
          (r.duration_ms ? Math.max(1, Math.round(r.duration_ms / 60000)) : 0),
      });
    }
    if (r.kind === "tv" || r.kind === "anime") {
      const seasons = parts(r.id).map((s) => ({
        id: s.id,
        server: s,
        title: s.title,
        number: s.number ?? 1,
        count: s.children,
        year: year(s) || undefined,
        poster: posterOf(s) ?? posterOf(r),
        episodes: parts(s.id).map(
          (e, i): Episode => ({
            id: e.id,
            server: e,
            title: e.title,
            number: e.number ?? i + 1,
            minutes: e.runtime_minutes || Math.round((e.duration_ms ?? 0) / 60000),
            summary: e.overview ?? undefined,
            still: backdropOf(e) ?? posterOf(e),
            aired: e.release_date ?? undefined,
            files: videoFiles(e),
          }),
        ),
      }));
      tv.push({ ...movieData(r), kind: r.kind, seasons });
    }
    if (r.kind === "artist") {
      const releases = parts(r.id).map(
        (a): Album => ({
          sites: a.details?.sites,
          id: a.id,
          server: a,
          title: a.title,
          year: year(a),
          released: a.release_date ?? undefined,
          type: a.release_type ?? "Album",
          cover: posterOf(a),
          quality: a.quality ?? undefined,
          tracks: parts(a.id).map((subject) => ({
            id: subject.id,
            title: subject.title,
            server: subject,
            seconds: (subject.duration_ms ?? 0) / 1000,
          })),
        }),
      );
      music.push({
        ...(r.details as ArtistDetails),
        ...common(r),
        kind: "artist",
        area: r.details?.area,
        category: r.details?.category,
        begin: r.release_date ?? undefined,
        portrait: posterOf(r) ?? releases.find((a) => a.cover)?.cover,
        backdrop: backdropOf(r) ?? r.artwork?.banner ?? undefined,
        logo: r.artwork?.logo ?? undefined,
        figure: r.artwork?.cutout ?? r.artwork?.clearart ?? undefined,
        ...sourcesOf(r),
        albums: releases,
      });
    }
    if (r.kind === "book") {
      reading.push({
        ...common(r),
        kind: "book",
        author: r.creator ?? "",
        cover: posterOf(r) ?? "",
        pages: r.pages ?? 0,
        excerpt: "",
        serverItem: r.id,
        serverFile: r.reader?.file_id,
        format: r.reader?.format,
      });
    }
    if (r.kind === "audiobook") {
      spoken.push({
        ...common(r),
        author: r.creator ?? "",
        reader: "",
        language: "",
        cover: posterOf(r),
        chapters: [],
      });
    }
  }
  const screens: ScreenTitle[] = [...films, ...tv];
  const all: Title[] = [...screens, ...music, ...reading];
  const albums = music.flatMap((artist) => artist.albums.map((album) => ({ artist, album })));
  const shelfIds = (key: string) => page?.shelves[key] ?? [];
  const byTitle = new Map(all.map((subject) => [subject.id, subject]));
  const byAlbum = new Map(albums.map((subject) => [subject.album.id, subject]));
  const titlesOn = (key: string) => shelfIds(key).flatMap((id) => byTitle.get(id) ?? []);
  const albumsOn = (key: string) => shelfIds(key).flatMap((id) => byAlbum.get(id) ?? []);
  const tracks = albums.flatMap(({ artist, album }) => library.albumQueue(artist, album));
  const byTrack = new Map(tracks.map((subject) => [subject.serverAudio!.id, subject]));
  const tracksOn = (key: string) => shelfIds(key).flatMap((id) => byTrack.get(id) ?? []);
  const byEpisode = new Map(
    tv.flatMap((series) =>
      library
        .seriesEpisodes(series)
        .map(({ season, episode }) => [episode.id, { series, season, episode }] as const)
    ),
  );
  const bySeason = new Map(
    tv.flatMap((series) =>
      series.seasons.map((season) => [season.id, { series, season }] as const)
    ),
  );
  const episodesOn = (key: string) => shelfIds(key).flatMap((id) => byEpisode.get(id) ?? []);
  const byAudiobook = new Map(spoken.map((book) => [book.id, book]));
  const homeItem = (id: string): HomeItem | undefined => {
    const title = byTitle.get(id);
    if (title) return { kind: "title", id, title };
    const album = byAlbum.get(id);
    if (album) return { kind: "album", id, ...album };
    const book = byAudiobook.get(id);
    if (book) return { kind: "audiobook", id, book };
    const episode = byEpisode.get(id);
    if (episode) return { kind: "episode", id, ...episode };
    const season = bySeason.get(id);
    if (season) return { kind: "season", id, ...season };
  };
  const homeItemsOn = (key: string) => shelfIds(key).flatMap((id) => homeItem(id) ?? []);
  const view = page?.detail;
  if (view) {
    const target = byTitle.get(view.item_id) ??
      tv.flatMap((subject) => subject.seasons).find((s) => s.id === view.item_id) ??
      byEpisode.get(view.item_id)?.episode;
    if (target) {
      details.set(target, {
        view,
        titles: (section) => (section.shelf ? titlesOn(section.shelf) : []),
        episodes: (section) => (section.shelf ? episodesOn(section.shelf) : []),
      });
    }
  }
  return {
    page,
    home: page?.home,
    libs,
    films,
    tv,
    music,
    reading,
    spoken,
    all,
    screens,
    albums,
    tracks,
    titlesOn,
    albumsOn,
    tracksOn,
    episodesOn,
    homeItem,
    homeItemsOn,
    total: page?.total,
    letters: page?.letters ?? [],
    options: page?.options,
  };
}
const data = signal(build([], []));
const loaded = signal(false);
let applyProgress: ((page: PageModel, partial: boolean) => void) | undefined;
export function onCatalogReady(apply: (page: PageModel, partial: boolean) => void) {
  applyProgress = apply;
}
/** Takes the saved audio positions from one page of a list. */
export const noteProgress = (page: PageModel) => applyProgress?.(page, true);

// A write's answer holds the item's latest progress. It stands in for the
// cached record until a page requested after the answer arrives. An
// optimistic value stands only while its write is on its way.
const progressFields = [
  "watch_state",
  "progress_fraction",
  "position",
  "unit",
  "locator",
  "finished",
  "resume_position",
  "progress_at",
  "play_count",
  "last_played_at",
  "viewed_at",
  "continue_hidden",
  "total_count",
  "watched_count",
  "started_count",
  "next",
] as const;
interface Written {
  fields: Partial<ServerItem>;
  /** The answer's sequence number, or 0 while the write is on its way. */
  at: number;
}
const written = signal<Record<string, Written>>({});
let answers = 0;
/** The record with the progress of the server's latest answer for it. */
export function latest<T extends ServerItem | undefined>(record: T): T {
  const w = record && written()[record.id];
  return w ? ({ ...record, ...w.fields } as T) : record;
}
/** Shows these values until the write answers. Returns the rollback for a failed write. */
export function hold(items: Record<string, Partial<ServerItem>>) {
  written.update((all) => {
    const next = { ...all };
    for (const [id, fields] of Object.entries(items)) {
      next[id] = { fields: { ...all[id]?.fields, ...fields }, at: 0 };
    }
    return next;
  });
  return () =>
    written.update((all) => {
      const next = { ...all };
      for (const id of Object.keys(items)) if (next[id]?.at === 0) delete next[id];
      return next;
    });
}
/** Takes the server's answer to a write. The `held` items keep their values until a later page. */
export function noteItem(item: ServerItem, held: string[] = []) {
  const at = ++answers;
  const fields: Partial<ServerItem> = {};
  for (const key of progressFields) {
    if (key in item) (fields as Record<string, unknown>)[key] = item[key];
  }
  written.update((all) => {
    const next = { ...all, [item.id]: { fields, at } };
    for (const id of held) if (next[id]?.at === 0) next[id] = { ...next[id], at };
    return next;
  });
}
/** Drops the answers for these items, as after an Undo that the server applied. */
export function forget(ids: string[]) {
  written.update((all) => {
    const next = { ...all };
    for (const id of ids) delete next[id];
    return next;
  });
}
// A page requested after an answer carries the same state or a newer one.
function settle(asked: number, rows: ServerItem[]) {
  const all = untracked(written);
  const stale = rows.filter((r) => all[r.id] && all[r.id].at > 0 && all[r.id].at <= asked);
  if (!stale.length) return;
  written.update((current) => {
    const next = { ...current };
    for (const r of stale) if (next[r.id]?.at === all[r.id].at) delete next[r.id];
    return next;
  });
}
const error = signal<string | undefined>();
// The first read tries again by itself after a failure that passes. Until then
// no page can show, and nothing else asks for it.
const trying = signal(false);
let again: ReturnType<typeof setTimeout> | undefined;
let tries = 0;
function answered() {
  clearTimeout(again);
  tries = 0;
  trying.set(false);
  error.set(undefined);
}
let serial = 0;
let homeRead: Promise<void> | undefined;
// A page captures the latest notices when its read starts. Other views
// observe those notices once the authoritative Home refresh is published.
let browseClock = emptyBrowseClock;
let grantGeneration = 0;
const grantListeners = new Set<() => void>();
/** Hears that the account may open other libraries or titles than before. What earlier pages kept
 * has to go then. */
export function onGrantsChange(listener: () => void) {
  grantListeners.add(listener);
  return () => {
    grantListeners.delete(listener);
  };
}
// Changes that can wait for navigation, such as a match on another title.
let held: BrowseEvent[] = [];
let heldAll = false;
function holdAll() {
  held = [];
  heldAll = true;
}
const visibleClock = signal(emptyBrowseClock);
export const browseRevision = (query?: BrowseQuery, page?: BrowsePage) =>
  scopedBrowseRevision(visibleClock(), query, page);
onLibraryChange(() => {
  serial++;
  homeRead = undefined;
  browseClock = emptyBrowseClock;
  held = [];
  heldAll = false;
  fromDisk = false;
  visibleClock.set(browseClock);
  written.set({});
  data.set(build([], []));
  loaded.set(false);
  answered();
});
export const videos = () => data().screens;
export const movies = () => data().films;
export const shows = () => data().tv;
export const artists = () => data().music;
export const albums = () => data().albums;
export const books = () => data().reading;
export const audiobooks = () => data().spoken;
export const titles = () => data().all;
export const songs = computed(() =>
  albums().flatMap(({ artist, album }) => library.albumQueue(artist, album))
);
/** Each section's libraries, collections and playlists, by name. They come with the dashboard. */
export const libraries = (): LibraryMap => serverShelves;
export const shared = () => data().libs;
export const home = () => data();
export const total = (kind: string) => data().page?.totals[kind] ?? 0;
export const status = () => ({
  loading: !loaded() && !error(),
  error: error(),
  trying: trying(),
  retry: () => {
    answered();
    void refresh();
  },
});
export const ready = () => loaded();
const credits = computed(() => library.castIndex(videos()));
export const creditsOf = (id: string) => credits().get(id) ?? [];
export const person = (id: string) => library.creditPerson(id, creditsOf(id));
export async function refresh(discard = false) {
  if (!untracked(signedIn)) return;
  if (discard) {
    // The open page stays, and reads itself again. Only what is remembered goes.
    grantGeneration++;
    rememberedPages.clear();
    for (const listener of [...grantListeners]) listener();
    void wipePages();
    homeRead = undefined;
    written.set({});
  }
  const version = untracked(sessionVersion);
  if (homeRead) {
    await homeRead;
    if (version !== untracked(sessionVersion)) return;
    // Several requests during the same read share its one follow-up.
    if (homeRead) return homeRead;
  }
  const read = loadHome();
  homeRead = read;
  try {
    await read;
  } finally {
    if (homeRead === read) {
      homeRead = undefined;
      readWantedRows();
    }
  }
}

/** Reads again what a film or episode played or marked here can change. The server's events tell the
 * open page about it. Without them, the page would show the old place until the next poll. */
export function refreshPlayed(item: ServerItem) {
  if (!untracked(eventStreamLive)) {
    browseClock = advanceBrowseClock(browseClock, [{
      type: "watch",
      changes: [{ id: item.id, library_id: item.library_id, kind: item.kind } as WatchChange],
      up_next: [],
    }], untracked(data).page);
  }
  const watching = item.kind === "track" ? "artists" : "watching";
  for (const row of ["for-you", watching]) staleRows.add(row);
  if (!homeShown()) return Promise.resolve(void visibleClock.set(browseClock));
  // Rows that could not be read stay marked, for the next event or visit.
  return refreshRows().catch(() => {});
}

// Rows of Home that a played title changed. Home reads them when it is on the screen.
const staleRows = new Set<string>();
let homeShown = () => true;
let rowsRead: Promise<void> | undefined;
async function refreshRows(): Promise<void> {
  if (homeRead) await homeRead;
  // Requests during a read share its one follow-up.
  if (rowsRead) await rowsRead;
  if (rowsRead) return rowsRead;
  const sections = untracked(data).page?.home?.sections;
  const there = (id: string) =>
    id === "banner" || id === "shell" || sections?.some((section) => section.id === id);
  // The first title to continue adds a row, and only the whole page says where it belongs.
  // So does the first title of a kind in the library. A play does not add the two other rows.
  const absent = [...staleRows].filter((id) => !there(id));
  if (!sections || homeLater || absent.some((id) => id !== "for-you" && id !== "artists")) {
    return refresh();
  }
  const rows = [...staleRows].filter(there);
  staleRows.clear();
  const seen = browseClock;
  const mine = serial;
  const version = untracked(sessionVersion);
  const read = (async () => {
    const answers = await Promise.all(rows.map((id) => homePart(id)));
    const before = untracked(data).page;
    if (!before || mine !== serial || version !== untracked(sessionVersion)) return;
    let page = before;
    rows.forEach((id, i) => {
      const answer = answers[i].page;
      if (answer) page = withPart(page, id, answer);
      // The rows are as new as the menus that came with them.
      if (id === "shell") {
        menusLater = false;
        if (answer?.revision) page = { ...page, revision: answer.revision };
      }
    });
    const next = grown(before, page);
    keepPage(homeKey, page);
    batch(() => {
      data.set(next);
      visibleClock.set(seen);
      applyProgress?.(next, true);
    });
  })();
  rowsRead = read;
  try {
    await read;
  } catch (e) {
    for (const id of rows) staleRows.add(id);
    throw e;
  } finally {
    if (rowsRead === read) rowsRead = undefined;
  }
}

// Home is out of date and waits until it opens. No other page shows its rows.
let homeLater = false;
// The menus are out of date too: something more than a played title changed.
let menusLater = false;
/** Reads the menus again now, and Home when it opens. */
export async function refreshMenus() {
  homeLater = true;
  await refreshShell().catch(() => {});
}

/** Counts for the menus from the server, while Home itself is not on screen. */
async function refreshShell() {
  // A Home still loading would put its older clock back.
  if (homeRead) await homeRead;
  menusLater = false;
  staleRows.delete("shell");
  const seen = browseClock;
  const version = untracked(sessionVersion);
  const mine = serial;
  const answer = (await homePart("shell")).page;
  const before = untracked(data).page;
  if (!answer || !before || mine !== serial || version !== untracked(sessionVersion)) return;
  batch(() => {
    data.set(grown(before, withPart(before, "shell", answer)));
    visibleClock.set(seen);
  });
}

/** Each part of Home is a request of its own, so a slow row holds up nothing else. */
const homePart = (part: string) => browse({ view: "home", part });

/** Home with one part added. A row without titles leaves the page. */
function withPart(page: BrowsePage, part: string, answer: BrowsePage): BrowsePage {
  const items = new Map(page.items.map((item) => [item.id, item]));
  for (const item of answer.items) {
    // Only the banner names a trailer, and only some rows say what is new in a
    // show. Another part with the same title does not take that away.
    const { trailer, recently_added } = items.get(item.id) ?? {};
    items.set(item.id, {
      ...item,
      trailer: item.trailer ?? trailer,
      recently_added: item.recently_added ?? recently_added,
    });
  }
  const joined: BrowsePage = { ...page, items: [...items.values()] };
  if (part === "banner") {
    joined.home = page.home && { ...page.home, hero: answer.home?.hero ?? [] };
    return joined;
  }
  joined.shelves = { ...page.shelves, ...answer.shelves };
  joined.totals = { ...page.totals, ...answer.totals };
  if (part !== "shell" && page.home) {
    const row = answer.home?.sections.find((section) => section.id === part);
    joined.home = {
      ...page.home,
      sections: page.home.sections.flatMap((section) => section.id !== part ? section : row ?? []),
    };
  }
  return joined;
}

function withProblem(page: BrowsePage, part: string, problem?: string): BrowsePage {
  if (!page.home) return page;
  const sections: HomeSection[] = page.home.sections.map((section) =>
    section.id === part ? { ...section, pending: !problem, problem } : section
  );
  return { ...page, home: { ...page.home, sections } };
}

/** The answer for a part as it stood in `page`, for when a new read fails. */
function partOf(page: BrowsePage | undefined, part: string): BrowsePage | undefined {
  if (part === "banner") return page?.home?.hero.length ? page : undefined;
  if (part === "shell") return;
  const row = page?.home?.sections.find((section) => section.id === part);
  if (!page || !row?.shelf || (row as HomeSection).pending || (row as HomeSection).problem) return;
  const { shelf } = row;
  return { ...page, shelves: { [shelf]: page.shelves[shelf] ?? [] }, totals: {} };
}

/** The rows of Home show already, and its banner is still on the way. */
export const bannerComes = signal(false);
const partsAtOnce = 5;
/** The row "Continue watching". */
const continued = "watching";
/** Every Home has these, so they are asked for together with the outline. */
const earlyParts = () =>
  new Map(["banner", "shell"].map((part) => {
    const answer = homePart(part);
    // Whoever takes the part sees the failure.
    answer.catch(() => {});
    return [part, answer];
  }));
/** Reads the parts of an outline. `shown` gets the page as it grows. */
async function homeParts(
  outline: BrowsePage,
  early: ReturnType<typeof earlyParts>,
  current: () => boolean,
  shown: (page: BrowsePage) => void,
) {
  const before = untracked(data).page;
  let page = outline;
  let banner = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rows = (outline.home?.sections ?? []).slice(0, rowsWanted).map((row) => row.id);
  // The usual banner shows what to continue, so its answer holds that row as well.
  const parts = ["banner", ...rows.filter((id) => id !== continued), "shell"];
  const next = async () => {
    for (let part = parts.shift(); part && current(); part = parts.shift()) {
      let holdsRow = false;
      try {
        const answer = (await (early.get(part) ?? homePart(part))).page;
        if (answer) page = withPart(page, part, answer);
        if (part === "banner" && answer?.home?.sections.some((row) => row.id === continued)) {
          page = withPart(page, continued, answer);
          holdsRow = true;
        }
      } catch (e) {
        const kept = partOf(before, part);
        page = kept ? withPart(page, part, kept) : withProblem(page, part, describe(e));
      }
      if (part === "banner") {
        banner = false;
        // Another banner, or one that failed, leaves the row to a request of its own.
        if (!holdsRow && rows.includes(continued)) parts.unshift(continued);
      }
      // Parts that arrive together show together.
      timer ??= setTimeout(() => {
        timer = undefined;
        if (!current()) return;
        batch(() => {
          shown(page);
          if (!banner) bannerComes.set(false);
        });
      }, 30);
    }
  };
  await Promise.all(Array.from({ length: partsAtOnce }, next));
  clearTimeout(timer);
  return page;
}

/** Rows of Home that were on the screen or near it. The ones below keep their
 * place and are read when the page comes close to them. */
let rowsWanted = 6;
const rowsComing = new Set<string>();
export function wantHomeRows(count: number) {
  if (count <= rowsWanted) return;
  rowsWanted = count;
  readWantedRows();
}
function readWantedRows() {
  // A read of the whole page takes the wanted rows along, or asks here again at its end.
  if (homeRead) return;
  for (const row of (untracked(data).page?.home?.sections ?? []).slice(0, rowsWanted)) {
    const { id, pending } = row as HomeSection;
    if (!pending || rowsComing.has(id)) continue;
    rowsComing.add(id);
    void retryHomeRow(id).then(() => {
      const rows = untracked(data).page?.home?.sections ?? [];
      // An answer without the row leaves it waiting for the next read of the page.
      if (rows.some((row) => row.id === id && (row as HomeSection).pending)) return;
      rowsComing.delete(id);
      // A row without titles leaves the page, and the next one moves up.
      readWantedRows();
    });
  }
}

/** Reads one row of Home, also again after a failure. */
export async function retryHomeRow(id: string) {
  const version = untracked(sessionVersion);
  const show = (change: (page: BrowsePage) => BrowsePage) => {
    const before = untracked(data).page;
    if (before && version === untracked(sessionVersion)) data.set(grown(before, change(before)));
  };
  const row = untracked(data).page?.home?.sections.find((section) => section.id === id);
  if (!(row as HomeSection | undefined)?.pending) show((page) => withProblem(page, id));
  try {
    const answer = (await homePart(id)).page;
    if (answer) show((page) => withPart(page, id, answer));
  } catch (e) {
    show((page) => withProblem(page, id, describe(e)));
  }
}

/** The model of a page that took over from `before`, as old as its first read. */
function grown(before: BrowsePage, page: BrowsePage) {
  const read = pageReads.get(before);
  if (read) pageReads.set(page, read);
  return build(page.libraries, page.items, page);
}

const homeKey = "home";
// Home as the last launch left it is on the screen, and its first answer is still to come.
let fromDisk = false;
// The rights that the titles in `data` were read with.
let dataGrants = 0;
let diskReadFor = -1;
/** Shows the pages that the last launch kept, once the server confirms the account's grants.
 * A server that does not answer cannot, and then the last pages are better than none. */
async function showKept(current: () => boolean) {
  const session = untracked(sessionVersion);
  if (diskReadFor === session || untracked(loaded)) return;
  diskReadFor = session;
  const kept = await keptPage<BrowsePage>(homeKey);
  if (!kept || !current()) return;
  let now: Revision | undefined;
  try {
    now = await request("GET", "/v1/browse/revision", { timeout: 5000 });
  } catch (e) {
    if (!["offline", "timeout"].includes(failure(e).kind)) return;
  }
  const scope = grantGeneration;
  const live = () => session === untracked(sessionVersion) && scope === grantGeneration;
  if (!live()) return;
  const fits = (page: BrowsePage) => !now || mayKeep(now) && page.revision?.grants === now.grants;
  if (!fits(kept)) return void wipePages();
  const model = (page: BrowsePage) => {
    pageReads.set(page, { read: 0, clock: browseClock });
    return build(page.libraries, page.items, page);
  };
  if (current() && !untracked(loaded)) {
    try {
      const shown = model(kept);
      fromDisk = true;
      batch(() => {
        data.set(shown);
        loaded.set(true);
      });
    } catch {
      // An older version of the app wrote it.
      return void wipePages();
    }
  }
  for (const { key, page } of await keptPages<BrowsePage>(homeKey)) {
    if (!live()) return;
    if (!fits(page) || rememberedPages.has(key)) continue;
    // Each is built when its page opens.
    let built: PageModel | undefined;
    rememberedPages.set(key, {
      get model() {
        return built ??= model(page);
      },
      at: 0,
      session,
      scope,
    });
  }
}

async function loadHome() {
  let seen = browseClock;
  const version = untracked(sessionVersion);
  const scope = grantGeneration;
  const mine = ++serial;
  const current = () => mine === serial && version === untracked(sessionVersion);
  clearTimeout(again);
  rowsComing.clear();
  homeLater = menusLater = false;
  staleRows.clear();
  const kept = showKept(current).catch(() => {});
  try {
    const early = earlyParts();
    let next = await homePart("outline");
    if (!current()) return;
    const outline = next.page;
    if (outline?.home?.sections.some((section) => section.pending)) {
      // The first time, rows fill in one by one. Later the page changes at once.
      const first = !untracked(loaded);
      if (first) {
        batch(() => {
          data.set(next);
          visibleClock.set(seen);
          bannerComes.set(true);
          loaded.set(true);
          answered();
        });
      }
      const page = await homeParts(outline, early, current, (page) => {
        if (first) data.set(grown(outline, page));
      });
      if (!current()) return;
      next = grown(outline, page);
    }
    const previous = untracked(data).page?.revision?.content;
    const content = next.page?.revision?.content;
    if (
      !fromDisk && previous && content && previous !== content && seen === browseClock &&
      seen.catalog === untracked(visibleClock).catalog
    ) {
      // A manual read can discover a catalog change before any notice does.
      if (!editedLately()) holdAll();
      else {
        seen = browseClock = advanceBrowseClock(seen);
        const page = next.page!;
        const read = pageReads.get(page);
        if (read) pageReads.set(page, { ...read, clock: seen });
      }
    }
    fromDisk = false;
    dataGrants = scope;
    if (next.page) keepPage(homeKey, next.page);
    batch(() => {
      data.set(next);
      visibleClock.set(seen);
      applyProgress?.(next, false);
      bannerComes.set(false);
      loaded.set(true);
      answered();
    });
    readAhead();
  } catch (e) {
    await kept;
    if (!current()) return;
    homeLater = true;
    // Titles that were read with other rights do not stay without the server's word.
    if (dataGrants !== grantGeneration && untracked(loaded)) {
      batch(() => {
        loaded.set(false);
        data.set(build([], []));
      });
    }
    const wait = (!untracked(loaded) || fromDisk) && passes(e);
    batch(() => {
      bannerComes.set(false);
      error.set(describe(e));
      trying.set(wait && !untracked(loaded));
    });
    if (wait) again = setTimeout(() => void refresh(), Math.min(15_000, 2000 * 2 ** tries++));
  }
}

const ahead: { kinds: string[]; load: () => unknown }[] = [];
/** Names something else that a front page shows, to read ahead where there is a library of
 * one of these kinds. */
export const alsoAhead = (kinds: string[], load: () => unknown) => void ahead.push({ kinds, load });
let readAheadFor = -1;
/** Once Home stands, reads the front pages behind the tabs, one request after the other, so
 * that they open filled the first time too. */
function readAhead() {
  const session = untracked(sessionVersion);
  if (readAheadFor === session) return;
  readAheadFor = session;
  const kinds = new Set<string>(
    untracked(data).page?.libraries.map((library) => library.kind),
  );
  const wanted: BrowseQuery[] = [];
  if (kinds.has("movies")) wanted.push({ view: "dashboard", group: "movies" });
  if (kinds.has("tv") || kinds.has("anime")) wanted.push({ view: "dashboard", group: "tv" });
  if (kinds.has("music")) wanted.push({ view: "music", part: "outline" });
  setTimeout(async () => {
    for (let query = wanted.shift(); query; query = wanted.shift()) {
      if (session !== untracked(sessionVersion)) return;
      if (rememberedPage(query)?.old === false) continue;
      try {
        const { page } = await browse(query);
        // The rows of Music are requests of their own. These are the ones in sight.
        const rows = query.part === "outline" ? (page?.music?.sections ?? []).slice(0, 4) : [];
        for (const row of rows) {
          if (row.pending) wanted.push({ view: "music", part: row.shelf });
        }
      } catch {
        // The page asks again when it opens, and says what is wrong.
        return;
      }
    }
    for (const { kinds: any, load } of ahead) {
      if (session !== untracked(sessionVersion)) return;
      if (any.some((kind) => kinds.has(kind))) await load();
    }
  }, 1500);
}

export type PageModel = ReturnType<typeof build>;
export type BrowseQuery = Schema["Browse"];
let reads = 0;
const pageReads = new WeakMap<BrowsePage, { read: number; clock: BrowseClock }>();
/** Compare a shelf read with the last request started when a write finished. */
export const browseRead = (page?: BrowsePage) => page ? pageReads.get(page)?.read ?? 0 : reads;
/** A page's local revision for the requested scope, including account progress. */
export function browseGeneration(page?: BrowsePage, query?: BrowseQuery) {
  const read = page && pageReads.get(page);
  return read ? scopedBrowseRevision(read.clock, query, page) : undefined;
}
export async function browse(query: BrowseQuery, signal?: AbortSignal): Promise<PageModel> {
  const asked = answers;
  const read = ++reads;
  const clock = browseClock;
  const session = untracked(sessionVersion);
  const scope = grantGeneration;
  const response = await request("GET", "/v1/browse", { query, signal });
  if (session !== untracked(sessionVersion) || scope !== grantGeneration) {
    throw new ApiError("forbidden", 403, "forbidden");
  }
  if (!("items" in response)) throw new Error("Expected a catalogue page");
  const page = browsePage(response);
  pageReads.set(page, { read, clock });
  settle(asked, page.items);
  const model = build(page.libraries, page.items, page);
  // Home keeps its own rows.
  if (!query.offset && query.view !== "home" && !page.totals_pending) {
    rememberPage(query, { model, at: Date.now(), session, scope });
    if (isFrontPage(query)) keepPage(pageKey(query), page);
  }
  return model;
}

type Totals = Pick<BrowsePage, "total" | "letters" | "options">;
/** The same page with other totals. `counted` when they are its own and nothing is left to ask. */
export function withTotals(model: PageModel, totals: Totals, counted: boolean): PageModel {
  if (!model.page) return model;
  const { total, letters, options } = totals;
  const page = {
    ...model.page,
    total,
    letters: letters ?? [],
    options,
    totals_pending: !counted,
  };
  const read = pageReads.get(model.page);
  if (read) pageReads.set(page, read);
  return { ...model, page, total, letters: page.letters, options };
}
/** Counts a library list whose titles came first, and keeps the counted page as its last answer. */
export async function countPage(
  query: BrowseQuery,
  model: PageModel,
  signal?: AbortSignal,
): Promise<PageModel> {
  const session = untracked(sessionVersion);
  const scope = grantGeneration;
  const answer = await request("GET", "/v1/browse", {
    query: { ...query, offset: 0, part: "totals", later: undefined },
    signal,
  });
  if (session !== untracked(sessionVersion) || scope !== grantGeneration) {
    throw new ApiError("forbidden", 403, "forbidden");
  }
  if (!("items" in answer)) throw new Error("Expected a catalogue page");
  const counted = withTotals(model, answer, true);
  rememberPage(query, { model: counted, at: Date.now(), session, scope });
  return counted;
}

/** The last answers for the first page of a list, a dashboard or a title. A page that opens
 * again shows its answer at once and reads it anew behind it. */
interface Remembered {
  model: PageModel;
  at: number;
  session: number;
  scope: number;
}
const pagesRemembered = 24;
const rememberedPages = new Map<string, Remembered>();
const pageKey = (query: BrowseQuery) =>
  JSON.stringify(
    Object.entries(query).filter(([name, value]) =>
      value != null && name !== "offset" && name !== "later"
    )
      .sort(([a], [b]) => a < b ? -1 : 1),
  );
/** A page behind a tab, as it opens. A library, a filter or a later page is not one. */
const isFrontPage = (query: BrowseQuery) =>
  (query.view === "dashboard" || query.view === "music") &&
  Object.entries(query).every(([name, value]) =>
    value == null || ["view", "group", "part"].includes(name) || name === "offset" && !value
  );
function rememberPage(query: BrowseQuery, page: Remembered) {
  const key = pageKey(query);
  rememberedPages.delete(key);
  rememberedPages.set(key, page);
  if (rememberedPages.size > pagesRemembered) {
    rememberedPages.delete(rememberedPages.keys().next().value!);
  }
}
/** This session's last answer for a first page. `old` says that it has to be read again. */
export function rememberedPage(query: BrowseQuery): { model: PageModel; old: boolean } | undefined {
  const page = rememberedPages.get(pageKey(query));
  if (!page || page.session !== untracked(sessionVersion) || page.scope !== grantGeneration) return;
  try {
    return { model: page.model, old: Date.now() - page.at > 10_000 };
  } catch {
    // A kept page that an older version of the app wrote.
    rememberedPages.delete(pageKey(query));
  }
}
// A queue only carries the next page supplied by the server. Keep that
// cursor with the last row so replacing the queue discards its continuation.
const moreSongs = new WeakMap<library.Playable, BrowseQuery>();
export function songPage(model: PageModel, query: BrowseQuery) {
  const songs = model.tracksOn("results");
  const offset = model.page?.next_offset;
  const last = songs.at(-1);
  if (last && offset != null && offset > Number(query.offset ?? 0)) {
    moreSongs.set(last, { ...query, offset });
  }
  return songs;
}
export type MissingSong = Schema["PlaylistMissingRow"];
interface Gaps {
  before: MissingSong[];
  after: MissingSong[];
}
const gaps = new WeakMap<library.Playable, Gaps>();
/** A page of a playlist. The entries that have no song here stay with their neighbor. */
export function playlistPage(model: PageModel, query: BrowseQuery) {
  const songs = songPage(model, query);
  const missing = model.page?.missing ?? [];
  if (!missing.length || !songs.length) return songs;
  const at = new Map<string, Gaps>();
  for (const song of songs) {
    const none: Gaps = { before: [], after: [] };
    at.set(song.serverAudio?.id ?? song.id, none);
    gaps.set(song, none);
  }
  for (const m of missing) {
    const song = m.after_item_id ? at.get(m.after_item_id) : undefined;
    if (song) song.after.push(m);
    else gaps.get(songs[0])!.before.push(m);
  }
  return songs;
}
export const gapsAt = (song: library.Playable) => gaps.get(song);

export async function songQueue(query: BrowseQuery) {
  return songPage(await browse(query), query);
}
export const nextSongs = (last: library.Playable) => moreSongs.get(last);

/** The first hundred songs of a playlist, an artist or the library in random
 * order. The seed lets the server continue the same order in the queue. */
export async function shuffledSongs(query: BrowseQuery) {
  const seed = Math.floor(Math.random() * 2 ** 31);
  const { view: _view, sort: _sort, order: _order, ...scope } = query;
  const asked = { ...scope, group: "songs", limit: 100, offset: 0 } as const;
  const model = await browse(
    query.list
      ? { ...asked, view: "playlist", sort: "shuffle", seed }
      : { ...asked, view: "shuffle", seed },
  );
  return songPage(model, {
    ...asked,
    view: query.list ? "playlist" : "library",
    sort: "shuffle:" + seed,
  });
}

export async function hydrate(ids: string[]) {
  const asked = answers;
  const page = browsePage(
    await request("POST", "/v1/browse/resolve", { body: { ids }, timeout: 0 }),
  );
  settle(asked, page.items);
  return build([], page.items, page);
}

/** Any number of records by their IDs. One request holds a hundred; three run at a time. */
export async function hydrateAll(ids: readonly string[]) {
  const models: PageModel[] = [];
  for (let offset = 0; offset < ids.length; offset += 300) {
    const parts = [offset, offset + 100, offset + 200].filter((at) => at < ids.length);
    models.push(...await Promise.all(parts.map((at) => hydrate(ids.slice(at, at + 100)))));
  }
  return models;
}

/** What the results of an answer play, in the server's order, with an entry per occurrence. */
function entriesOf(model: PageModel): library.Playable[] {
  const entries: library.Playable[] = [];
  const playable = new Map<string, library.Playable>();
  for (const track of model.tracksOn("results")) playable.set(track.serverAudio!.id, track);
  for (const film of model.films) playable.set(film.id, library.movieItem(film));
  for (const { series, episode } of model.episodesOn("results")) {
    playable.set(episode.id, {
      ...library.movieItem(series, episode),
      queueReference: episode.id,
    });
  }
  const books = new Map(model.spoken.map((book) => [book.id, book]));
  for (const book of books.values()) {
    const chapter = library.nextAudiobookChapter(book, latest(book.server));
    if (chapter) {
      playable.set(book.id, { ...chapter, queueReference: book.id, continueChapters: false });
    }
  }
  for (const chapter of model.page?.chapters ?? []) {
    const book = books.get(chapter.parent_id);
    const record = latest(book?.server);
    if (book && record) {
      playable.set(chapter.id, {
        ...library.audiobookChapter(book, record, chapterRecord(chapter)),
        continueChapters: false,
      });
    }
  }
  for (const id of model.page?.shelves.results ?? []) {
    const item = playable.get(id);
    if (item) entries.push({ ...item });
  }
  return entries;
}

/** Resolves the visible entries in the server's order, with a separate player entry per occurrence. */
export async function resolveQueueEntries(ids: string[]): Promise<library.Playable[]> {
  const version = untracked(sessionVersion);
  const entries: library.Playable[] = [];
  // A long queue is read three parts at a time.
  for (let offset = 0; offset < ids.length; offset += 300) {
    const parts = [offset, offset + 100, offset + 200].filter((at) => at < ids.length);
    const models = await Promise.all(parts.map((at) => hydrate(ids.slice(at, at + 100))));
    if (version !== untracked(sessionVersion)) return [];
    for (const model of models) entries.push(...entriesOf(model));
  }
  return entries;
}

export interface MixSongs {
  songs: library.Playable[];
  /** Why a song is in the mix, by its ID. A server before 0.1.31 gives none. */
  reasons: Record<string, Schema["Say"]>;
}
/** The songs of a mix, in the order in which its queue plays them. */
export async function mixSongs(id: string): Promise<MixSongs> {
  const version = untracked(sessionVersion);
  const asked = answers;
  const mix = await request("GET", "/v1/music/mixes/{id}", { path: { id } });
  if (version !== untracked(sessionVersion)) return { songs: [], reasons: {} };
  const page = browsePage({
    items: mix.items,
    shelves: mix.shelves,
    chapters: [],
    genres: [],
    libraries: [],
    missing: [],
    people: [],
    totals: {},
  });
  settle(asked, page.items);
  return { songs: entriesOf(build([], page.items, page)), reasons: mix.reasons ?? {} };
}

/** Live events coalesce into one authoritative browse refresh. Poll while
 * disconnected so progress also catches up on older servers. `place` is the
 * open page and the record it shows. */
export function watchCatalog(
  revoke: () => void,
  place: () => { key: string | number; id?: string; home?: boolean; covered?: boolean },
) {
  // A page under the video player is not on the screen. It counts as opened when the player closes.
  const covered = () => !!untracked(place).covered;
  const key = computed(() => place().key + (place().covered ? " covered" : ""));
  homeShown = () => {
    const page = untracked(place);
    return !!page.home && !page.id && !page.covered;
  };
  type Row = Extract<BrowseEvent, { type: "catalog" }>["changes"][number];
  // Episodes name their season, not the series on screen. Songs can name an album.
  const belongs = (id: string, row: Row) => {
    if ([row.id, row.parent_id, row.previous_parent_id].includes(id)) return true;
    if (row.kind !== "episode" && row.kind !== "track") return false;
    const query = { view: "detail", id } as const;
    const detail = rememberedPage(query) ??
      rememberedPage({ ...query, library_id: row.library_id });
    return !detail ||
      detail.model.page?.items.some((item) =>
        item.parent_id === id && (item.id === row.parent_id || item.id === row.previous_parent_id)
      );
  };
  const played = (events: BrowseEvent[]) => {
    const rows = homeRowsOf(events);
    if (!rows) homeLater = menusLater = true;
    else for (const row of rows) staleRows.add(row);
    if (staleRows.has("shell")) menusLater = true;
  };
  const foreground = computed(() => lifecycle() !== "background");
  effect(() => {
    if (!signedIn() || !loaded() || !foreground()) return;
    // When the server last confirmed the revision.
    let verified = 0;
    const rev = sessionVersion();
    let grants = untracked(data).page?.revision?.grants;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const valid = () => active && untracked(sessionVersion) === rev;
    let checking = false;
    let pending = false;
    let resync = false;
    let checkScope = false;
    let changes: BrowseEvent[] = [];
    const tick = async () => {
      timer = undefined;
      if (!valid() || checking) return;
      const live = untracked(eventStreamLive);
      const full = resync || !live;
      const verify = checkScope || !pending || full;
      const notices = changes;
      changes = [];
      if (covered() && notices.length && !full) {
        holdAll();
        pending = checkScope = false;
        return;
      }
      checking = true;
      pending = resync = checkScope = false;
      try {
        // A Home on its way may already hold what this tick would read.
        if (homeRead) await homeRead;
        const previous = untracked(data).page?.revision;
        const latest = verify ? await request("GET", "/v1/browse/revision") : undefined;
        if (!valid()) return;
        if (latest) verified = Date.now();
        const current = untracked(data).page?.revision ?? previous;
        const discard = !!latest && grants !== undefined && grants !== latest.grants;
        if (!discard && covered()) {
          if (full || notices.length || (latest && latest.content !== current?.content)) holdAll();
          return;
        }
        const unknownContent = latest && current?.content !== latest.content &&
          !notices.some((event) => event.type === "catalog") &&
          browseClock.catalog === untracked(visibleClock).catalog;
        const quiet = unknownContent && !full && !discard && !editedLately();
        if (quiet) holdAll();
        if (full || discard || (unknownContent && !quiet)) {
          browseClock = advanceBrowseClock(browseClock);
          homeLater = menusLater = true;
        } else if (notices.length) {
          browseClock = advanceBrowseClock(browseClock, notices, untracked(data).page);
          played(notices);
        }
        if (discard) revoke();
        // Only Home shows its rows. Elsewhere the menus are enough, and Home reads its rows when
        // it opens. A played title changes no menu.
        if (discard) {
          grants = latest.grants;
          await refresh(true);
        } else if (homeShown()) {
          if (homeLater) await refresh();
          else if (staleRows.size) await refreshRows();
          else if (browseClock !== untracked(visibleClock)) visibleClock.set(browseClock);
        } else if (menusLater) await refreshShell();
        else if (browseClock !== untracked(visibleClock)) visibleClock.set(browseClock);
      } catch {
        /* Network outages retain the current screen and retry on the next tick. */
        resync ||= full || notices.length > 0;
        checkScope ||= verify;
      } finally {
        checking = false;
        if (valid()) {
          if (pending) timer = setTimeout(tick, 150);
          // The stream tells of changes. Without it, or after a failed check, ask again.
          else if (!untracked(eventStreamLive) || resync || checkScope) {
            timer = setTimeout(tick, 30000);
          }
        }
      }
    };
    const schedule = () => {
      if (pending) return;
      pending = true;
      if (checking) return;
      clearTimeout(timer);
      timer = setTimeout(tick, 150);
    };
    // Keep only the scopes that the clock and Home need, even during a long scan.
    const arrivals = new Map<string, Row>();
    const recent = new Map<string, number>();
    let nextRead = 0;
    let delivery: ReturnType<typeof setTimeout> | undefined;
    const deliver = () => {
      delivery = undefined;
      if (!valid() || covered() || !arrivals.size) return;
      changes.push({ type: "catalog", changes: [...arrivals.values()] });
      arrivals.clear();
      nextRead = Date.now() + 15_000;
      checkScope = true;
      schedule();
    };
    const arriving = (rows: Row[]) => {
      const now = Date.now();
      const id = untracked(place).id;
      const later: Row[] = [];
      for (const row of rows) {
        // A new title often gets its poster and other details in a second message.
        if (row.op === "add") {
          recent.set(row.id, now + 300_000);
          if (recent.size > 512) recent.delete(recent.keys().next().value!);
        } else if (row.op === "remove") recent.delete(row.id);
        if (id ? !belongs(id, row) : row.op === "update" && (recent.get(row.id) ?? 0) <= now) {
          later.push(row);
          continue;
        }
        arrivals.set([row.library_id, row.kind, row.op, ...row.sections].join("/"), row);
      }
      if (later.length && !heldAll) {
        if (held.length >= 64) holdAll();
        else held.push({ type: "catalog", changes: later });
      }
      if (arrivals.size && !covered() && delivery === undefined) {
        delivery = setTimeout(deliver, Math.max(0, nextRead - now));
      }
    };
    const unsubscribe = onRevision(({ library, added, browse, scope, gap }) => {
      if ((!library && !added.length && !browse && !scope && !gap) || !valid()) return;
      const urgent = library || gap || (editedLately() &&
        (browse?.type !== "catalog" || browse.changes.every((row) => row.op === "update")));
      if (!scope && !urgent && browse?.type === "catalog") return arriving(browse.changes);
      if (!scope && (covered() || (!urgent && (!browse || onlyPlaying(browse))))) {
        // A playing song tells of itself every few seconds, and says the same each time.
        if (browse?.type === "watch" && onlyPlaying(browse)) {
          const known = new Set(
            held.filter(onlyPlaying).flatMap((event) => event.changes.map((row) => row.library_id)),
          );
          if (browse.changes.every((row) => known.has(row.library_id))) return;
        }
        if (!browse || heldAll || held.length >= 64) holdAll();
        else held.push(browse);
        return;
      }
      resync ||= !!(gap || scope || library) || changes.length >= 64;
      if (resync) {
        arrivals.clear();
        clearTimeout(delivery);
        delivery = undefined;
      }
      if (browse && !resync) changes.push(browse);
      checkScope ||= !!(scope || gap || library || added.length || browse?.type === "catalog");
      schedule();
    });
    timer = setTimeout(tick, 30000);
    effect(() => {
      if (!eventStreamLive() && timer === undefined && !checking) timer = setTimeout(tick, 30000);
    });
    let opened = untracked(key);
    effect(() => {
      const next = key();
      if (next === opened) return;
      opened = next;
      if (covered()) return;
      clearTimeout(delivery);
      delivery = undefined;
      nextRead = 0;
      if (arrivals.size && !heldAll) {
        held.push({ type: "catalog", changes: [...arrivals.values()] });
      }
      arrivals.clear();
      const waiting = heldAll || held.length > 0;
      // The stream does not tell of everything, such as a new name of a library.
      const stale = verified > 0 && Date.now() - verified > 300_000;
      const home = homeShown() && (homeLater || staleRows.size > 0);
      if (!waiting && !stale && !home) return;
      // Move the clock now: what the opened page reads from here on is up to date.
      if (waiting) {
        browseClock = heldAll
          ? advanceBrowseClock(browseClock)
          : advanceBrowseClock(browseClock, held, untracked(data).page);
        if (heldAll) homeLater = menusLater = true;
        else played(held);
      }
      checkScope ||= heldAll || stale;
      held = [];
      heldAll = false;
      pending = true;
      if (checking) return;
      clearTimeout(timer);
      timer = setTimeout(tick, 0);
    });
    return () => {
      unsubscribe();
      if (valid() && (arrivals.size || changes.length || resync)) holdAll();
      active = false;
      clearTimeout(delivery);
      clearTimeout(timer);
    };
  });
}
