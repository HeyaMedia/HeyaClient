/** Both sources build the same screen models. All identities are local Heya
 * IDs, even when two libraries share a metadata match. */
import { batch, computed, effect, signal, untracked } from "nsh";
import { describe, fixtures, onLibraryChange, request, sessionVersion, signedIn } from "./client";
import { onRevision } from "./events";
import type { Library } from "./types";
import type { Letter, LibraryOptions } from "./libraryQuery";
import type { ChapterRecord, MediaSource, ServerItem } from "./library";
import type {
  Album,
  Artist,
  ArtistDetails,
  Audiobook,
  Book,
  Episode,
  MediaFile,
  Movie,
  Person,
  ScreenTitle,
  Season,
  Series,
  Title,
} from "../model";
import * as samples from "../library";
import { shelves, type Domain } from "../fixtures/libraries";

type Shelf = {
  titles: Title[];
  libraries: Record<string, string[]>;
  collections: Record<string, string[]>;
  playlists: Record<string, string[]>;
  suggested: string[];
};
type LibraryMap = Record<Domain, Shelf>;
const none = (): Shelf => ({ titles: [], libraries: {}, collections: {}, playlists: {}, suggested: [] });
const serverShelves: LibraryMap = { Movies: none(), TV: none(), Books: none() };

const codecs: Record<string, string> = {
  h264: "H.264",
  hevc: "HEVC",
  eac3: "Dolby Digital Plus",
  ac3: "Dolby Digital",
  truehd: "TrueHD",
  subrip: "SRT",
  hdmv_pgs_subtitle: "PGS",
};
const codecLabel = (code?: string) => (code ? (codecs[code] ?? code.toUpperCase()) : "");
function fileInfo(file: MediaSource): MediaFile {
  const streams = file.probe?.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const list = (kind: string) =>
    streams
      .filter((s) => s.codec_type === kind)
      .map((s) => ({
        codec: codecLabel(s.codec_name),
        language: samples.languageName(s.tags?.language ?? ""),
        title: s.tags?.title,
        channels:
          s.channel_layout || (s.channels ? s.channels + (s.channels === 1 ? " channel" : " channels") : undefined),
      }));
  return {
    id: file.id,
    available: file.available,
    minutes: Math.round(Number(file.probe?.format?.duration || 0) / 60) || undefined,
    gigabytes: file.size_bytes / 1073741824,
    container: file.extension.toUpperCase(),
    resolution: video?.height ? video.height + "p" : "",
    video: codecLabel(video?.codec_name),
    audio: list("audio"),
    subtitles: list("subtitle"),
  };
}
const year = (r: ServerItem) => Number(r.release_date?.slice(0, 4)) || r.year || 0;
function common(r: ServerItem) {
  return { id: r.id, title: r.title, server: r, year: year(r), genres: r.genres ?? [], summary: r.overview ?? "" };
}
// The item's flags describe its best file.
const hdrLabel = (r: ServerItem) =>
  r.dolby_vision ? "Dolby Vision" : r.hdr10_plus ? "HDR10+" : r.hdr ? "HDR" : undefined;
