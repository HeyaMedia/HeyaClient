/** What a library page shows and how: its filters, its order and its look.
 * The server applies the filters and the order (docs/browse.md); in the
 * sample library the same query runs over the local titles. The first page
 * of a server library says which filters, fields, sorts and types apply, so
 * the toolbar offers only those. */

import { movieItem, seriesEpisodes } from "../library";
import type { Credit, MediaFile, Rating, ScreenTitle, Title } from "../model";
import { positions } from "../store";
import type { Schema } from "./client";

/** One-press filters at the top of the filter menu. */
export type QuickFilter =
  | "all"
  | "unwatched"
  | "in_progress"
  | "watched"
  | "uhd"
  | "hdr"
  | "dolby_vision"
  | "hdr10_plus"
  | "atmos"
  | "unmatched"
  | "duplicates";

/** Fields whose values the filter menu lists, such as each genre or director. */
export type FacetField =
  | "genre"
  | "year"
  | "decade"
  | "content_rating"
  | "collection"
  | "director"
  | "actor"
  | "writer"
  | "producer"
  | "country"
  | "studio";

/** Fields of the Filters dialog, which takes several values of each. */
export type FilterField =
  | FacetField
  | "network"
  | "status"
  | "resolution"
  | "hdr"
  | "video_codec"
  | "audio_codec"
  | "audio_language"
  | "subtitle_language";

/** Filters that all apply together. Labels are kept to show them without asking the server. */
export interface FilterSet {
  values: Partial<Record<FilterField, { id: string; label: string }[]>>;
  watched?: string[];
  yearFrom?: number;
  yearTo?: number;
  /** 0 to 100. */
  minRating?: number;
  maxMinutes?: number;
}

export type SortField =
  | "title"
  | "year"
  | "release"
  | "rating"
  | "critic_rating"
  | "audience_rating"
  | "content_rating"
  | "duration"
  | "progress"
  | "plays"
  | "added"
  | "viewed"
  | "resolution"
  | "bitrate"
  | "random";

/** Posters in a grid, one row per title, or a table of facts. */
export type ViewMode = "posters" | "list" | "details";

export interface LibraryQuery {
  quick: QuickFilter;
  /** One field value, such as genre "Drama" or a director's person ID. */
  field?: { field: FacetField | "keyword"; value: string; label: string };
  /** The Filters dialog's choices, on top of the filter above. Server libraries only. */
  filters?: FilterSet;
  sort: SortField;
  descending: boolean;
  /** What the rows are, such as "movies" or "folders", when a library offers more than one. */
  type?: string;
  /** Keeps a random order stable while its pages load. */
  seed?: number;
}

export interface LibraryLook {
  mode: ViewMode;
  /** Poster size from 0 (smallest) to 1 (largest). */
  size: number;
}

/** What a library offers, from the first page's `options`. */
export interface LibraryOptions {
  filters: { id: QuickFilter; count: number }[];
  fields: FacetField[];
  /** Every field of the Filters dialog. Empty where the server does not combine filters. */
  filterFields: FilterField[];
  sorts: SortField[];
  types: { id: string; label: string }[];
}

/** Keeps the server's available options that this client can label and apply. */
export function browseOptions(
  options: Schema["LibraryOptions"] | null | undefined,
): LibraryOptions | undefined {
  if (!options) return undefined;
  return {
    filters: options.filters.filter((filter): filter is LibraryOptions["filters"][number] =>
      Object.hasOwn(filterLabels, filter.id)
    ),
    fields: options.fields.filter((field): field is FacetField =>
      Object.hasOwn(fieldLabels, field)
    ),
    filterFields: options.types.some(({ id }) => id === "movies" || id === "shows") ||
        options.fields.includes("resolution")
      ? (Object.keys(filterFieldLabels) as FilterField[]).filter((field) =>
        options.fields.includes(field)
      )
      : [],
    sorts: options.sorts.filter((sort): sort is SortField => Object.hasOwn(sortLabels, sort)),
    types: options.types,
  };
}

/** A first letter in the current order, and the row where it starts. "#" collects digits and symbols. */
export interface Letter {
  letter: string;
  offset: number;
}

