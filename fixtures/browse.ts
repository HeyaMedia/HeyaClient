// A stand-in for a Heya server's browse and profile routes, for UI tests:
// GET /v1/browse, POST /v1/browse/resolve and /v1/profile/*. With `radio`,
// `podcasts` or `sessions` set, it also answers the listening routes as
// backend/docs/listen.md describes, and the account's own sessions. A test states
// its library once as a list of items; the pages follow the rules of
// backend/src/http/client/browse.rs: bounded Home and dashboard shelves
// whose `section` pages read on, 60 results a page with a next offset,
// detail children, and only the selected items and their ancestors in each
// answer. A library page also takes the
// LibraryQuery parameters (api/libraryQuery.ts): `sort` with `order`,
// `filter`, one field filter, `type` and `seed`; its first page says how
// many titles match (`total`), where each first letter starts (`letters`,
// in title order) and what the library offers (`options`). `view=facets`
// lists one field's values. Test values only.
import type { MusicCollectionPage } from "../api/musicCollections";
import type { Schema } from "../api/client";
import type { Library } from "../api/types";
import type {
  BrowsePage,
  DashboardBrowse,
  DashboardSection,
  HomeBrowse,
  HomeSection,
  SearchSection,
} from "../api/catalog";
import type { ServerItem } from "../api/library";
import type { EpisodeRecord, PodcastShow } from "../api/podcasts";
import type { RadioStation } from "../api/radio";
import type { DeviceSession } from "../api/sessions";
import type {
  FacetField,
  FacetValue,
  Letter,
  LibraryOptions,
  QuickFilter,
  SortField,
} from "../api/libraryQuery";
import { origin } from "./server";

/** A server item with the facts the library filters and sorts read beyond ServerItem's. */
export type CatalogItem = ServerItem & {
  collection?: string;
  critic_rating?: number;
  audience_rating?: number;
  plays?: number;
};

export interface Catalog {
  /** A long library list comes without its count, which takes this many milliseconds. */
  countTakes?: number;
  libraries: Library[];
  /** Every item and child. Later entries count as added more recently. */
  items: CatalogItem[];
  /** IDs in the profile's saved section. */
  saved?: string[];
  /** Track IDs of each playlist, and of `loved`, in list order. */
  lists?: Record<string, string[]>;
  /** GET /v1/music/blends. */
  blends?: Schema["MusicBlends"];
  /** GET /v1/music/mixes. */
  mixes?: Schema["MixOption"][];
  /** Why a song is in a mix, by its ID. */
  reasons?: Record<string, Schema["Say"]>;
  /** GET /v1/music/collections. A mix of one plays the queue "collection:<order>". */
  collections?: MusicCollectionPage[];
  /** Track IDs an artist's `popular` order puts first. */
  popular?: string[];
  /** GET /v1/search/start. */
  searchStart?: Schema["SearchStart"];
  /** Track IDs each mix queues; a radio's key is `radio:<seed id>`. */
  queues?: Record<string, string[]>;
  /** GET and PUT /v1/languages/rules. */
  languageRules?: Schema["LanguageRule"][];
  /** The credits and works in GET /v1/items/{id}, by album or track ID. */
  music?: Record<string, Schema["MusicDetail"]>;
  /** GET /v1/music/credits, people, person, works and work, by the last part of the path. */
  people?: {
    credits: () => Schema["MusicCredits"];
    people: (query: URLSearchParams) => Schema["MusicPeople"];
    person: (query: URLSearchParams) => Schema["MusicPerson"] | undefined;
    works: (query: URLSearchParams) => Schema["MusicWorks"];
    work: (query: URLSearchParams) => Schema["MusicWorkDetail"] | undefined;
  };
  /** GET /v1/upcoming. */
  upcoming?: Schema["Upcoming"];
  /** GET /v1/profile/stats, by its query. */
  stats?: (query: URLSearchParams) => Schema["PlayStats"];
  /** Profile sections, as their entries. */
  profile?: Record<string, Record<string, unknown>>;
  /** Optional revision counter per profile section, for conflict testing. */
  profileRevisions?: Record<string, number>;
  /** Every browse answer uses this HTTP status while set, such as 500 or 401. */
  status?: number;
  /** Milliseconds before a browse answer. */
  delay?: number;
  /** /v1/radio: the account's stations. */
  radio?: RadioStation[];
  /** /v1/podcasts: the account's shows. */
  podcasts?: PodcastShow[];
  /** Each show's episodes, newest first, by show ID. */
  episodes?: Record<string, EpisodeRecord[]>;
  /** The public directories; `saved` comes from the account's own lists. */
  stationDirectory?: (Partial<Schema["DirectoryStation"]> & {
    title: string;
    stream_url: string;
  })[];
  podcastDirectory?: Schema["DirectoryPodcast"][];
  /** The stations that the account played, newest first. */
  radioPlays?: Schema["RadioPlay"][];
  /** The other names of directory stations, by station ID. */
  stationNames?: Record<string, string[]>;
  /** The song that each stream names now, by its address. */
  onAir?: Record<string, Schema["RadioNowPlaying"]>;
  /** What the server reads at a feed address, for a preview or a new show; other addresses fail as unavailable. */
  feeds?: Record<
    string,
    {
      title: string;
      publisher: string;
      summary: string;
      image_url?: string;
      website?: string;
      categories?: string[];
      episodes: EpisodeRecord[];
    }
  >;
  /** GET /v1/sessions and DELETE /v1/sessions/{id}. */
  sessions?: DeviceSession[];
}
interface Page {
  duration_ms?: number;
  home?: HomeBrowse;
  dashboard?: DashboardBrowse;
  search?: BrowsePage["search"];
  music?: BrowsePage["music"];
  reading?: BrowsePage["reading"];
  people?: BrowsePage["people"];
  items: ServerItem[];
  shelves: Record<string, string[]>;
  totals: Record<string, number>;
  libraries: Library[];
  genres: string[];
  next_offset: number | null;
  total?: number;
  letters?: Letter[];
  options?: LibraryOptions;
}
interface Request {
  method: string;
  url: string;
  body?: string | null;
}

const fold = (text: string) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9À-￿]+/g, " ")
    .trim();
const terms = (i: ServerItem) =>
  fold([i.title, i.creator, i.original_title, ...(i.genres ?? [])].filter(Boolean).join(" "));
const groups: Record<string, string[]> = {
  movies: ["movie"],
  tv: ["tv", "anime"],
  series: ["tv"],
  anime: ["anime"],
  music: ["artist"],
  albums: ["album"],
  songs: ["track"],
  books: ["book"],
  audiobooks: ["audiobook"],
  all: ["movie", "tv", "anime", "artist", "book"],
};
const byRating = (a: ServerItem, b: ServerItem) =>
  (b.rating ?? -1) - (a.rating ?? -1) || (b.year ?? 0) - (a.year ?? 0);

function blank(): Page {
  return { items: [], shelves: {}, totals: {}, libraries: [], genres: [], next_offset: null };
}

/** Each Home row in full and in its order. Home sends the first 16, or 24 of Continue. */
function homeRows(c: Catalog): Record<string, string[]> {
  const ids = (list: ServerItem[]) => list.map((i) => i.id);
  const newest = (kind: string) => ids(c.items.filter((i) => i.kind === kind).reverse());
  return {
    watching: ids(
      c.items.filter((i) =>
        ["movie", "episode", "book", "audiobook"].includes(i.kind) && (i.position ?? 0) > 0 &&
        !i.finished
      ),
    ),
    "top-rated": ids(
      c.items.filter((i) => ["tv", "anime", "movie"].includes(i.kind) && i.rating != null).sort(
        byRating,
      ),
    ),
    movies: newest("movie"),
    series: newest("tv"),
    anime: newest("anime"),
    albums: newest("album"),
    books: newest("book"),
    audiobooks: newest("audiobook"),
  };
}

/** GET /v1/browse?view=music (media.rs): totals and shelves of 16, or one page of a shelf. */
function music(c: Catalog, page: Page, q: URLSearchParams) {
  const library_id = q.get("library_id");
  const of = (kind: string) =>
    c.items.filter((i) => i.kind === kind && (!library_id || i.library_id === library_id))
      .reverse();
  const rows: Record<string, string[]> = {
    latest_releases: of("album").sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).map((i) => i.id),
    releases: of("album").map((i) => i.id),
    artists: of("artist").map((i) => i.id),
  };
  if (q.has("section")) return sectionPage(page, rows, q);
  const titles: Record<string, [title: string, group: string, sort: string]> = {
    latest_releases: ["Latest releases", "albums", "latest_releases"],
    releases: ["Recently added", "albums", "added"],
    artists: ["Artists", "music", "added"],
  };
  const shown = Object.keys(rows).filter((shelf) => rows[shelf].length);
  for (const shelf of shown) page.shelves[shelf] = rows[shelf].slice(0, 16);
  page.shelves.sidebar_artists = rows.artists.slice(0, 4);
  const tracks = of("track");
  const latest =
    tracks.filter((t) => t.progress_at).sort((a, b) =>
      b.progress_at!.localeCompare(a.progress_at!)
    )[0];
  page.music = {
    artists: rows.artists.length,
    albums: rows.releases.length,
    songs: tracks.length,
    shuffle: tracks.length > 0,
    radio_seed: latest?.id,
    genre_artists: 0,
    sections: shown.map((shelf) => {
      const [title, group, sort] = titles[shelf];
      return {
        title,
        shelf,
        total: rows[shelf].length,
        more: { view: "library", group, sort, library_id },
        pending: false,
      };
    }),
  };
  return true;
}

