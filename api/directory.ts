// The public directories behind Discover: GET /v1/radio/directory, its
// countries and GET /v1/podcasts/directory. The server asks the directory, so
// this client sends its search to no one else. The last search stays for the
// session, and going back to the page shows it again.
import { batch, signal, untracked } from "nsh";
import { type ApiError, failure, onLibraryChange, request, type Schema } from "./client";

export type DirectoryStation = Schema["DirectoryStation"];
export type DirectoryPodcast = Schema["DirectoryPodcast"];
export type DirectoryCountry = Schema["DirectoryCountry"];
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
  { id: "news", label: "News" },
  { id: "true_crime", label: "True crime" },
  { id: "comedy", label: "Comedy" },
  { id: "history", label: "History" },
  { id: "society", label: "Society" },
  { id: "science", label: "Science" },
  { id: "technology", label: "Technology" },
  { id: "business", label: "Business" },
  { id: "music", label: "Music" },
  { id: "tv_and_film", label: "TV and film" },
  { id: "arts", label: "Arts" },
  { id: "sports", label: "Sports" },
  { id: "health", label: "Health" },
  { id: "education", label: "Education" },
  { id: "fiction", label: "Fiction" },
  { id: "kids", label: "Kids" },
  { id: "leisure", label: "Leisure" },
  { id: "religion", label: "Religion" },
];

/** One directory's search: its results, the next page, and typing that waits before it asks. */
function search<Q extends { q: string }, T>(
  first: Q,
  keyOf: (item: T) => string,
  load: (query: Q, offset: number) => Promise<{ items: T[]; next?: number }>,
) {
  const query = signal<Q>(first);
  const items = signal<T[]>([]);
  const next = signal<number | undefined>(undefined);
  const loading = signal(false);
  const loaded = signal(false);
  const error = signal<ApiError | undefined>(undefined);
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function run(offset = 0) {
    clearTimeout(timer);
    const mine = ++turn;
    batch(() => {
      loading.set(true);
      error.set(undefined);
    });
    try {
      const page = await load(untracked(query), offset);
      if (mine !== turn) return;
      batch(() => {
        const old = offset ? untracked(items) : [];
        const seen = new Set(old.map(keyOf));
        items.set([...old, ...page.items.filter((item) => !seen.has(keyOf(item)))]);
        next.set(page.next);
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
    reset: () => {
      clearTimeout(timer);
      turn++;
      batch(() => {
        query.set(first);
        items.set([]);
        next.set(undefined);
        loading.set(false);
        loaded.set(false);
        error.set(undefined);
      });
    },
  };
}

export const stationSearch = search(
  { q: "", tag: "", country: "" },
  (s: DirectoryStation) => s.stream_url,
  async (query, offset) => {
    const page = await request("GET", "/v1/radio/directory", {
      query: {
        offset,
        ...(query.q.trim() ? { q: query.q.trim() } : {}),
        ...(query.tag ? { tag: query.tag.toLowerCase() } : {}),
        ...(query.country ? { country: query.country } : {}),
      },
    });
    return { items: page.items, next: page.next_offset ?? undefined };
  },
);
export const podcastSearch = search(
  { q: "", category: "" as PodcastCategory | "" },
  (s: DirectoryPodcast) => s.feed_url,
  async (query) => ({
    items: await request("GET", "/v1/podcasts/directory", {
      query: query.q.trim()
        ? { q: query.q.trim() }
        : query.category
        ? { category: query.category }
        : {},
    }),
  }),
);

export const radioCountries = signal<DirectoryCountry[]>([]);
let countriesAsked = false;
export async function ensureCountries() {
  if (countriesAsked) return;
  countriesAsked = true;
  try {
    radioCountries.set(await request("GET", "/v1/radio/directory/countries"));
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
});