export interface FacetValue {
  id: string;
  label: string;
  count: number;
}

/** A library opens in title order, A to Z. */
export const defaultQuery = (): LibraryQuery => ({
  quick: "all",
  sort: "title",
  descending: false,
});
export const defaultLook = (): LibraryLook => ({ mode: "posters", size: 0.5 });
/** The direction a sort starts in: names and titles A to Z, numbers and dates highest or latest first. */
export const startsDescending = (sort: SortField) =>
  !(sort === "title" || sort === "content_rating");

/** How many fields a filter set limits. */
export const countFilters = (set: FilterSet | undefined) =>
  set
    ? Object.values(set.values).filter((values) => values?.length).length +
      (set.watched?.length ? 1 : 0) + (set.yearFrom || set.yearTo ? 1 : 0) +
      (set.minRating ? 1 : 0) + (set.maxMinutes ? 1 : 0)
    : 0;

function filterParam(set: FilterSet | undefined) {
  if (!set || !countFilters(set)) return undefined;
  const chosen = Object.entries(set.values).flatMap(([field, values]) =>
    values?.length ? [[field, values.map((value) => value.id)]] : []
  );
  return JSON.stringify({
    ...Object.fromEntries(chosen),
    watched: set.watched,
    year_from: set.yearFrom,
    year_to: set.yearTo,
    min_rating: set.minRating,
    max_minutes: set.maxMinutes,
  });
}

/** Reads a saved filter set and drops what this client does not know. */
export function readFilters(saved: unknown): FilterSet | undefined {
  const raw = saved as Partial<FilterSet> | null | undefined;
  if (!raw || typeof raw !== "object") return undefined;
  const number = (n: unknown) =>
    typeof n === "number" && Number.isInteger(n) && n > 0 ? n : undefined;
  const values: FilterSet["values"] = {};
  for (const field of Object.keys(filterFieldLabels) as FilterField[]) {
    const list = raw.values?.[field];
    const kept = Array.isArray(list)
      ? list.filter((v) => typeof v?.id === "string" && typeof v?.label === "string")
      : [];
    if (kept.length) values[field] = kept;
  }
  const watched = Array.isArray(raw.watched)
    ? raw.watched.filter((w) => w === "unwatched" || w === "in_progress" || w === "watched")
    : [];
  const set: FilterSet = {
    values,
    watched: watched.length ? watched : undefined,
    yearFrom: number(raw.yearFrom),
    yearTo: number(raw.yearTo),
    minRating: number(raw.minRating),
    maxMinutes: number(raw.maxMinutes),
  };
  return countFilters(set) ? set : undefined;
}

const people = new Set<string>(["director", "actor", "writer", "producer"]);
/** The browse parameters for a query (docs/browse.md). People filter by person ID and role. */
export function toParams(q: LibraryQuery): Record<string, string | number | undefined> {
  const f = q.field;
  return {
    sort: q.sort,
    order: q.descending ? "desc" : "asc",
    filter: q.quick === "all" ? undefined : q.quick,
    filters: filterParam(q.filters),
    type: q.type,
    seed: q.sort === "random" ? q.seed : undefined,
    ...(f
      ? (people.has(f.field) ? { person: f.value, role: f.field } : { [f.field]: f.value })
      : {}),
  };
}

export const filterLabels: Record<QuickFilter, string> = {
  all: "All",
  uhd: "4K",
  hdr: "HDR",
  dolby_vision: "Dolby Vision",
  hdr10_plus: "HDR10+",
  atmos: "Atmos",
  unwatched: "Unwatched",
  in_progress: "In Progress",
  watched: "Watched",
  unmatched: "Unmatched",
  duplicates: "Duplicates",
};

export const fieldLabels: Record<FacetField, string> = {
  genre: "Genre",
  year: "Year",
  decade: "Decade",
  content_rating: "Content Rating",
  collection: "Collection",
  director: "Director",
  actor: "Actor",
  writer: "Writer",
  producer: "Producer",
  country: "Country",
  studio: "Studio",
};