/** `section=`: one page of a Home, dashboard or Music row, its IDs on `results`. */
function sectionPage(page: Page, rows: Record<string, string[]>, q: URLSearchParams) {
  const section = q.get("section") ?? "";
  if (!Object.hasOwn(rows, section)) return false;
  const ids = rows[section];
  const limit = Math.min(100, Math.max(1, Number(q.get("limit") ?? 24)));
  const offset = Number(q.get("offset") ?? 0);
  page.libraries = [];
  page.shelves = { results: ids.slice(offset, offset + limit) };
  page.total = ids.length;
  page.next_offset = ids.length > offset + limit ? offset + limit : null;
  return true;
}

function home(c: Catalog, page: Page) {
  const items = c.items;
  const newest = (list: ServerItem[], limit: number) =>
    [...list].reverse().slice(0, limit).map((i) => i.id);
  const rows = homeRows(c);
  page.libraries = c.libraries;
  for (const i of items) page.totals[i.kind] = (page.totals[i.kind] ?? 0) + 1;
  for (const kind of ["movie", "tv", "anime", "artist", "album", "book", "audiobook"]) {
    page.shelves[kind] = newest(items.filter((i) => i.kind === kind), 16);
  }
  for (
    const lib of c.libraries.filter((l) => ["movies", "tv", "anime", "books"].includes(l.kind))
      .slice(0, 36)
  ) {
    const kind = lib.kind === "movies" ? "movie" : lib.kind === "books" ? "book" : lib.kind;
    page.shelves[lib.id] = newest(
      items.filter((i) => i.library_id === lib.id && i.kind === kind),
      12,
    );
  }
  page.totals.top = rows["top-rated"].length;
  page.totals.continuing = rows.watching.length;
  page.shelves.top = rows["top-rated"].slice(0, 16);
  page.shelves.continuing = rows.watching.slice(0, 24);
  page.shelves.listening = items.filter((i) => i.kind === "track" && (i.position ?? 0) > 0).slice(
    0,
    24,
  ).map((i) => i.id);
  const parentOf = (id?: string | null) => c.items.find((i) => i.id === id)?.parent_id;
  const played = page.shelves.listening.flatMap((id) => parentOf(parentOf(id)) ?? []);
  page.shelves.sidebar_artists = [...new Set([...played, ...page.shelves.artist])].slice(0, 16);
  page.shelves.playable = items
    .filter((i) => ["movie", "episode"].includes(i.kind) && i.playable === true)
    .sort(byRating)
    .slice(0, 12)
    .map((i) => i.id);
}

const dashboardKinds: Record<
  DashboardBrowse["group"],
  { libraries: string[]; roots: string[]; title: string }
> = {
  movies: { libraries: ["movies"], roots: ["movie"], title: "Movies" },
  tv: { libraries: ["tv", "anime"], roots: ["tv", "anime"], title: "TV" },
  books: { libraries: ["books", "audiobooks"], roots: ["book", "audiobook"], title: "Books" },
};
/**
 * GET /v1/browse?view=dashboard: a group's summary and rows over its granted
 * libraries, or over one of them (dashboard.rs), without a hero, picks or
 * collections. Started means a position or a finish on the item or a child.
 * With `section`, one page of that row instead.
 */
function dashboard(c: Catalog, page: Page, q: URLSearchParams) {
  const group = q.get("group");
  if (group !== "movies" && group !== "tv" && group !== "books") return false;
  const kinds = dashboardKinds[group];
  const libs = c.libraries
    .filter((l) => kinds.libraries.includes(l.kind))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const libraryId = q.get("library_id");
  const library = libs.find((l) => l.id === libraryId);
  if (libraryId && !library) return false;
  const scope = library ? [library] : libs;
  const byId = new Map(c.items.map((i) => [i.id, i]));
  const rootOf = (
    i: ServerItem,
  ): ServerItem => (i.parent_id && byId.get(i.parent_id) ? rootOf(byId.get(i.parent_id)!) : i);
  const inScope = (i: ServerItem) => scope.some((l) => l.id === rootOf(i).library_id);
  const roots = c.items.filter((i) => kinds.roots.includes(i.kind) && inScope(i));
  const titles = roots.filter((i) => i.kind !== "audiobook");
  const books = roots.filter((i) => i.kind === "audiobook");
  const started = (i: ServerItem) => (i.position ?? 0) > 0 || !!i.finished;
  const touched = new Set(c.items.filter(started).map((i) => rootOf(i).id));
  const progress = c.items.filter(
    (i) =>
      ["movie", "episode", "book", "audiobook"].includes(i.kind) && (i.position ?? 0) > 0 &&
      !i.finished && inScope(i),
  );
  const newest = (list: ServerItem[]) => [...list].reverse().map((i) => i.id);
  const more = (g: string, library_id: string | null) => ({
    view: "library" as const,
    group: g,
    sort: "added",
    library_id,
  });
  const sections: DashboardSection[] = [];
  // Each row in full; the dashboard sends the server's first page of it.
  const rows: Record<string, string[]> = {};
  const add = (
    id: string,
    title: string,
    layout: DashboardSection["layout"],
    list: string[],
    total: number,
    next: DashboardSection["more"],
  ) => {
    if (!list.length) return;
    rows[id] = list;
    page.shelves[id] = list.slice(
      0,
      layout === "continue" ? 24 : id.startsWith("library-") ? 12 : 16,
    );
    sections.push({ id, title, layout, shelf: id, total, more: next });
  };
  const continued = (kind: string[]) => progress.filter((i) => kind.includes(i.kind));
  if (group === "books") {
    add(
      "reading",
      "Continue reading",
      "continue",
      continued(["book"]).map((i) => i.id),
      continued(["book"]).length,
      null,
    );
    add(
      "listening",
      "Continue listening",
      "continue",
      continued(["audiobook"]).map((i) => i.id),
      continued(["audiobook"]).length,
      null,
    );
  } else {
    const watching = continued(group === "movies" ? ["movie"] : ["episode"]);
    add(
      "watching",
      "Continue watching",
      "continue",
      watching.map((i) => i.id),
      watching.length,
      null,
    );
  }
  add("recent", "Recently added", "posters", newest(titles), titles.length, more(group, libraryId));
  if (group === "books") {
    add(
      "audiobooks",
      "Audiobooks",
      "squares",
      newest(books),
      books.length,
      more("audiobooks", libraryId),
    );
  }
  const filled = libs.filter((l) =>
    l.kind !== "audiobooks" && titles.some((i) => i.library_id === l.id)
  );
  if (!library && filled.length >= 2) {
    for (const l of filled) {
      const own = titles.filter((i) => i.library_id === l.id);
      const id = "library-" + l.id;
      add(id, l.name, "posters", newest(own), own.length, more(group, l.id));
      sections.at(-1)!.shelf = l.id;
      page.shelves[l.id] = page.shelves[id];
      delete page.shelves[id];
    }
  }
  const section = q.get("section");
  if (section) return sectionPage(page, rows, q);
  const unstarted = titles.some((i) => !touched.has(i.id));
  page.libraries = libs;
  page.dashboard = {
    group,
    title: library?.name ?? kinds.title,
    library_id: library?.id ?? null,
    hero: [],
    empty: !libs.length ? "no_grants" : !roots.length ? "no_titles" : null,
    summary: {
      titles: titles.length,
      in_progress: progress.length,
      saved: roots.filter((i) => c.saved?.includes(i.id)).length,
      episodes: group === "tv"
        ? c.items.filter((i) => i.kind === "episode" && inScope(i)).length
        : 0,
      audiobooks: books.length,
    },
    roulette: unstarted
      ? { view: "shuffle", group, library_id: library?.id ?? null, limit: 1, filter: "unwatched" }
      : null,
    sections,
    collections: [],
  };
  return true;
}

function homeLayout(c: Catalog, page: Page, hero: string[]): HomeBrowse {
  const count = (kind: string) => page.totals[kind] ?? 0;
  const titles = ["movie", "tv", "anime", "artist", "book", "audiobook"].reduce(
    (n, kind) => n + count(kind),
    0,
  );
  const section = (
    id: string,
    title: string,
    layout: HomeSection["layout"],
    shelf: string | null,
    total: number,
    group?: string,
  ): HomeSection => ({
    id,
    title,
    layout,
    shelf,
    total,
    more: group ? { group, sort: "added" } : null,
    pending: false,
  });
  const defaults: Record<string, HomeSection[]> = {
    watching: [
      section("watching", "Continue watching", "continue", "continuing", count("continuing")),
    ],
    movies: [
      section("movies", "Recently added movies", "posters", "movie", count("movie"), "movies"),
    ],
    "top-rated": [section("top-rated", "Top rated in your library", "ranked", "top", count("top"))],
    series: [section("series", "TV shows", "posters", "tv", count("tv"), "series")],
    albums: [
      section("albums", "Recently added albums", "squares", "album", count("album"), "albums"),
    ],
    anime: [section("anime", "Anime", "posters", "anime", count("anime"), "anime")],
    books: [
      section("books", "On the bookshelf", "posters", "book", count("book"), "books"),
      section("audiobooks", "Audiobooks", "squares", "audiobook", count("audiobook"), "audiobooks"),
    ],
  };
  const saved = new Map(
    (c.profile?.preferences?.homeRows as { id: string; shown: boolean }[] | undefined)
      ?.map((r) => [r.id, r.shown]),
  );
  for (const id of Object.keys(defaults)) if (!saved.has(id)) saved.set(id, true);
  const sections = [...saved].flatMap(([id, shown]) =>
    shown && Object.hasOwn(defaults, id) ? defaults[id] : []
  )
    .filter((s) => s.total > 0 && (s.shelf == null || page.shelves[s.shelf]?.length));
  const empty = !page.libraries.length
    ? "no_grants"
    : !titles && !sections.length
    ? "no_titles"
    : !sections.length && !hero.length
    ? "all_hidden"
    : null;
  return { sections, hero, empty };
}