function movieData(r: ServerItem) {
  const collection = r.details?.collection;
  return {
    ...r.details,
    ...common(r),
    collection: typeof collection === "string" ? collection : collection?.label,
    poster: r.poster ?? undefined,
    backdrop: r.backdrop ?? undefined,
    logo: r.logo ?? undefined,
    released: r.release_date ?? undefined,
    tagline: r.tagline ?? undefined,
    rating: r.content_rating ?? undefined,
    ratings: r.ratings ?? (r.rating ? [{ source: "TMDB", value: r.rating, scale: 10 }] : []),
    files: r.files?.map((f, i) => (i || !hdrLabel(r) ? fileInfo(f) : { ...fileInfo(f), hdr: hdrLabel(r) })),
  };
}
interface Revision {
  grants: string;
  content: string;
}
export interface HomeSection {
  id: string;
  title: string;
  shelf: string | null;
  total: number;
  more: { group: string; sort: string } | null;
  layout: string;
}
export interface HomeBrowse {
  sections: HomeSection[];
  hero: string[];
  empty: "no_grants" | "no_titles" | "all_hidden" | null;
}
/** Where a dashboard section's See all or a collection leads: a library or the saved titles. */
export interface DashboardDestination {
  view: "library" | "saved";
  group: string;
  sort: string;
  library_id?: string | null;
  collection?: string;
}
export interface DashboardSection {
  id: string;
  title: string;
  layout: string;
  shelf: string;
  total: number;
  more: DashboardDestination | null;
}
/** A section dashboard (view=dashboard): Movies, TV or Books, or one of their libraries. */
export interface DashboardBrowse {
  group: "movies" | "tv" | "books";
  title: string;
  library_id: string | null;
  hero: string[];
  empty: "no_grants" | "no_titles" | null;
  /** TV titles include anime; Books titles are books, with audiobooks apart. */
  summary: { titles: number; in_progress: number; saved: number; episodes: number; audiobooks: number };
  /** The query for a random title nobody has started, or null when every title is started. */
  roulette: { view: string; group: string; library_id: string | null; limit: number; filter: string } | null;
  sections: DashboardSection[];
  /** The cover IDs are also on shelves.collections, in the same order. */
  collections: {
    id: string;
    name: string;
    count: number;
    cover_item_id: string;
    more: DashboardDestination;
  }[];
}
export type HomeItem =
  | { kind: "title"; id: string; title: Title }
  | { kind: "album"; id: string; artist: Artist; album: Album }
  | { kind: "audiobook"; id: string; book: Audiobook }
  | { kind: "episode"; id: string; series: Series; episode: Episode };
/** Where a detail section's See all goes: a filtered library, a person, or the rest of a season. */
export type DetailMore =
  | { view: "library"; group: string; sort?: string; library_id?: string; collection?: string }
  | { view: "person"; person: string; library_id?: string }
  | { view: "detail"; id: string; offset?: number; library_id?: string };
/** One section of a title's page, in the server's order. */
export interface DetailSection {
  id: string;
  title: string;
  layout: "seasons" | "episodes" | "cast" | "extras" | "posters";
  shelf: string | null;
  total: number;
  more: DetailMore | null;
}
/** What the page's Play button does: the server's pick, resumed or from the start. */
export interface DetailPrimary {
  action: "play" | "resume" | "replay";
  item_id: string;
  /** A saved part can resume even when an earlier part has no known duration. */
  position_ms: number | null;
  season: number | null;
  number: number | null;
}
/** A movie, series, season or episode page as the server lays it out (`view=detail`). */
export interface DetailView {
  item_id: string;
  primary: DetailPrimary | null;
  previous_id: string | null;
  next_id: string | null;
  sections: DetailSection[];
}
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

export type SearchQuery = {
  view: "search";
  group: string;
  q: string;
  sort: string;
  limit: number;
  library_id?: string;
  genre?: string;
  id?: string;
};
export interface SearchSection {
  id: string;
  title: string;
  layout: "posters" | "artists" | "albums" | "audiobooks" | "people" | "episodes" | "tracks" | "collections";
  shelf: string | null;
  total: number;
  more: SearchQuery | null;
}
export interface SearchView {
  collections?: DashboardBrowse["collections"];
  group: string;
  total: number;
  sections: SearchSection[];
  filters: { id: string; title: string }[];
}

export interface ListCard {
  id: string | null;
  title: string;
  total: number;
  cover_item_id: string | null;
  more: BrowseQuery;
}
export interface SavedView {
  title: string;
  group: string;
  sort: string;
  sorts: { id: string; label: string }[];
  filters: ListCard[];
  sections: (ListCard & { shelf: string })[];
  empty: "empty" | "no_grants" | "no_matches" | null;
}

export interface MediaShelf {
  title: string;
  shelf: string;
  total: number;
  more: { view: "library"; group: string; sort: string; library_id?: string };
}
export interface MusicView {
  artists: number;
  albums: number;
  songs: number;
  shuffle: boolean;
  radio_seed: string | null;
  top_genre: string | null;
  genre_artists: number;
  sections: MediaShelf[];
}
export interface ReadingView {
  item_id: string;
  library_total: number;
  primary: "read" | "continue" | "play" | "resume" | "replay" | null;
  restart: boolean;
  sections: MediaShelf[];
}