export const filterFieldLabels: Record<FilterField, string> = {
  genre: "Genre",
  decade: "Decade",
  year: "Year",
  content_rating: "Content rating",
  status: "Series status",
  network: "Network",
  studio: "Studio",
  country: "Country",
  collection: "Collection",
  director: "Director",
  actor: "Actor",
  writer: "Writer",
  producer: "Producer",
  resolution: "Resolution",
  hdr: "HDR",
  video_codec: "Video format",
  audio_codec: "Audio format",
  audio_language: "Audio language",
  subtitle_language: "Subtitle language",
};

export const sortLabels: Record<SortField, string> = {
  title: "Title",
  year: "Year",
  release: "Release Date",
  critic_rating: "Critic Rating",
  audience_rating: "Audience Rating",
  rating: "Rating",
  content_rating: "Content Rating",
  duration: "Duration",
  progress: "Progress",
  plays: "Plays",
  added: "Date Added",
  viewed: "Date Viewed",
  resolution: "Resolution",
  bitrate: "Bitrate",
  random: "Randomly",
};

const sampleTypes: Record<Title["kind"], { id: string; label: string }> = {
  movie: { id: "movies", label: "Movies" },
  tv: { id: "shows", label: "Shows" },
  anime: { id: "shows", label: "Shows" },
  artist: { id: "artists", label: "Artists" },
  book: { id: "books", label: "Books" },
  podcast: { id: "podcasts", label: "Podcasts" },
};

const video = (t: Title): t is ScreenTitle =>
  t.kind === "movie" || t.kind === "tv" || t.kind === "anime";
const textValues = (values: readonly (string | undefined)[] = []) =>
  values.flatMap((label) => label ? [{ id: label, label }] : []);
const creditValues = (credits: readonly Credit[] = [], role?: RegExp) =>
  credits.flatMap((c) =>
    (!role || role.test(c.job ?? "")) ? [{ id: c.person, label: c.name }] : []
  );
const yearOf = (t: Title) =>
  "year" in t ? t.year : t.kind === "artist" ? t.albums[0]?.year : undefined;

function valuesOf(t: Title, field: FacetField | "keyword"): { id: string; label: string }[] {
  if (field === "genre") return textValues(t.genres);
  if (field === "year" || field === "decade") {
    const year = yearOf(t);
    if (!year) return [];
    if (field === "year") return textValues([String(year)]);
    const id = String(Math.floor(year / 10) * 10);
    return [{ id, label: id + "s" }];
  }
  if (!video(t)) return [];
  switch (field) {
    case "keyword":
      return textValues(t.keywords);
    case "content_rating":
      return textValues([t.rating]);
    case "collection":
      return textValues([t.collection]);
    case "director":
      return creditValues(t.crew, /^(director|co-director)$/i);
    case "actor":
      return creditValues(t.cast);
    case "writer":
      return creditValues(t.crew, /writer|writing|screenplay|teleplay|story/i);
    case "producer":
      return creditValues(t.crew, /producer/i);
    case "country":
      return textValues(t.countries);
    case "studio":
      return textValues(t.studios);
  }
}

const fold = (text: string) => text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "");
const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const titleKey = (text: string) => {
  const key = fold(text.trim()).replace(/^(the|an|a)\s+/, "");
  return /^\p{L}/u.test(key) ? key : " " + key;
};

/** Counts titles per value, even if a title credits the same person twice in a role. */
export function facetsOf(titles: readonly Title[], field: FacetField): FacetValue[] {
  const facets = new Map<string, FacetValue>();
  for (const title of titles) {
    const seen = new Set<string>();
    for (const value of valuesOf(title, field)) {
      if (seen.has(value.id)) continue;
      seen.add(value.id);
      const current = facets.get(value.id);
      if (current) current.count++;
      else facets.set(value.id, { ...value, count: 1 });
    }
  }
  return [...facets.values()].sort((a, b) => {
    if (field === "year" || field === "decade") return Number(b.id) - Number(a.id);
    if (people.has(field) && a.count !== b.count) return b.count - a.count;
    return compareText(fold(a.label), fold(b.label)) || compareText(a.label, b.label) ||
      compareText(a.id, b.id);
  });
}