// The library query. Digits and symbols share "#", which sorts first.
// The sort title drops a leading "The", "A" or "An"; digits and symbols
// share "#", which sorts first.
const sortTitle = (title: string) => fold(title).replace(/^(the|a|an) (?=.)/, "");
const letterOf = (title: string) => {
  const first = sortTitle(title).charAt(0);
  return /[a-z]/.test(first) ? first.toUpperCase() : "#";
};
const titleKey = (title: string) => (letterOf(title) === "#" ? "0" : "1") + sortTitle(title);

const heightOf = (i: CatalogItem) =>
  Number(i.resolution?.match(/^\d+/)?.[0] ?? 0) ||
  Math.max(
    0,
    ...(i.files ?? []).flatMap((f) =>
      f.probe?.streams?.map((s) => (s.codec_type === "video" ? (s.height ?? 0) : 0)) ?? []
    ),
  );
const watchState = (i: CatalogItem) =>
  i.watch_state ?? (i.finished ? "watched" : (i.position ?? 0) > 0 ? "in_progress" : "unwatched");
const minutesOf = (i: CatalogItem) =>
  i.runtime_minutes || (i.duration_ms ? i.duration_ms / 60000 : undefined);
function seeded(id: string, seed: number) {
  let hash = seed | 0;
  for (let n = 0; n < id.length; n++) hash = Math.imul(hash ^ id.charCodeAt(n), 0x01000193);
  return Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0;
}
const quick: Record<Exclude<QuickFilter, "all">, (i: CatalogItem) => boolean> = {
  unwatched: (i) => watchState(i) === "unwatched",
  in_progress: (i) => watchState(i) === "in_progress",
  watched: (i) => watchState(i) === "watched",
  uhd: (i) => heightOf(i) >= 2160,
  hdr: (i) => !!(i.hdr || i.dolby_vision || i.hdr10_plus),
  dolby_vision: (i) => !!i.dolby_vision,
  hdr10_plus: (i) => !!i.hdr10_plus,
  atmos: (i) => !!i.atmos,
  unmatched: (i) => i.metadata_state === "unmatched",
  duplicates: (i) => (i.files?.length ?? 0) > 1,
};
const roles: Record<string, RegExp> = {
  director: /director/i,
  writer: /writer|screenplay|story/i,
  producer: /producer/i,
};
function valuesOf(i: CatalogItem, field: FacetField): { id: string; label: string }[] {
  const text = (values: (string | null | undefined)[] = []) =>
    values.flatMap((v) => (v ? [{ id: v, label: v }] : []));
  switch (field) {
    case "genre":
      return text(i.genres);
    case "year":
      return text([i.year ? String(i.year) : undefined]);
    case "decade":
      return i.year
        ? [{ id: String(Math.floor(i.year / 10) * 10), label: Math.floor(i.year / 10) * 10 + "s" }]
        : [];
    case "content_rating":
      return text([i.content_rating]);
    case "collection": {
      const known = i.details?.collection;
      return known && typeof known === "object"
        ? [{ id: known.id, label: known.label }]
        : text([i.collection]);
    }
    case "country":
      return text(i.details?.countries);
    case "studio":
      return text(i.details?.studios);
    case "actor":
      return (i.details?.cast ?? []).map((c) => ({ id: c.person, label: c.name }));
    default:
      return (i.details?.crew ?? []).filter((c) => roles[field].test(c.job ?? "")).map((c) => ({
        id: c.person,
        label: c.name,
      }));
  }
}
const fields: FacetField[] = [
  "genre",
  "year",
  "decade",
  "content_rating",
  "collection",
  "director",
  "actor",
  "writer",
  "producer",
  "country",
  "studio",
];
function sortValue(
  c: Catalog,
  i: CatalogItem,
  sort: SortField,
  seed: number,
): number | string | undefined {
  switch (sort) {
    case "title":
      return titleKey(i.title);
    case "artist":
    case "album": {
      const above = (item?: ServerItem) => c.items.find((other) => other.id === item?.parent_id);
      const album = i.kind === "track" ? above(i) : i;
      const named = sort === "album" ? album : above(album);
      return named && titleKey(named.title);
    }
    case "year":
      return i.year ?? undefined;
    case "release":
      return i.release_date ?? undefined;
    case "rating":
      return i.rating ?? undefined;
    case "critic_rating":
      return i.critic_rating;
    case "audience_rating":
      return i.audience_rating;
    case "content_rating":
      return i.content_rating ?? undefined;
    case "duration":
      return minutesOf(i);
    case "progress":
      return i.finished
        ? 1
        : i.position && minutesOf(i)
        ? i.position / (minutesOf(i)! * 60)
        : undefined;
    case "plays":
      return i.plays;
    case "added":
      return i.added_at ?? String(c.items.indexOf(i)).padStart(9, "0");
    case "viewed":
      return i.viewed_at ?? i.progress_at ?? undefined;
    case "resolution":
      return heightOf(i) || undefined;
    case "bitrate": {
      const bytes = i.files?.[0]?.size_bytes;
      return bytes && minutesOf(i) ? (bytes * 8) / (minutesOf(i)! * 60) : undefined;
    }
    case "random":
      return seeded(i.id, seed);
  }
}
const sorts: SortField[] = [
  "title",
  "artist",
  "album",
  "year",
  "release",
  "rating",
  "critic_rating",
  "audience_rating",
  "content_rating",
  "duration",
  "progress",
  "plays",
  "added",
  "viewed",
  "resolution",
  "bitrate",
  "random",
];
/** Missing values go last in either direction; ties go by ID in the same direction. */
function ordered(
  c: Catalog,
  rows: CatalogItem[],
  sort: SortField,
  descending: boolean,
  seed: number,
) {
  const keyed = rows.map((i) => ({ i, v: sortValue(c, i, sort, seed) }));
  keyed.sort((a, b) => {
    if ((a.v == null) !== (b.v == null)) return a.v == null ? 1 : -1;
    const by = a.v == null || b.v == null
      ? 0
      : typeof a.v === "number" && typeof b.v === "number"
      ? a.v - b.v
      : String(a.v).localeCompare(String(b.v));
    return (descending ? -1 : 1) * (by || a.i.id.localeCompare(b.i.id));
  });
  return keyed.map((k) => k.i);
}
// The root row types: the server names the one that holds every row.
const rowTypes: Record<string, [string[], string]> = {
  movies: [["movie"], "Movies"],
  shows: [["tv", "anime"], "Shows"],
  artists: [["artist"], "Artists"],
  albums: [["album"], "Albums"],
  songs: [["track"], "Songs"],
  books: [["book"], "Books"],
  audiobooks: [["audiobook"], "Audiobooks"],
};
/** The filters, fields, sorts and types a library's rows support. */
function optionsOf(c: Catalog, rows: CatalogItem[]): LibraryOptions {
  const counts = (Object.keys(quick) as (keyof typeof quick)[]).map((id) => ({
    id,
    count: rows.filter(quick[id]).length,
  }));
  const kinds = [...new Set(rows.map((i) => i.kind))];
  return {
    filters: counts.filter((f) => f.count > 0),
    fields: [
      ...fields.filter((f) => rows.some((i) => valuesOf(i, f).length)),
      // These apply together in `filters`, which this server only takes note of.
      ...(kinds.some((k) => ["artist", "album", "track"].includes(k))
        ? ["audio_codec", "played"] as never[]
        : []),
    ],
    filterFields: [],
    // Plays sort, but the profile keeps no play counts to offer it. Artist and album
    // sort albums and songs, though the server does not name them.
    sorts: sorts.filter((s) =>
      !["plays", "artist", "album"].includes(s) &&
      (["title", "added", "random"].includes(s) || rows.some((i) => sortValue(c, i, s, 0) != null))
    ),
    types: Object.entries(rowTypes)
      .filter(([, [holds]]) => kinds.length > 0 && kinds.every((k) => holds.includes(k)))
      .map(([id, [, label]]) => ({ id, label })),
  };
}

/** GET /v1/browse?view=facets: one field's values with their counts, filtered by `q`, a page at a time. */
function facets(c: Catalog, q: URLSearchParams) {
  const field = q.get("field") as FacetField;
  const kinds = groups[q.get("group") ?? "all"];
  if (!kinds || !fields.includes(field)) return undefined;
  const library = q.get("library_id");
  const counts = new Map<string, FacetValue>();
  for (const i of c.items) {
    if ((library && i.library_id !== library) || !kinds.includes(i.kind)) continue;
    for (const v of new Map(valuesOf(i, field).map((v) => [v.id, v])).values()) {
      const seen = counts.get(v.id);
      if (seen) seen.count++;
      else counts.set(v.id, { ...v, count: 1 });
    }
  }
  const words = fold(q.get("q") ?? "");
  // Labels A to Z, years and decades newest first, people by their title count.
  const by: (a: FacetValue, b: FacetValue) => number = field === "year" || field === "decade"
    ? (a, b) => Number(b.id) - Number(a.id)
    : ["director", "actor", "writer", "producer"].includes(field)
    ? (a, b) => b.count - a.count || a.label.localeCompare(b.label)
    : (a, b) => a.label.localeCompare(b.label);
  const all = [...counts.values()].filter((v) => fold(v.label).includes(words)).sort(by);
  const limit = Math.min(100, Math.max(1, Number(q.get("limit") ?? 60)));
  const offset = Number(q.get("offset") ?? 0);
  return {
    values: all.slice(offset, offset + limit),
    next_offset: all.length > offset + limit ? offset + limit : null,
  };
}