export interface BrowsePage {
  music?: MusicView;
  reading?: ReadingView;
  lists?: ListCard[];
  saved?: SavedView;
  revision?: Revision;
  /** A detail page's layout: sections, the Play button and the pager. */
  detail?: DetailView;
  home?: HomeBrowse;
  dashboard?: DashboardBrowse;
  search?: SearchView;
  people?: (Person & { titles: number })[];
  items: ServerItem[];
  chapters?: (ChapterRecord & { kind: "chapter"; parent_id: string })[];
  shelves: Record<string, string[]>;
  totals: Record<string, number>;
  libraries: Library[];
  genres: string[];
  next_offset?: number | null;
  /** The exact number of matches in a library or search group. */
  total?: number;
  /** A library's first page in title order: where each first letter starts. */
  letters?: Letter[];
  /** A library's first page: the filters, fields, sorts and types it offers. */
  options?: LibraryOptions;
}
export function build(libs: Library[], rows: ServerItem[], page?: BrowsePage) {
  // Public origin fields remain in the API. Signed-in screens prefer the
  // authenticated, bounded preview chosen by the server.
  rows = rows.map((row) => {
    const a = row.artwork;
    return a
      ? {
          ...row,
          poster: a.poster ?? a.cover ?? a.portrait ?? row.poster,
          backdrop: a.backdrop ?? a.still ?? row.backdrop,
          logo: a.logo ?? row.logo,
        }
      : row;
  });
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
    if (r.kind === "movie")
      films.push({
        ...movieData(r),
        kind: "movie",
        minutes: r.runtime_minutes || (r.duration_ms ? Math.max(1, Math.round(r.duration_ms / 60000)) : 0),
      });
    if (r.kind === "tv" || r.kind === "anime") {
      const seasons = parts(r.id).map((s) => ({
        id: s.id,
        server: s,
        title: s.title,
        number: s.number ?? 1,
        count: s.children,
        year: year(s) || undefined,
        poster: s.poster ?? r.poster ?? undefined,
        episodes: parts(s.id).map(
          (e, i): Episode => ({
            id: e.id,
            server: e,
            title: e.title,
            number: e.number ?? i + 1,
            minutes: e.runtime_minutes || Math.round((e.duration_ms ?? 0) / 60000),
            summary: e.overview ?? undefined,
            still: e.backdrop ?? e.poster ?? undefined,
            aired: e.release_date ?? undefined,
            files: e.files?.map(fileInfo),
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
          cover: a.poster ?? undefined,
          quality: a.quality ?? undefined,
          tracks: parts(a.id).map((t) => ({
            id: t.id,
            title: t.title,
            server: t,
            seconds: (t.duration_ms ?? 0) / 1000,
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
        portrait: r.poster ?? releases.find((a) => a.cover)?.cover,
        backdrop: r.backdrop ?? undefined,
        albums: releases,
      });
    }
    if (r.kind === "book") {
      reading.push({
        ...common(r),
        kind: "book",
        author: r.creator ?? "",
        cover: r.poster ?? "",
        pages: r.pages ?? 0,
        excerpt: "",
        serverItem: r.id,
        serverFile: r.reader?.file_id,
        format: r.reader?.format,
      });
    }
    if (r.kind === "audiobook")
      spoken.push({
        ...common(r),
        author: r.creator ?? "",
        reader: "",
        language: "",
        cover: r.poster ?? undefined,
        chapters: [],
      });
  }
  const screens: ScreenTitle[] = [...films, ...tv];
  const all: Title[] = [...screens, ...music, ...reading];
  const albums = music.flatMap((artist) => artist.albums.map((album) => ({ artist, album })));
  const shelfIds = (key: string) => page?.shelves[key] ?? [];
  const byTitle = new Map(all.map((t) => [t.id, t]));
  const byAlbum = new Map(albums.map((t) => [t.album.id, t]));
  const titlesOn = (key: string) => shelfIds(key).flatMap((id) => byTitle.get(id) ?? []);
  const albumsOn = (key: string) => shelfIds(key).flatMap((id) => byAlbum.get(id) ?? []);
  const tracks = albums.flatMap(({ artist, album }) => samples.albumQueue(artist, album));
  const byTrack = new Map(tracks.map((t) => [t.serverAudio!.id, t]));
  const tracksOn = (key: string) => shelfIds(key).flatMap((id) => byTrack.get(id) ?? []);
  const byEpisode = new Map(
    tv.flatMap((series) =>
      samples
        .seriesEpisodes(series)
        .map(({ season, episode }) => [episode.id, { series, season, episode }] as const),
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
  };
  const homeItemsOn = (key: string) => shelfIds(key).flatMap((id) => homeItem(id) ?? []);
  const view = page?.detail;
  if (view) {
    const target =
      byTitle.get(view.item_id) ??
      tv.flatMap((t) => t.seasons).find((s) => s.id === view.item_id) ??
      byEpisode.get(view.item_id)?.episode;
    if (target)
      details.set(target, {
        view,
        titles: (section) => (section.shelf ? titlesOn(section.shelf) : []),
        episodes: (section) => (section.shelf ? episodesOn(section.shelf) : []),
      });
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
    for (const [id, fields] of Object.entries(items)) next[id] = { fields: { ...all[id]?.fields, ...fields }, at: 0 };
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
  for (const key of progressFields) if (key in item) (fields as Record<string, unknown>)[key] = item[key];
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
let serial = 0;
onLibraryChange(() => {
  serial++;
  written.set({});
  data.set(build([], []));
  loaded.set(false);
  error.set(undefined);
});
export const videos = () => (fixtures() ? samples.videos : data().screens);
export const movies = () => (fixtures() ? samples.movies : data().films);
export const shows = () => (fixtures() ? samples.shows : data().tv);
export const artists = () => (fixtures() ? samples.artists : data().music);
export const albums = () => (fixtures() ? samples.albums : data().albums);
export const books = () => (fixtures() ? samples.books : data().reading);
export const audiobooks = () => (fixtures() ? samples.audiobooks : data().spoken);
export const podcasts = () => (fixtures() ? samples.podcasts : []);
export const stations = () => (fixtures() ? samples.stations : []);
export const titles = () => (fixtures() ? samples.titles : data().all);
export const songs = computed(() =>
  fixtures() ? samples.songs() : albums().flatMap(({ artist, album }) => samples.albumQueue(artist, album)),
);
/** The sample sections' libraries, collections and playlists, by name. A server's come with its dashboard. */
export const libraries = (): LibraryMap => (fixtures() ? shelves : serverShelves);
export const shared = () => data().libs;
export const home = () => data();
export const total = (kind: string, fallback: number) => (fixtures() ? fallback : (data().page?.totals[kind] ?? 0));
export const resolve = <T extends Title>(item: T): T => item;
export const status = () => ({
  loading: !fixtures() && !loaded() && !error(),
  error: error(),
  retry: () => void refresh(),
});
export const ready = () => fixtures() || loaded();
export const find = (query: string) => (fixtures() ? samples.find(query) : []);
const credits = computed(() => samples.castIndex(videos()));
export const creditsOf = (id: string) => (fixtures() ? samples.creditsOf(id) : (credits().get(id) ?? []));
export const person = (id: string) => (fixtures() ? samples.person(id) : samples.creditPerson(id, creditsOf(id)));
export const findPeople = (query: string): Person[] => (fixtures() ? samples.findPeople(query) : []);
export async function refresh(discard = false) {
  if (!untracked(signedIn)) return;
  if (discard)
    batch(() => {
      loaded.set(false);
      data.set(build([], []));
    });
  const version = untracked(sessionVersion);
  const mine = ++serial;
  const current = () => mine === serial && version === untracked(sessionVersion);
  error.set(undefined);
  try {
    const next = await browse({ view: "home" });
    if (!current()) return;
    batch(() => {
      data.set(next);
      applyProgress?.(next, false);
      loaded.set(true);
    });
  } catch (e) {
    if (current()) error.set(describe(e));
  }
}

export type PageModel = ReturnType<typeof build>;
export type BrowseQuery = Record<string, string | number | undefined>;
let reads = 0;
const pageReads = new WeakMap<BrowsePage, number>();
/** Compare a shelf read with the last request started when a write finished. */
export const browseRead = (page?: BrowsePage) => page ? (pageReads.get(page) ?? 0) : reads;
export async function browse(query: BrowseQuery): Promise<PageModel> {
  const params = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => k + "=" + encodeURIComponent(String(v)))
    .join("&");
  const asked = answers;
  const read = ++reads;
  const page = await request<BrowsePage>("GET", "/v1/browse?" + params);
  pageReads.set(page, read);
  settle(asked, page.items);
  return build(page.libraries, page.items, page);
}
// A queue only carries the next page supplied by the server. Keep that
// cursor with the last row so replacing the queue discards its continuation.
const moreSongs = new WeakMap<samples.Playable, BrowseQuery>();
export function songPage(model: PageModel, query: BrowseQuery) {
  const songs = model.tracksOn("results");
  const offset = model.page?.next_offset;
  const last = songs.at(-1);
  if (last && offset != null && offset > Number(query.offset ?? 0)) moreSongs.set(last, { ...query, offset });
  return songs;
}
export async function songQueue(query: BrowseQuery) {
  return songPage(await browse(query), query);
}
export const nextSongs = (last: samples.Playable) => moreSongs.get(last);

export async function hydrate(ids: string[]) {
  const asked = answers;
  const page = await request<BrowsePage>("POST", "/v1/browse/resolve", { ids });
  settle(asked, page.items);
  return build([], page.items, page);
}

/** Resolves the visible entries in the server's order, with a separate player entry per occurrence. */
export async function resolveQueueEntries(ids: string[]): Promise<samples.Playable[]> {
  const version = untracked(sessionVersion);
  const entries: samples.Playable[] = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const model = await hydrate(ids.slice(offset, offset + 100));
    if (version !== untracked(sessionVersion)) return [];
    const playable = new Map<string, samples.Playable>();
    for (const track of model.tracksOn("results")) playable.set(track.serverAudio!.id, track);
    for (const film of model.films) playable.set(film.id, samples.movieItem(film));
    for (const { series, episode } of model.episodesOn("results")) {
      playable.set(episode.id, { ...samples.movieItem(series, episode), queueReference: episode.id });
    }
    const books = new Map(model.spoken.map((book) => [book.id, book]));
    for (const book of books.values()) {
      const chapter = samples.nextAudiobookChapter(book, latest(book.server));
      if (chapter) playable.set(book.id, { ...chapter, queueReference: book.id, continueChapters: false });
    }
    for (const chapter of model.page?.chapters ?? []) {
      const book = books.get(chapter.parent_id);
      const record = latest(book?.server);
      if (book && record) playable.set(chapter.id, { ...samples.audiobookChapter(book, record, chapter), continueChapters: false });
    }
    for (const id of model.page?.shelves.results ?? []) {
      const item = playable.get(id);
      if (item) entries.push({ ...item });
    }
  }
  return entries;
}
/** A small revision check catches completed scans and metadata refreshes.
 * A grant change immediately discards all protected navigation and artwork. */
export function watchCatalog(revoke: () => void) {
  effect(() => {
    if (!signedIn() || !loaded()) return;
    const rev = sessionVersion();
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    const valid = () => active && untracked(sessionVersion) === rev;
    let checking = false;
    let pending = false;
    const tick = async () => {
      if (!valid() || checking) return;
      checking = true;
      pending = false;
      try {
        const previous = untracked(data).page?.revision;
        if (!previous) return;
        const latest = await request<Revision>("GET", "/v1/browse/revision");
        if (!valid() || untracked(data).page?.revision !== previous) return;
        if (previous.grants !== latest.grants) revoke();
        if (previous.content !== latest.content || previous.grants !== latest.grants)
          await refresh(previous.grants !== latest.grants);
      } catch {
        /* Network outages retain the current screen and retry on the next tick. */
      } finally {
        checking = false;
        if (valid()) timer = setTimeout(tick, pending ? 150 : 30000);
      }
    };
    const unsubscribe = onRevision(({ library, added }) => {
      if ((!library && !added.length) || !valid()) return;
      if (checking) {
        pending = true;
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(tick, 150);
    });
    timer = setTimeout(tick, 30000);
    return () => {
      unsubscribe();
      active = false;
      clearTimeout(timer);
    };
  });
}