const resolutionOf = (file: MediaFile) =>
  /4k|uhd/i.test(file.resolution)
    ? 2160
    : Number(file.resolution.match(/(?:^|x)(\d+)p?$/i)?.[1] ?? 0);
const filesOf = (t: ScreenTitle) => (t.files ?? []).filter((file) => file.available !== false);
const hdrOf = (file: MediaFile) => file.hdr?.toLowerCase().replace(/\s+/g, "") ?? "";
const dolbyVision = (file: MediaFile) => /dolbyvision|dovi/.test(hdrOf(file));

function progressOf(t: ScreenTitle) {
  const items = t.kind === "movie"
    ? [movieItem(t)]
    : seriesEpisodes(t).map(({ episode }) => movieItem(t, episode));
  const current = positions();
  const sum = items.reduce((progress, item) => {
    const ratio = item.duration > 0 ? (current[item.id] ?? 0) / item.duration : 0;
    return progress + Math.max(0, Math.min(1, ratio));
  }, 0);
  return sum > 0 ? sum / items.length : undefined;
}

function matchesQuick(t: Title, quick: QuickFilter): boolean {
  if (quick === "all") return true;
  if (quick === "unmatched") {
    const state = t.kind === "podcast" ? undefined : t.server?.metadata_state;
    return state === "no_match" || state === "needs_selection" || state === "unmatched";
  }
  if (quick === "unwatched") return t.kind === "book" || (video(t) && progressOf(t) === undefined);
  if (!video(t)) return false;
  switch (quick) {
    case "watched":
      return progressOf(t) === 1;
    case "in_progress": {
      const progress = progressOf(t);
      return progress !== undefined && progress < 1;
    }
    case "uhd":
      return filesOf(t).some((file) => resolutionOf(file) >= 2160);
    case "hdr":
      return filesOf(t).some((file) => /hdr|hlg/.test(hdrOf(file)) || dolbyVision(file));
    case "dolby_vision":
      return filesOf(t).some(dolbyVision);
    case "hdr10_plus":
      return filesOf(t).some((file) => /hdr10(?:\+|plus)/.test(hdrOf(file)));
    case "atmos":
      return filesOf(t).some((file) =>
        file.audio.some((audio) => /atmos/i.test(audio.codec + " " + (audio.title ?? "")))
      );
    case "duplicates": {
      const files = filesOf(t);
      return t.kind === "movie" &&
        new Set(files.map((file) => file.edition ?? "")).size < files.length;
    }
  }
}

const scoreOf = (ratings: readonly Rating[] | undefined, sources: RegExp) => {
  const score = ratings?.find((r) => sources.test(r.source) && r.scale > 0);
  return score ? score.value / score.scale : undefined;
};
const durationOf = (t: ScreenTitle) =>
  t.kind === "movie" ? t.minutes : t.seasons[0]?.episodes[0]?.minutes;
const max = (values: number[]) => values.length ? Math.max(...values) || undefined : undefined;

function sortValue(t: Title, sort: SortField): number | string | undefined {
  if (sort === "title") return titleKey(t.title);
  if (sort === "year") return yearOf(t);
  if (sort === "viewed") {
    return t.kind !== "podcast" ? t.server?.progress_at ?? undefined : undefined;
  }
  if (!video(t)) return undefined;
  switch (sort) {
    case "release":
      return t.released;
    case "rating":
      return scoreOf(t.ratings, /^(IMDb|Internet Movie Database)$/i) ?? scoreOf(t.ratings, /./);
    case "critic_rating":
      return scoreOf(t.ratings, /^(Rotten Tomatoes|Metacritic)$/i);
    case "audience_rating":
      return scoreOf(t.ratings, /^(Rotten Tomatoes Audience|TMDB)$/i) ??
        scoreOf(t.ratings, /^(IMDb|Internet Movie Database)$/i);
    case "content_rating":
      return t.rating;
    case "duration":
      return durationOf(t);
    case "progress":
      return progressOf(t);
    case "resolution":
      return max(filesOf(t).map(resolutionOf));
    case "bitrate":
      return max(
        filesOf(t).map((file) => {
          const minutes = file.minutes ?? durationOf(t);
          return minutes && minutes > 0 ? file.gigabytes * 8e9 / (minutes * 60) : 0;
        }),
      );
    default:
      return undefined;
  }
}