const searchGroups: [
  id: string,
  title: string,
  layout: SearchSection["layout"],
  kind: string,
  ...libraries: string[],
][] = [
  ["movies", "Movies", "posters", "movie", "movies"],
  ["series", "TV", "posters", "tv", "tv"],
  ["anime", "Anime", "posters", "anime", "anime"],
  ["episodes", "Episodes", "episodes", "episode", "tv", "anime"],
  ["music", "Artists", "artists", "artist", "music"],
  ["albums", "Albums", "albums", "album", "music"],
  ["songs", "Tracks", "tracks", "track", "music"],
  ["books", "Books", "posters", "book", "books"],
  ["audiobooks", "Audiobooks", "audiobooks", "audiobook", "audiobooks"],
  ["people", "People", "people", "", "movies", "tv", "anime"],
];

function search(c: Catalog, page: Page, q: URLSearchParams) {
  const group = q.get("group") ?? "all";
  const all = group === "all";
  const offset = Number(q.get("offset") ?? 0);
  if (all ? offset !== 0 : !searchGroups.some(([id]) => id === group)) return false;
  const limit = Math.min(all ? 12 : 100, Math.max(1, Number(q.get("limit") ?? 60)));
  const library_id = q.get("library_id") ?? undefined;
  const libraries = c.libraries.filter((l) => !library_id || l.id === library_id);
  const scope = c.items.filter((i) => libraries.some((l) => l.id === i.library_id));
  const filters = [
    { id: "all", title: "All" },
    ...searchGroups.filter((g) => libraries.some((l) => g.slice(4).includes(l.kind))).map((
      [id, title],
    ) => ({ id, title })),
  ];
  const sort = q.get("sort") ?? "newest";
  const order: Record<string, (a: ServerItem, b: ServerItem) => number> = {
    newest: (a, b) => (b.year ?? -1) - (a.year ?? -1),
    oldest: (a, b) => (a.year ?? 1e9) - (b.year ?? 1e9),
    title: (a, b) => a.title.localeCompare(b.title),
    added: (a, b) => c.items.indexOf(b) - c.items.indexOf(a),
    rating: byRating,
  };
  if (!Object.hasOwn(order, sort)) return false;
  const raw = q.get("q") ?? "";
  const term = fold(raw);
  const words = term.split(" ").filter(Boolean);
  const matches = (text: string) => words.every((word) => text.includes(word));
  const exact = (title: string) => Number(fold(title) === term);
  const sections: SearchSection[] = [];
  page.shelves.results = [];
  let total = 0;
  if (words.length) {
    for (const [id, title, layout, kind] of searchGroups) {
      if (!all && id !== group) continue;
      const shelf = layout === "people" ? null : all ? kind : "results";
      let count: number;
      if (shelf === null) {
        const people = new Map<string, NonNullable<Page["people"]>[number]>();
        for (const item of scope) {
          const credits = new Map(
            [...item.details?.cast ?? [], ...item.details?.crew ?? []].map((
              credit,
            ) => [credit.person, credit]),
          );
          for (const [person, credit] of credits) {
            if (!matches(fold(credit.name))) continue;
            const previous = people.get(person);
            people.set(person, {
              id: person,
              name: credit.name,
              photo: typeof credit.photo === "string" ? credit.photo : credit.photo?.url,
              titles: (previous?.titles ?? 0) + 1,
            });
          }
        }
        count = people.size;
        page.people = [...people.values()]
          .sort((a, b) =>
            exact(b.name) - exact(a.name) || b.titles - a.titles || a.name.localeCompare(b.name)
          )
          .slice(offset, offset + limit);
      } else {
        const matchesItem = (item: ServerItem) =>
          matches(terms(item)) || (kind === "artist" && scope.some(
            (album) =>
              album.kind === "album" && album.parent_id === item.id && matches(terms(album)),
          ));
        const items = scope.filter((item) => item.kind === kind && matchesItem(item))
          .sort((a, b) =>
            exact(b.title) - exact(a.title) || order[sort](a, b) || a.id.localeCompare(b.id)
          );
        count = items.length;
        const ids = items.slice(offset, offset + limit).map((item) => item.id);
        page.shelves[shelf] = ids;
        if (all && (layout === "posters" || layout === "artists")) {
          page.shelves.results.push(...ids);
        }
      }
      total += count;
      if (count <= offset) continue;
      if (!all && count > offset + limit) page.next_offset = offset + limit;
      const more = all && count > limit
        ? { view: "search" as const, group: id, q: raw, sort, limit: 60, library_id }
        : null;
      sections.push({ id, title, layout, shelf, total: count, more });
    }
  }
  // The one title whose whole name was asked for, as the server names it.
  const best = all
    ? scope.find((item) =>
      exact(item.title) && sections.some((s) => page.shelves[s.shelf ?? ""]?.includes(item.id))
    )
    : undefined;
  if (best) page.shelves.top = [best.id];
  page.search = {
    group,
    total,
    sections,
    filters,
    collections: [],
    close_only: false,
    top: best && {
      id: best.id,
      group: sections.find((s) => page.shelves[s.shelf ?? ""]?.includes(best.id))!.id,
      score: 100,
    },
  };
  page.total = total;
  return true;
}

