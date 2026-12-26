// The public directories behind Discover: GET /v1/radio/directory, its
// countries and GET /v1/podcasts/directory. The server asks the directory, so
// this client sends its search to no one else. The last search stays for the
// session, and going back to the page shows it again.
import { country, later, systemTag } from "../i18n";
import { batch, computed, signal, untracked } from "nsh";
import { type ApiError, failure, onLibraryChange, request, type Schema } from "./client";
import { usualCountry } from "./countries";

export type DirectoryStation = Schema["DirectoryStation"];
export type DirectoryPodcast = Schema["DirectoryPodcast"];
export type DirectoryCountry = Schema["DirectoryCountry"];
export type StationGroup = Schema["RadioGroup"];
export type StationOrder = Schema["StationOrder"];
/** What a list of stations from the sidebar holds. */
export type StationFacet = "country" | "tag" | "language";
export type PodcastCategory = Schema["PodcastCategory"];

/** The tags of the largest groups in the radio directory. */
export const stationTags = [
  "Pop",
  "Rock",
  "News",
  "Jazz",
  "Classical",
  "Electronic",
  "Dance",
  "Oldies",
  "80s",
  "90s",
  "Hip hop",
  "Country",
  "Ambient",
  "Chillout",
  "Metal",
  "Blues",
  "Soul",
  "Reggae",
  "Folk",
  "Latin",
  "Talk",
  "Sports",
  "Christmas",
];
export const podcastCategories: { id: PodcastCategory; label: string }[] = [
  { id: "news", label: later("News") },
  { id: "true_crime", label: later("True crime") },
  { id: "comedy", label: later("Comedy") },
  { id: "history", label: later("History", "a subject of podcasts") },
  { id: "society", label: later("Society") },
  { id: "science", label: later("Science") },
  { id: "technology", label: later("Technology") },
  { id: "business", label: later("Business") },
  { id: "music", label: later("Music") },
  { id: "tv_and_film", label: later("TV and film") },
  { id: "arts", label: later("Arts") },
  { id: "sports", label: later("Sports") },
  { id: "health", label: later("Health") },
  { id: "education", label: later("Education") },
  { id: "fiction", label: later("Fiction") },
  { id: "kids", label: later("Kids") },
  { id: "leisure", label: later("Leisure") },
  { id: "religion", label: later("Religion") },
];

/** The country of this device's region, such as "DK", or "" when it names none. */
export const homeCountry = computed(() =>
  /^[a-z]{2,3}(?:-[a-z]{4})?-([a-z]{2})(?![a-z0-9])/i.exec(systemTag())?.[1].toUpperCase() ?? ""
);

/**
 * One search the server answers in pages: its results, the next page, and typing that
 * waits before it asks.
 */
export function search<Q extends { q: string }, T>(
  first: Q,
  keyOf: (item: T) => string,
  load: (query: Q, offset: number) => Promise<{ items: T[]; next?: number; total?: number }>,
) {
  const query = signal<Q>(first);
  const items = signal<T[]>([]);
  const next = signal<number | undefined>(undefined);
  const total = signal<number | undefined>(undefined);
  const loading = signal(false);
  const loaded = signal(false);
  const error = signal<ApiError | undefined>(undefined);
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Reads from `offset`; `want` reads on until that many rows are here again. */
  async function run(offset = 0, want = 0) {
    clearTimeout(timer);
    const mine = ++turn;
    batch(() => {
      loading.set(true);
      error.set(undefined);
    });
    try {
      let page = await load(untracked(query), offset);
      const rows = [...page.items];
      while (mine === turn && page.next !== undefined && rows.length < want) {
        page = await load(untracked(query), page.next);
        rows.push(...page.items);
      }
      if (mine !== turn) return;
      batch(() => {
        const old = offset ? untracked(items) : [];
        const seen = new Set(old.map(keyOf));
        items.set([...old, ...rows.filter((item) => !seen.has(keyOf(item)))]);
        next.set(page.next);
        total.set(page.total);
        loaded.set(true);
        loading.set(false);
      });
    } catch (e) {
      if (mine !== turn) return;
      batch(() => {
        error.set(failure(e));
        loading.set(false);
      });
    }
  }
  return {
    query,
    items,
    total,
    loading,
    loaded,
    error,
    more: () => {
      const offset = untracked(next);
      if (offset !== undefined && !untracked(loading)) void run(offset);
    },
    hasMore: () => next() !== undefined,
    /** Loads the first page unless an answer or a failure is already shown. */
    ensure: () => {
      if (!untracked(loaded) && !untracked(loading) && !untracked(error)) void run();
    },
    retry: () => void run(untracked(items).length ? untracked(next) : 0),
    /** Changes the search. Typing waits for a pause. */
    set: (change: Partial<Q>, typed = false) => {
      query.set({ ...untracked(query), ...change });
      clearTimeout(timer);
      turn++;
      loading.set(true);
      if (typed) timer = setTimeout(() => void run(), 400);
      else void run();
    },
    submit: () => void run(),
    /** Reads the loaded pages again, so that a list keeps its length and its place. */
    reload: () => void run(0, untracked(items).length),
    reset: () => {
      clearTimeout(timer);
      turn++;
      batch(() => {
        query.set(first);
        items.set([]);
        next.set(undefined);
        total.set(undefined);
        loading.set(false);
        loaded.set(false);
        error.set(undefined);
      });
    },
  };
}