function randomKey(id: string, seed: number) {
  let hash = seed | 0;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  return Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0;
}

/** Applies the server query contract to the titles bundled with the app. */
export function applyQuery<T extends Title>(titles: readonly T[], q: LibraryQuery): T[] {
  const facet = q.field;
  return titles.filter((title) =>
    (!q.type || q.type === sampleTypes[title.kind].id) &&
    matchesQuick(title, q.quick) &&
    (!facet || valuesOf(title, facet.field).some(({ id }) => id === facet.value))
  ).map((title) => ({
    title,
    value: q.sort === "random" ? randomKey(title.id, q.seed ?? 0) : sortValue(title, q.sort),
  })).sort((a, b) => {
    if (a.value == null && b.value != null) return 1;
    if (a.value != null && b.value == null) return -1;
    const order = typeof a.value === "number" && typeof b.value === "number"
      ? a.value - b.value
      : compareText(fold(String(a.value ?? "")), fold(String(b.value ?? "")));
    const tie = compareText(titleKey(a.title.title), titleKey(b.title.title)) ||
      compareText(a.title.id, b.title.id);
    return (q.descending ? -order : order) || tie;
  }).map(({ title }) => title);
}

/** First occurrence of each letter, using offsets from the supplied order. */
export function lettersOf(titles: readonly Title[]): Letter[] {
  const letters = new Map<string, number>();
  titles.forEach((title, offset) => {
    const [first] = titleKey(title.title);
    const letter = first === " " ? "#" : first.toUpperCase();
    if (!letters.has(letter)) letters.set(letter, offset);
  });
  return [...letters].map(([letter, offset]) => ({ letter, offset }));
}

/** Offers fixture controls only when the sample rows have the corresponding data. */
export function optionsOf(titles: readonly Title[]): LibraryOptions {
  const filters = (Object.keys(filterLabels) as QuickFilter[]).flatMap((id) => {
    const count = titles.filter((title) => matchesQuick(title, id)).length;
    return id === "all" || count > 0 ? [{ id, count }] : [];
  });
  return {
    filters,
    fields: (Object.keys(fieldLabels) as FacetField[]).filter((field) =>
      titles.some((title) => valuesOf(title, field).length)
    ),
    filterFields: [],
    sorts: (Object.keys(sortLabels) as SortField[]).filter((sort) =>
      sort === "random"
        ? titles.length > 0
        : titles.some((title) => sortValue(title, sort) !== undefined)
    ),
    types: [
      ...new Map(titles.map(({ kind }) => [sampleTypes[kind].id, sampleTypes[kind]])).values(),
    ],
  };
}

const scripts: [RegExp, string][] = [
  [/\p{Script=Latin}/u, "Æ"],
  [/\p{Script=Greek}/u, "Ω"],
  [/\p{Script=Cyrillic}/u, "Я"],
  [/\p{Script=Hebrew}/u, "א"],
  [/\p{Script=Arabic}/u, "ع"],
  [/\p{Script=Thai}/u, "ก"],
  [/\p{Script=Hangul}/u, "한"],
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, "あ"],
  // Marks such as 々 count as Han too, but stand before the kana.
  [/[\u3400-\u9fff]/, "漢"],
];
/** More letters than this do not fit beside a list. */
const manyLetters = 36;
/** A large library starts with hundreds of characters. The rail then keeps A to Z, one
 * mark for all that comes before, and one for each other script. */
export function foldLetters(letters: readonly Letter[]): readonly Letter[] {
  if (letters.length <= manyLetters) return letters;
  const folded = new Map<string, Letter>();
  let past = false;
  for (const { letter, offset } of letters) {
    const plain = /^[A-Z]$/.test(letter);
    past ||= plain;
    const mark = plain ? letter : past ? scripts.find(([script]) => script.test(letter))?.[1] : "#";
    if (mark && !folded.has(mark)) folded.set(mark, { letter: mark, offset });
  }
  return [...folded.values()].sort((a, b) => a.offset - b.offset);
}