function results(c: Catalog, page: Page, view: string, q: URLSearchParams) {
  const limit = Math.min(100, Math.max(1, Number(q.get("limit") ?? 60)));
  const offset = Number(q.get("offset") ?? 0);
  if (view === "smart") {
    // The test names the songs of each automatic list, and of any rules.
    const list = c.lists?.["smart:" + (q.get("list") ?? "rules")] ?? [];
    page.shelves.results = list.slice(offset, offset + limit);
    page.total = list.length;
    page.duration_ms = list.reduce(
      (sum, id) => sum + (c.items.find((i) => i.id === id)?.duration_ms ?? 0),
      0,
    );
    if (list.length > offset + limit) page.next_offset = offset + limit;
    return true;
  }
  if (view === "playlist") {
    // Every account has Loved songs, also before it loves one.
    const whole = c.lists?.[q.get("list") ?? ""] ?? (q.get("list") === "loved" ? [] : undefined);
    if (!whole) return false;
    const words = fold(q.get("q") ?? "").split(" ").filter(Boolean);
    const list = whole.filter((id) => {
      const item = c.items.find((i) => i.id === id);
      return words.every((w) => item && terms(item).includes(w));
    });
    if (q.get("sort") === "shuffle") list.reverse();
    page.total = list.length;
    page.duration_ms = list.reduce(
      (sum, id) => sum + (c.items.find((i) => i.id === id)?.duration_ms ?? 0),
      0,
    );
    page.shelves.results = list.slice(offset, offset + limit);
    if (list.length > offset + limit) page.next_offset = offset + limit;
    return true;
  }
  const group = groups[q.get("group") ?? "all"];
  if (!group) return false;
  const type = q.get("type");
  if (type && !rowTypes[type]) return false;
  const kinds = type ? group.filter((k) => rowTypes[type][0].includes(k)) : group;
  const library = q.get("library_id");
  const genre = q.get("genre");
  const filter = q.get("filter") as QuickFilter | null;
  if (filter && filter !== "all" && !quick[filter]) return false;
  const role = q.get("role");
  const field = view === "person"
    ? undefined
    : q.get("person")
    ? (role ?? "actor")
    : fields.find((f) => f !== "genre" && q.has(f));
  const value = q.get("person") ?? (field ? q.get(field) : null);
  const parent = q.get("id");
  const words = fold(q.get("q") ?? "").split(" ").filter(Boolean);
  const scope = c.items.filter((i) => !library || i.library_id === library);
  const parentOf = (id?: string | null) => c.items.find((i) => i.id === id)?.parent_id;
  const matches = (i: ServerItem) => words.every((w) => terms(i).includes(w));
  const listKey = view === "saved" ? q.get("list") : null;
  if (listKey !== null && (listKey.length === 0 || listKey.length > 128)) return false;
  const savedSet = view === "saved"
    ? listKey !== null
      ? (((c.profile?.lists?.[listKey] as { items?: string[] } | undefined)?.items) ?? [])
      : (c.saved ?? [])
    : undefined;
  let rows = scope.filter(
    (i) =>
      kinds.includes(i.kind) &&
      (!genre || i.genres?.includes(genre)) &&
      (!filter || filter === "all" || quick[filter](i)) &&
      (!field || valuesOf(i, field as FacetField).some((v) => v.id === value)) &&
      (!parent || i.parent_id === parent || parentOf(i.parent_id) === parent) &&
      (!savedSet || savedSet.includes(i.id)) &&
      (!words.length || matches(i)),
  );
  const sort = view === "shuffle" ? "shuffle" : (q.get("sort") ?? "newest");
  const album = (i: ServerItem) => c.items.find((a) => a.id === i.parent_id);
  const place = (i: ServerItem) => {
    const at = c.popular?.indexOf(i.id) ?? -1;
    return at < 0 ? Infinity : at;
  };
  const order: Record<string, (a: ServerItem, b: ServerItem) => number> = {
    // A stand-in for random order that tests can predict.
    shuffle: (a, b) => c.items.indexOf(b) - c.items.indexOf(a),
    // Release order, then disc and track numbers.
    sequence: (a, b) =>
      (album(a)?.year ?? 0) - (album(b)?.year ?? 0) ||
      (a.disc ?? 0) - (b.disc ?? 0) ||
      (a.number ?? 0) - (b.number ?? 0),
    // `popular` of the catalog comes first, then the release order.
    popular: (a, b) => (place(a) - place(b)) || order.sequence(a, b),
    added: (a, b) => c.items.indexOf(b) - c.items.indexOf(a),
    newest: (a, b) => (b.year ?? -1) - (a.year ?? -1),
    oldest: (a, b) => (a.year ?? 1e9) - (b.year ?? 1e9),
    title: (a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
    rating: byRating,
  };
  // A sort with `order`, or one only the library query has, is the library
  // query's: title and content rating start ascending, the rest descending.
  // The older shelf sorts without `order` keep their own orders.
  // `newest` and `oldest` name the year sort.
  const field_ = sort === "newest" || sort === "oldest" ? "year" : sort;
  const direction = q.get("order") ??
    (order[sort] || !sorts.includes(field_ as SortField)
      ? null
      : ["title", "artist", "album", "content_rating"].includes(field_)
      ? "asc"
      : "desc");
  if (direction && !sorts.includes(field_ as SortField)) return false;
  if (!direction && !order[sort]) return false;
  const exact = (i: ServerItem) => (words.length && fold(i.title) === words.join(" ") ? 0 : 1);
  rows = direction
    ? ordered(c, rows, field_ as SortField, direction === "desc", Number(q.get("seed") ?? 0))
    : [...rows].sort((a, b) => exact(a) - exact(b) || order[sort](a, b));
  page.shelves.results = rows.slice(offset, offset + limit).map((i) => i.id);
  if (rows.length > offset + limit) page.next_offset = offset + limit;
  if (view === "library" && offset === 0 && q.get("group") === "songs") {
    page.options = optionsOf(c, scope.filter((i) => i.kind === "track"));
  }
  if ((view === "library" || view === "saved") && offset === 0 && !kinds.includes("track")) {
    const shelf = scope.filter((i) => group.includes(i.kind));
    if (view === "library") {
      page.genres = [...new Set(shelf.flatMap((i) => i.genres ?? []))].sort().slice(0, 100);
    }
    page.total = rows.length;
    page.options = optionsOf(c, shelf);
    if (sort === "title") {
      const seen = new Set<string>();
      page.letters = rows.flatMap((i, at) => {
        const letter = letterOf(i.title);
        return seen.has(letter) ? [] : (seen.add(letter), [{ letter, offset: at }]);
      });
    }
  }
  return true;
}

function detail(c: Catalog, page: Page, q: URLSearchParams) {
  const item = c.items.find((i) => i.id === q.get("id"));
  if (!item) return false;
  page.shelves.detail = [item.id];
  if (item.kind === "book" || item.kind === "audiobook") {
    page.reading = {
      item_id: item.id,
      library_total: c.items.filter((i) => i.library_id === item.library_id).length,
      primary: item.reader ? "read" : item.next ? "start" : null,
      restart: false,
      sections: [],
    };
  }
  if (!["artist", "album", "tv", "anime", "season", "episode"].includes(item.kind)) return true;
  const parent = item.kind === "episode" ? item.parent_id! : item.id;
  const offset = Number(q.get("offset") ?? 0);
  const limit = item.kind === "artist" ? 100 : 200;
  const children = c.items
    .filter((i) => i.parent_id === parent)
    .sort((a, b) =>
      a.kind === "album" && b.kind === "album"
        ? (b.year ?? -1) - (a.year ?? -1)
        : (a.disc ?? 0) - (b.disc ?? 0) || (a.number ?? 0) - (b.number ?? 0) ||
          a.title.localeCompare(b.title)
    );
  const shown = children.slice(offset, offset + limit);
  if (children.length > offset + limit) page.next_offset = offset + limit;
  if (shown.length && ["tv", "anime", "artist"].includes(item.kind)) {
    const each = item.kind === "artist" ? 1 : shown.length === 1 ? 200 : 1;
    page.shelves.previews = shown.flatMap((child) =>
      c.items
        .filter((i) => i.parent_id === child.id)
        .sort((a, b) => (a.disc ?? 0) - (b.disc ?? 0) || (a.number ?? 0) - (b.number ?? 0))
        .slice(0, each)
        .map((i) => i.id)
    );
  }
  page.shelves.children = shown.map((i) => i.id);
  return true;
}

/** Adds the shelves' items and their parents and grandparents, then the featured titles. */
function hydrate(c: Catalog, page: Page) {
  const byId = new Map(c.items.map((i) => [i.id, i]));
  const wanted = new Set<string>();
  for (const id of Object.values(page.shelves).flat()) {
    const item = byId.get(id);
    const parent = byId.get(item?.parent_id ?? "");
    for (const x of [item, parent, byId.get(parent?.parent_id ?? "")]) if (x) wanted.add(x.id);
  }
  page.items = c.items.filter((i) => wanted.has(i.id));
  for (const key of Object.keys(page.shelves)) {
    page.shelves[key] = page.shelves[key].filter((id) => wanted.has(id));
  }
  if (page.shelves.playable) {
    const featured: string[] = [];
    for (const id of [...page.shelves.continuing, ...page.shelves.playable]) {
      const item = byId.get(id);
      if (item?.playable !== true) continue;
      const root = item.kind === "episode"
        ? byId.get(byId.get(item.parent_id ?? "")?.parent_id ?? "")
        : item;
      if (root?.artwork?.backdrop && !featured.includes(root.id)) featured.push(root.id);
      if (featured.length === 5) break;
    }
    page.shelves.featured = featured;
    page.home = homeLayout(c, page, featured);
  }
}

// New IDs count per catalog, so each test's are predictable.
const made = new WeakMap<Catalog, number>();
const serial = (c: Catalog) => {
  const n = (made.get(c) ?? 0) + 1;
  made.set(c, n);
  return n;
};
const https = /^https:\/\/[^/?#\s@:]+(:443)?(\/[^#\s]*)?$/i;
/** A page as the listening routes give one: 50 by default, 1 to 100, offsets up to 500. */
function paged<T>(list: T[], q: URLSearchParams) {
  const limit = Number(q.get("limit") ?? 50);
  const offset = Number(q.get("offset") ?? 0);
  if (!(limit >= 1 && limit <= 100) || !(offset >= 0 && offset <= 500)) {
    return { status: 400, body: { code: "invalid_page" } };
  }
  return {
    body: {
      items: list.slice(offset, offset + limit),
      next_offset: list.length > offset + limit ? offset + limit : null,
    },
  };
}
function listen(c: Catalog, r: Request, url: URL): { status?: number; body?: unknown } | undefined {
  const parts = url.pathname.split("/").slice(1);
  const body = () => JSON.parse(r.body ?? "{}") as Record<string, unknown>;
  const no = (status: number, code: string) => ({ status, body: { code } });
  if (parts[1] === "sessions" && c.sessions && parts.length === 3 && r.method === "DELETE") {
    const at = c.sessions.findIndex((
      s,
    ) => (parts[2] === "current" ? s.current : s.id === parts[2]));
    if (at < 0) return no(404, "not_found");
    c.sessions.splice(at, 1);
    return { status: 204 };
  }
  if (c.people && parts[1] === "music" && parts[2] in c.people) {
    const body = c.people[parts[2] as keyof typeof c.people](url.searchParams);
    return body ? { body } : { status: 404 };
  }
  if (c.music && r.method === "GET" && parts[1] === "items" && parts.length === 3) {
    const item = c.items.find((i) => i.id === parts[2]);
    return item
      ? { body: { item, local_edits: {}, sources: [], music: c.music[item.id] ?? null } }
      : { status: 404 };
  }
  if (url.pathname === "/v1/sessions" && c.sessions && r.method === "GET") {
    return { body: c.sessions };
  }
  if (parts[1] === "radio" && parts[2] === "now-playing") {
    return { body: c.onAir?.[url.searchParams.get("url") ?? ""] ?? null };
  }
  if (parts[1] === "radio" && parts[4] === "click") return { status: 204 };
  if (parts[1] === "radio" && parts[4] === "names") {
    const names = ((c.stationNames ??= {})[parts[3]!] ??= []);
    if (r.method === "GET") return { body: names };
    if (r.method === "POST") names.push((body() as { name: string }).name);
    else {
      c.stationNames[parts[3]!] = names.filter((n) => n !== url.searchParams.get("name"));
    }
    return { status: 204 };
  }
  if (parts[1] === "radio" && parts[2] === "plays") {
    c.radioPlays ??= [];
    if (r.method === "GET") return { body: c.radioPlays };
    const play = JSON.parse(r.body ?? "{}") as Schema["RadioPlayInput"];
    c.radioPlays = [
      { ...play, played_at: new Date().toISOString() },
      ...c.radioPlays.filter((p) => p.stream_url !== play.stream_url),
    ];
    return { status: 204 };
  }
  if (parts[1] === "podcasts" && parts[2] === "preview") {
    const feed_url = url.searchParams.get("feed_url") ?? "";
    const feed = c.feeds?.[feed_url];
    if (!feed) return no(502, "feed_unavailable");
    const offset = Number(url.searchParams.get("offset"));
    const end = offset + Number(url.searchParams.get("limit") ?? 20);
    return {
      body: {
        id: "preview",
        subscribed: false,
        categories: [],
        ...feed,
        feed_url,
        episodes: feed.episodes.slice(offset, end),
        total: feed.episodes.length,
        next_offset: feed.episodes.length > end ? end : null,
      },
    };
  }
  if (parts[2] === "directory" && r.method === "GET") {
    const ask = (name: string) => (url.searchParams.get(name) ?? "").toLowerCase();
    const list = parts[1] === "radio" ? c.stationDirectory : c.podcastDirectory;
    if (!list) return no(502, "directory_unavailable");
    const counted = (names: string[]) =>
      [...new Set(names)].map((name) => ({
        name,
        stations: names.filter((n) => n === name).length,
      }));
    const stations = c.stationDirectory ?? [];
    if (parts[3] === "countries") {
      return {
        body: counted(stations.flatMap((s) => s.country ? [s.country] : [])).map((row) => ({
          ...row,
          code: row.name.slice(0, 2).toUpperCase(),
        })),
      };
    }
    if (parts[3] === "genres") {
      return { body: counted(stations.flatMap((s) => s.genre ? [s.genre] : [])) };
    }
    if (parts[3] === "languages") {
      return { body: counted(stations.flatMap((s) => s.language ? [s.language] : [])) };
    }
    const found = <T extends { title: string }>(rows: T[] = []) =>
      rows.filter((row) => row.title.toLowerCase().includes(ask("q")));
    if (parts[1] === "podcasts") {
      const category = ask("category").replaceAll("_", " ");
      return {
        body: found(c.podcastDirectory).filter((s) =>
          !category || s.genre?.toLowerCase() === category
        ),
      };
    }
    const rows = found(c.stationDirectory).filter((s) =>
      (!ask("tag") || s.genre?.toLowerCase().includes(ask("tag"))) &&
      (!ask("country") || s.country?.toLowerCase().startsWith(ask("country"))) &&
      (!ask("language") || s.language?.toLowerCase() === ask("language"))
    );
    if (ask("order") === "name") rows.sort((a, b) => a.title.localeCompare(b.title));
    if (ask("order") === "votes") rows.sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
    const offset = Number(ask("offset"));
    return {
      body: {
        items: rows.slice(offset, offset + 60).map((s) => ({
          id: s.stationuuid ?? s.stream_url,
          clicks: 0,
          votes: 0,
          genres: s.genre ? [s.genre] : [],
          languages: s.language ? [s.language] : [],
          ...s,
        })),
        next_offset: rows.length > offset + 60 ? offset + 60 : null,
        total: rows.length,
      },
    };
  }
  if (parts[1] === "radio" && c.radio) {
    const station = c.radio.find((s) => s.id === parts[2]);
    if (parts.length === 2 && r.method === "GET") {
      const stations = [...c.radio].sort((a, b) =>
        Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title)
      );
      const page = paged(stations, url.searchParams);
      if (page.status) return page;
      const genres = [...new Set(stations.flatMap((s) => s.genre ? [s.genre] : []))].sort()
        .map((title) => ({
          title,
          ids: stations.filter((s) => s.genre === title).map((s) => s.id),
        }));
      const radio: Schema["RadioBrowse"] = {
        total: stations.length,
        favorites: stations.filter((s) => s.favorite).map((s) => s.id),
        genres,
        actions: stations.map((s) => ({
          id: s.id,
          listen: !!s.stream_url,
          related: genres.find((g) =>
            g.title === s.genre
          )?.ids.filter((id) => id !== s.id).slice(0, 12) ?? [],
        })),
      };
      return { body: { ...page.body, radio } };
    }
    if (parts.length === 2 && r.method === "POST") {
      const input = body() as {
        title?: string;
        stream_url?: string;
        genre?: string;
        description?: string;
        country?: string;
        image_url?: string;
        favorite?: boolean;
      };
      if (!input.title?.trim()) return no(400, "invalid_input");
      if (!https.test(input.stream_url ?? "")) return no(400, "invalid_source_url");
      const same = c.radio.find((s) => s.stream_url === input.stream_url);
      if (!same && c.radio.length >= 128) return no(409, "source_limit");
      const saved: RadioStation = {
        id: same?.id ?? "station-" + serial(c),
        title: input.title.trim(),
        stream_url: input.stream_url!,
        genre: input.genre ?? null,
        description: input.description ?? null,
        country: input.country ?? null,
        image_url: input.image_url ?? null,
        favorite: input.favorite ?? same?.favorite ?? false,
      };
      c.radio = [...c.radio.filter((s) => s !== same), saved];
      return { body: saved };
    }
    if (!station) return no(404, "not_found");
    if (parts[3] === "favorite" && r.method === "PUT") {
      station.favorite = body().favorite === true;
      return { body: station };
    }
    if (parts.length === 3 && r.method === "DELETE") {
      c.radio = c.radio.filter((s) => s !== station);
      return { status: 204 };
    }
  }
  if (parts[1] === "podcasts" && c.podcasts) {
    const show = c.podcasts.find((s) => s.id === parts[2]);
    if (parts.length === 2 && r.method === "GET") {
      const category = url.searchParams.get("category")?.replaceAll("_", " ");
      const shows = c.podcasts.filter((s) =>
        !category || s.categories.some((name) => name.toLowerCase() === category)
      ).sort((a, b) =>
        Number(b.subscribed) - Number(a.subscribed) || a.title.localeCompare(b.title)
      );
      const page = paged(shows, url.searchParams);
      if (page.status) return page;
      const subscriptions = shows.filter((s) => s.subscribed).map((s) => s.id);
      const unplayed = subscriptions.flatMap((podcast_id) =>
        (c.episodes?.[podcast_id] ?? []).filter((e) => !e.progress?.finished)
          .map((episode) => ({ podcast_id, episode }))
      );
      const started = unplayed.filter((p) => p.episode.progress?.position_ms);
      const podcasts: Schema["PodcastBrowse"] = {
        total: shows.length,
        subscriptions,
        in_progress: started.length,
        unplayed: unplayed.length,
        new: unplayed.filter((p) => p.episode.new && !p.episode.progress?.position_ms).length,
        continuing: started.sort((a, b) =>
          (b.episode.progress?.updated_at ?? "").localeCompare(a.episode.progress?.updated_at ?? "")
        ).slice(0, 12),
        latest: unplayed.sort((a, b) =>
          (b.episode.published_at ?? "").localeCompare(a.episode.published_at ?? "")
        ).slice(0, 6),
      };
      return { body: { ...page.body, podcasts } };
    }
    if (parts.length === 2 && r.method === "POST") {
      const input = body() as { feed_url?: string; subscribed?: boolean };
      if (!https.test(input.feed_url ?? "")) return no(400, "invalid_source_url");
      const same = c.podcasts.find((s) => s.feed_url === input.feed_url);
      if (same) {
        if (input.subscribed !== undefined) same.subscribed = input.subscribed;
        return { body: same };
      }
      if (c.podcasts.length >= 64) return no(409, "source_limit");
      const feed = c.feeds?.[input.feed_url!];
      if (!feed) return no(502, "feed_unavailable");
      const saved: PodcastShow = {
        id: "show-" + serial(c),
        feed_url: input.feed_url!,
        title: feed.title,
        publisher: feed.publisher,
        summary: feed.summary,
        image_url: feed.image_url ?? null,
        language: null,
        categories: feed.categories ?? [],
        website: feed.website ?? null,
        subscribed: input.subscribed ?? true,
      };
      c.podcasts.push(saved);
      (c.episodes ??= {})[saved.id] = feed.episodes;
      return { body: saved };
    }
    const holds = (e: EpisodeRecord) =>
      (e.title + " " + e.summary).toLowerCase().includes(
        (url.searchParams.get("q") ?? "").toLowerCase(),
      );
    const fits = (e: EpisodeRecord, filter: string | null) =>
      filter === "new"
        ? e.new && !e.progress?.finished && !e.progress?.position_ms
        : filter === "unplayed"
        ? !e.progress?.finished
        : filter === "in_progress"
        ? !e.progress?.finished && !!e.progress?.position_ms
        : filter === "played"
        ? !!e.progress?.finished
        : true;
    // One page of rows, with the number of all that match.
    const counted = <T>(rows: T[]) => {
      const offset = Number(url.searchParams.get("offset"));
      const end = offset + Number(url.searchParams.get("limit") ?? 30);
      return {
        body: {
          items: rows.slice(offset, end),
          next_offset: rows.length > end ? end : null,
          total: rows.length,
        },
      };
    };
    if (parts[2] === "episodes" && parts.length === 3 && r.method === "GET") {
      const filter = url.searchParams.get("filter");
      return counted(
        c.podcasts.filter((s) => s.subscribed).flatMap((s) =>
          (c.episodes?.[s.id] ?? []).filter((e) => fits(e, filter) && holds(e)).map((e) => ({
            ...e,
            podcast: { id: s.id, title: s.title, image_url: s.image_url ?? null },
          }))
        ).sort((a, b) =>
          filter === "in_progress"
            ? (b.progress?.updated_at ?? "").localeCompare(a.progress?.updated_at ?? "")
            : (b.published_at ?? "").localeCompare(a.published_at ?? "")
        ),
      );
    }
    if (!show) return no(404, "not_found");
    if (parts.length === 3 && r.method === "DELETE") {
      c.podcasts = c.podcasts.filter((s) => s !== show);
      delete c.episodes?.[show.id];
      return { status: 204 };
    }
    if (parts[3] === "subscription" && r.method === "PUT") {
      show.subscribed = body().subscribed === true;
      return { body: show };
    }
    if (parts[3] === "refresh" && r.method === "POST") return { body: show };
    const episodes = c.episodes?.[show.id] ?? [];
    if (parts[3] === "episodes" && parts.length === 4 && r.method === "GET") {
      if (url.searchParams.get("q")) {
        return counted(
          episodes.filter((e) => fits(e, url.searchParams.get("filter")) && holds(e)),
        );
      }
      return paged(episodes, url.searchParams);
    }
    const episode = episodes.find((e) => e.id === parts[4]);
    if (parts[5] === "progress" && r.method === "PUT") {
      if (!episode) return no(404, "not_found");
      const input = body() as { position_ms?: number; finished?: boolean };
      if (
        typeof input.position_ms !== "number" || input.position_ms < 0 ||
        input.position_ms > 604800000
      ) {
        return no(400, "invalid_progress");
      }
      episode.progress = {
        position_ms: input.position_ms,
        finished: input.finished === true,
        updated_at: "2026-12-20T12:00:00Z",
      };
      return { body: episode.progress };
    }
  }
  return undefined;
}

// The owned profile sections in the operations format, from the catalog's profile.
const owned = ["lists", "playlists", "loved", "queue"];
/** The other sections, which hold plain entries. The feed brings them too. */
const plain = [
  "preferences",
  "saved",
  "reactions",
  "subscriptions",
  "book_bookmarks",
  "audio_bookmarks",
];
const plainPage = (c: Catalog, section: string) => ({
  entries: c.profile?.[section] ??
    (section === "saved" ? Object.fromEntries((c.saved ?? []).map((id) => [id, true])) : {}),
  revision: String(c.profileRevisions?.[section] ?? 0),
  next: null,
});
function operationsPage(c: Catalog, section: string) {
  const entries = (c.profile ?? {})[section] ?? {};
  const revision = String(c.profileRevisions?.[section] ?? 0);
  const value = (v: unknown, key: "items" | "tracks") => {
    const record = v as { name?: string; items?: string[]; tracks?: string[]; index?: number };
    const members = record[key] ?? [];
    return { ...record, [key]: members, count: members.length };
  };
  if (section === "loved" || section === "unlearned") {
    const order = Object.keys(entries);
    return { revision, entries, order, count: order.length, next: null };
  }
  const mapped = Object.fromEntries(
    Object.entries(entries).map((
      [id, v],
    ) => [id, value(v, section === "playlists" ? "tracks" : "items")]),
  );
  return { revision, entries: mapped, next: null };
}

// The cursor stays on the server. Only has_more_songs reaches the client.
const songPages = new WeakMap<Catalog, Schema["SongPage"]>();

// Loved songs, with several added or removed at once.
function markOperation(
  c: Catalog,
  section: "loved" | "unlearned",
  op: { op: string; items?: string[]; item?: string | null },
) {
  const profile = (c.profile ??= {});
  const revisions = (c.profileRevisions ??= {});
  const named = op.items ?? (op.item ? [op.item] : []);
  const rest = Object.keys(profile[section] ?? {}).filter((id) => !named.includes(id));
  const ids = op.op === "add" ? [...named, ...rest] : rest;
  profile[section] = Object.fromEntries(ids.map((id) => [id, true]));
  revisions[section] = (revisions[section] ?? 0) + 1;
  const state = operationsPage(c, section);
  return {
    body: {
      section,
      applied_revision: state.revision,
      unchanged: false,
      id: null,
      entry: null,
      state,
    },
  };
}

// The account's queue, with the operations' effects and none of their guards.
function queueOperation(
  c: Catalog,
  op: {
    op: string;
    items?: string[];
    item?: string;
    index?: number;
    before?: string | null;
    song_page?: Schema["SongPage"] | null;
  },
) {
  const profile = (c.profile ??= {});
  const revisions = (c.profileRevisions ??= {});
  const active =
    ((profile.queue ??= {}) as { active?: { items: string[]; index: number; dj?: string | null } })
      .active ??
      { items: [], index: 0 };
  let { items, index } = active;
  const current = items[index];
  const fresh = (ids: string[] = []) =>
    ids.filter((id, i) => !items.includes(id) && ids.indexOf(id) === i);
  switch (op.op) {
    case "replace":
      items = [...new Set(op.items ?? [])];
      index = Math.min(op.index ?? 0, Math.max(0, items.length - 1));
      if (op.song_page) songPages.set(c, op.song_page);
      else songPages.delete(c);
      break;
    case "continue_queue": {
      const cursor = songPages.get(c);
      if (!cursor) return { status: 409, body: { code: "conflict" } };
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(cursor)) {
        if (value != null) query.set(key, String(value));
      }
      if (cursor.sort?.startsWith("shuffle:")) {
        query.set("sort", "shuffle");
        query.set("seed", cursor.sort.slice(8));
      }
      const page = blank();
      if (!results(c, page, cursor.view, query)) return { status: 400 };
      items = [...items, ...fresh(page.shelves.results)];
      if (page.next_offset == null) songPages.delete(c);
      else songPages.set(c, { ...cursor, offset: page.next_offset });
      break;
    }
    case "select":
      if (items.includes(op.item!)) index = items.indexOf(op.item!);
      break;
    case "append":
      items = [...items, ...fresh(op.items)];
      break;
    case "insert_next": {
      const added = (op.items ?? []).filter((id) => id !== current);
      items = items.filter((id, i) => i <= index || !added.includes(id));
      items.splice(index + 1, 0, ...added.filter((id) => !items.includes(id)));
      break;
    }
    case "remove":
      if (op.item !== current) items = items.filter((id) => id !== op.item);
      index = Math.max(0, items.indexOf(current));
      break;
    case "move": {
      const rest = items.filter((id) => id !== op.item);
      const at = op.before ? rest.indexOf(op.before) : rest.length;
      rest.splice(at < 0 ? rest.length : at, 0, op.item!);
      items = rest;
      break;
    }
    case "clear_upcoming":
      items = items.slice(0, index + 1);
      songPages.delete(c);
      break;
  }
  profile.queue = { active: { ...active, items, index, has_more_songs: songPages.has(c) } };
  revisions.queue = (revisions.queue ?? 0) + 1;
  const state = operationsPage(c, "queue");
  return {
    body: {
      section: "queue",
      applied_revision: state.revision,
      unchanged: false,
      id: null,
      entry: null,
      state,
    },
  };
}