const stations = (preset: { tag?: string; country?: string; language?: string }) =>
  search(
    {
      q: "",
      tag: "",
      country: "",
      language: "",
      order: "popular" as StationOrder,
      ...preset,
    },
    (s: DirectoryStation) => s.id,
    async (query, offset) => {
      const page = await request("GET", "/v1/radio/directory", {
        query: {
          offset,
          ...(query.q.trim() ? { q: query.q.trim() } : {}),
          ...(query.tag ? { tag: query.tag } : {}),
          ...(query.country ? { country: query.country } : {}),
          ...(query.language ? { language: query.language } : {}),
          ...(query.order !== "popular" ? { order: query.order } : {}),
        },
      });
      return { items: page.items, next: page.next_offset ?? undefined, total: page.total };
    },
  );
export const stationSearch = stations({});

// Each list from the sidebar keeps its page, so going back shows it at the same place.
const stationPages = new Map<string, ReturnType<typeof stations>>();
export function stationList(by: StationFacet, value: string) {
  const key = by + ":" + value;
  let made = stationPages.get(key);
  if (!made) stationPages.set(key, made = stations({ [by]: value }));
  return made;
}
const showSearch = (category: PodcastCategory | "") =>
  search(
    { q: "", category, country: "" },
    (s: DirectoryPodcast) => s.feed_url,
    async (query) => {
      const country = query.country || untracked(homeCountry);
      return {
        items: await request("GET", "/v1/podcasts/directory", {
          query: {
            ...(country ? { country } : {}),
            ...(query.q.trim()
              ? { q: query.q.trim() }
              : query.category
              ? { category: query.category }
              : {}),
          },
        }),
      };
    },
  );
/** `country` is "" for the device's own country. */
export const podcastSearch = showSearch("");

// Each category's page keeps its chart, so going back shows it at the same place.
const categories = new Map<PodcastCategory, ReturnType<typeof showSearch>>();
export function categoryShows(category: PodcastCategory) {
  let made = categories.get(category);
  if (!made) categories.set(category, made = showSearch(category));
  return made;
}

/** A fixed list of a directory for a start page, read once per session. */
function shelf<T>(load: () => Promise<T[]>) {
  const items = signal<T[]>([]);
  const state = signal<"new" | "loading" | "loaded" | "failed">("new");
  let turn = 0;
  async function run() {
    const mine = ++turn;
    state.set("loading");
    try {
      const rows = await load();
      if (mine !== turn) return;
      batch(() => {
        items.set(rows);
        state.set("loaded");
      });
    } catch {
      if (mine === turn) state.set("failed");
    }
  }
  return {
    items,
    state,
    /** Reads the list unless it is here or on its way. A failed list is read again. */
    ensure: () => {
      const now = untracked(state);
      if (now === "new" || now === "failed") void run();
    },
    reset: () => {
      turn++;
      batch(() => {
        items.set([]);
        state.set("new");
      });
    },
  };
}
export const radioGenres = shelf<StationGroup>(() => request("GET", "/v1/radio/directory/genres"));
export const radioLanguages = shelf<StationGroup>(() =>
  request("GET", "/v1/radio/directory/languages")
);
const shelfSize = 24;
/** The most played stations of the device's country. Empty without a country. */
export const nearbyStations = shelf<DirectoryStation>(async () => {
  const country = untracked(homeCountry);
  if (!country) return [];
  const page = await request("GET", "/v1/radio/directory", { query: { offset: 0, country } });
  return page.items.slice(0, shelfSize);
});
/** The most played stations of the world. */
export const popularStations = shelf<DirectoryStation>(async () => {
  const page = await request("GET", "/v1/radio/directory", { query: { offset: 0 } });
  return page.items.slice(0, shelfSize);
});
/** The podcast chart of the device's country. */
export const popularShows = shelf<DirectoryPodcast>(async () => {
  const country = untracked(homeCountry);
  const rows = await request("GET", "/v1/podcasts/directory", {
    query: country ? { country } : {},
  });
  return rows.slice(0, shelfSize);
});

/** A show and a page of its episodes, read from its feed without saving it. */
export const readFeed = (feed_url: string, offset = 0) =>
  request("GET", "/v1/podcasts/preview", {
    query: { feed_url, limit: 100, offset },
    timeout: 20_000,
  });

export const radioCountries = signal<DirectoryCountry[]>([]);
const countryCodes = computed(() => new Map(radioCountries().map((c) => [c.name, c.code])));
/** The country in the language on the screen. A station names it in English. */
export const shownCountry = (name: string, code = countryCodes().get(name)) =>
  code ? country(code, name) : name;
let countriesAsked = false;
export async function ensureCountries() {
  if (countriesAsked) return;
  countriesAsked = true;
  try {
    const list = await request("GET", "/v1/radio/directory/countries");
    radioCountries.set(list.map((c) => ({ ...c, name: usualCountry(c.name, c.code) })));
  } catch {
    // The list only narrows a search. The next visit asks again.
    countriesAsked = false;
  }
}

onLibraryChange(() => {
  countriesAsked = false;
  radioCountries.set([]);
  stationSearch.reset();
  podcastSearch.reset();
  for (const page of categories.values()) page.reset();
  for (const page of stationPages.values()) page.reset();
  radioGenres.reset();
  radioLanguages.reset();
  nearbyStations.reset();
  popularStations.reset();
  popularShows.reset();
});