/** Saves a smart playlist or its rules. Its songs are those of `smart:<id>`, or of `smart:rules`. */
function smartOperation(
  c: Catalog,
  op: {
    op: string;
    id?: string;
    op_id: string;
    name?: string;
    rules?: Schema["SmartRules"];
    learn?: boolean;
  },
) {
  if (!op.rules && op.learn === undefined) return undefined;
  const id = op.id ?? "playlist-" + op.op_id;
  const all = ((c.profile ??= {}).playlists ??= {}) as Record<string, { name: string }>;
  const entry = {
    tracks: [],
    ...all[id],
    name: all[id]?.name ?? op.name!,
    ...(op.rules ? { rules: op.rules } : { unlearned: !op.learn }),
  };
  all[id] = entry;
  (c.lists ??= {})["smart:" + id] ??= c.lists["smart:rules"] ?? [];
  const revisions = (c.profileRevisions ??= {});
  revisions.playlists = (revisions.playlists ?? 0) + 1;
  const state = operationsPage(c, "playlists");
  return {
    body: {
      section: "playlists",
      applied_revision: state.revision,
      unchanged: false,
      id,
      entry: state.entries[id],
      state,
    },
  };
}

/** The numbered episodes of `upcoming` from one day to another, both included. */
function calendar(c: Catalog, from: string, to: string): Schema["CalendarEpisode"][] {
  const { coming, missing } = c.upcoming ?? { coming: [], missing: [] };
  return [...missing, ...coming].flatMap((a) =>
    a.season == null || a.number == null || a.date < from || a.date > to ? [] : {
      series_id: a.series_id,
      library_id: c.items.find((i) => i.id === a.series_id)?.library_id ?? "",
      title: a.title,
      started: a.started,
      date: a.date,
      season: a.season,
      number: a.number,
      name: a.name,
      channel: a.channel,
      on_server: false,
    }
  );
}

/** The answer to a browse, music or profile request, or undefined for other routes. */
export function browseAnswer(
  c: Catalog,
  r: Request,
): { status?: number; body?: unknown; delay?: number } | undefined {
  const url = new URL(r.url);
  const path = url.pathname;
  const no = (status: number, code: string) => ({ status, body: { code } });
  const listening = listen(c, r, url);
  if (listening) return listening;
  if (path === "/v1/search/start") {
    if (c.status) return no(c.status, "server_error");
    return { body: c.searchStart ?? { backdrop: null, tiles: [], rows: [] } };
  }
  if (path.startsWith("/v1/music/blends")) {
    if (!c.blends) return no(404, "not_found");
    const [id, agree] = path.slice(17).split("/");
    const { blends, people } = c.blends;
    if (r.method === "DELETE") {
      const gone = blends.find((one) => one.id === id)!;
      c.blends = { blends: blends.filter((one) => one !== gone), people: [...people, gone.with] };
    } else if (agree) {
      c.blends = {
        blends: blends.map((one) => one.id === id ? { ...one, state: "agreed" } : one),
        people,
      };
    } else if (r.method === "POST") {
      const asked = people.find((one) => one.id === JSON.parse(r.body!).account_id)!;
      const made = {
        id: "of-" + asked.id,
        with: asked,
        state: "asked",
        mix_id: "blend-" + asked.id,
      };
      c.blends = {
        blends: [...blends, made as Schema["MusicBlend"]],
        people: people.filter((one) => one !== asked),
      };
    }
    return { body: c.blends };
  }
  if (path === "/v1/music/mixes/refresh") {
    // The new set comes later: the test puts it into `mixes`.
    c.mixes = (c.mixes ?? []).map((mix) => ({ ...mix, drawing: true }));
    return { body: c.mixes };
  }
  if (path === "/v1/music/mixes") {
    return c.status ? no(c.status, "server_error") : { body: c.mixes ?? [] };
  }
  if (path.startsWith("/v1/music/mixes/")) {
    const mix = c.mixes?.find((m) => m.id === decodeURIComponent(path.slice(16)));
    const songs = mix && (c.queues?.[mix.id] ?? c.queues?.[mix.mix]);
    if (c.status || !songs) return c.status ? no(c.status, "server_error") : no(404, "not_found");
    const page = blank();
    page.shelves.results = songs.slice(0, 50);
    hydrate(c, page);
    return {
      body: {
        ...mix,
        items: page.items,
        shelves: page.shelves,
        total: songs.length,
        reasons: c.reasons ?? {},
      },
    };
  }
  if (path === "/v1/music/collections") {
    if (c.status) return no(c.status, "server_error");
    return { body: { collections: (c.collections ?? []).map(({ shelves: _, ...rest }) => rest) } };
  }
  if (path.startsWith("/v1/music/collections/")) {
    const id = decodeURIComponent(path.slice("/v1/music/collections/".length));
    const found = c.collections?.find((entry) => entry.id === id);
    return found ? { body: found } : no(404, "not_found");
  }
  if (path === "/v1/music/mix") {
    const { seed } = JSON.parse(r.body ?? "{}") as { seed: { kind: string; order?: string } };
    const songs = c.queues?.["collection:" + seed.order];
    return seed.kind === "collection" && songs ? { body: songs } : no(404, "not_found");
  }
  if (path === "/v1/queue/dj") {
    // The chosen DJ stays with the queue and brings the songs the test gave it.
    const { dj } = JSON.parse(r.body ?? "{}") as { dj: string | null };
    const { active } = c.profile?.queue as {
      active: { items: string[]; index: number; dj_songs?: string[] };
    };
    const own = active.items.filter((id) => !active.dj_songs?.includes(id));
    const dj_songs = dj ? c.queues?.["dj:" + dj] ?? [] : [];
    const items = [...own.slice(0, active.index + 1), ...dj_songs, ...own.slice(active.index + 1)];
    c.profile!.queue = { active: { index: active.index, items, ...(dj ? { dj, dj_songs } : {}) } };
    c.profileRevisions = { ...c.profileRevisions, queue: (c.profileRevisions?.queue ?? 0) + 1 };
    return { body: { dj } };
  }
  if (path === "/v1/music/queue") {
    if (c.status) return no(c.status, "server_error");
    const mix = url.searchParams.get("mix") ?? "";
    const seed = url.searchParams.get("fact") ?? url.searchParams.get("seed_id") ?? "list";
    const key = mix === "radio" ? "radio:" + seed : mix;
    const queue = c.queues?.[key];
    return queue
      ? { body: queue.slice(0, Number(url.searchParams.get("limit") ?? 50)) }
      : no(404, "not_found");
  }
  if (path.startsWith("/v1/profile/")) {
    const section = path.slice("/v1/profile/".length);
    if (section === "stats") {
      return c.stats ? { body: c.stats(url.searchParams) } : no(500, "server_error");
    }
    if (section === "history") return { body: { entries: [], next: null } };
    if (section === "plays") return { body: { entries: [], next: null } };
    if (section === "plays/months") return { body: { months: [], sources: [] } };
    // Lists, playlists, Loved songs and the queue: a read-only stand-in.
    // The feed answers with every section once and with no changes after.
    // The queue and Loved songs take their operations, and playlists take
    // rules. The other operations are refused, as the real-server tests cover
    // them.
    if (section === "queue/ops") return queueOperation(c, JSON.parse(r.body ?? "{}"));
    if (section === "loved/ops" || section === "unlearned/ops") {
      return markOperation(
        c,
        section === "loved/ops" ? "loved" : "unlearned",
        JSON.parse(r.body ?? "{}"),
      );
    }
    if (section === "playlists/ops") {
      const saved = smartOperation(c, JSON.parse(r.body ?? "{}"));
      if (saved) return saved;
    }
    if (section.endsWith("/ops")) return no(501, "not_implemented");
    if (section === "changes") {
      const sections = Object.fromEntries([
        // Older servers do not know of songs left out of what Heya learns.
        ...[...owned, ...(c.profile?.unlearned ? ["unlearned"] : [])]
          .map((name) => [name, operationsPage(c, name)]),
        ...plain.map((name) => [name, plainPage(c, name)]),
      ]);
      let sum = 0;
      for (const letter of JSON.stringify(sections)) {
        sum = (sum * 31 + letter.codePointAt(0)!) >>> 0;
      }
      const cursor = "state-" + sum;
      const same = url.searchParams.get("since") === cursor;
      return { body: { cursor, sections: same ? {} : sections } };
    }
    if (owned.includes(section) && url.searchParams.has("format")) {
      return { body: operationsPage(c, section) };
    }
    const revs = (c.profileRevisions ??= {});
    const { entries, revision: rev } = plainPage(c, section);
    if (r.method === "PATCH") {
      const change = JSON.parse(r.body ?? "{}") as {
        revision?: string;
        set?: Record<string, unknown>;
        remove?: string[];
      };
      if (change.revision !== undefined && change.revision !== rev) return no(409, "conflict");
      const next = { ...entries, ...change.set };
      for (const key of change.remove ?? []) delete next[key];
      (c.profile ??= {})[section] = next;
      if (section === "saved") c.saved = Object.keys(next);
      revs[section] = Number(rev) + 1;
      return { body: { revision: String(revs[section]) } };
    }
    return { body: plainPage(c, section) };
  }
  if (path === "/v1/libraries" && r.method === "GET") return { body: c.libraries };
  if (path === "/v1/languages/rules") return { body: c.languageRules ?? [] };
  if (path.startsWith("/v1/languages/rules/")) {
    const id = path.slice(path.lastIndexOf("/") + 1);
    const change = JSON.parse(r.body ?? "{}");
    const library = c.libraries.find((l) => l.id === id);
    const series = c.items.find((i) => i.id === id);
    const rest = (c.languageRules ?? []).filter((rule) => rule.id !== id);
    c.languageRules = change.audio || change.subtitles
      ? [...rest, {
        id,
        kind: library ? "library" : "series",
        title: library?.name ?? series?.title ?? "",
        ...change,
      }]
      : rest;
    return { status: 204 };
  }
  if (path === "/v1/upcoming") return { body: c.upcoming ?? { coming: [], missing: [] } };
  if (path === "/v1/upcoming/calendar") {
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    return { body: { episodes: calendar(c, from, to), truncated: false } };
  }
  if (path !== "/v1/browse" && path !== "/v1/browse/resolve") return undefined;
  if (c.status) return no(c.status, c.status === 401 ? "invalid_session" : "server_error");
  const page = blank();
  if (path === "/v1/browse/resolve") {
    const ids = (JSON.parse(r.body ?? "{}") as { ids?: string[] }).ids ?? [];
    if (ids.length > 100) return no(400, "invalid_input");
    page.shelves.results = ids;
  } else {
    const q = url.searchParams;
    const view = q.get("view") ?? "home";
    const library = q.get("library_id");
    if (library && !c.libraries.some((l) => l.id === library)) return no(404, "not_found");
    if (view === "facets") {
      const values = facets(c, q);
      return values ? { body: values, delay: c.delay } : no(400, "invalid_input");
    }
    const section = q.get("section");
    const ok = view === "home"
      ? section ? sectionPage(page, homeRows(c), q) : (home(c, page), true)
      : view === "detail"
      ? detail(c, page, q)
      : view === "dashboard"
      ? dashboard(c, page, q)
      : view === "search"
      ? search(c, page, q)
      : view === "music"
      ? music(c, page, q)
      : results(c, page, view, q);
    if (!ok) {
      return no(view === "detail" ? 404 : 400, view === "detail" ? "not_found" : "invalid_input");
    }
  }
  if (c.countTakes != null && url.searchParams.get("view") === "library") {
    if (url.searchParams.get("part") === "totals") {
      page.shelves.results = [];
      return { body: page, delay: c.countTakes };
    }
    if (url.searchParams.get("later") === "true" && page.next_offset != null) {
      Object.assign(page, { total: null, letters: [], options: null, totals_pending: true });
    }
  }
  hydrate(c, page);
  return { body: page, delay: c.delay };
}

/** `open()`'s `network` option for a signed-in server with this catalog; `other` answers anything else. */
export function browseNetwork(
  c: Catalog,
  other?: (r: Request) => { status?: number; body?: unknown } | undefined,
) {
  const route = (r: Request) =>
    browseAnswer(c, r) ?? other?.(r) ?? { status: 404, body: { code: "not_found" } };
  return Object.fromEntries(
    ["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => [m + " " + origin + "/*", route]),
  );
}
