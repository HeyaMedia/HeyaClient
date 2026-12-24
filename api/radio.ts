// The signed-in account's internet radio stations: GET, POST /v1/radio,
// PUT /v1/radio/{id}/favorite and DELETE /v1/radio/{id}. A station's stream
// is a public HTTPS address the player opens directly, without the session.
// The list lives here for the session; favorites also show in the store's
// `favorites`, which the playbar's heart reads.
import { batch, computed, signal, untracked } from "nsh";
import {
  type ApiError,
  describe,
  failure,
  fixtures,
  onLibraryChange,
  request,
  type Schema,
  sessionVersion,
} from "./client";
import type { Station } from "../model";
import { favorites, toggleFavorite, tuneIn } from "../store";

export type RadioStation = Schema["RadioStation"];
export type NewStation = Schema["StationInput"];

const reasons: Record<string, string> = {
  invalid_source_url:
    "The server did not accept this address. Use a public https:// address on port 443 (HTTP 400).",
  source_limit:
    "You reached the limit of 128 stations or 64 podcasts. Remove one first (HTTP 409).",
  invalid_feed: "This address is not an RSS or Atom podcast feed the server can read (HTTP 422).",
  feed_too_large: "The feed is larger than 2 MiB, so the server stopped reading it (HTTP 422).",
  feed_unavailable: "The server could not download the feed. Check the address (HTTP 502).",
  feed_timeout: "The feed took longer than eight seconds to answer. Try again later (HTTP 504).",
  feed_rate_limited:
    "The server reads one feed every ten seconds per account. Try again in a moment (HTTP 429).",
  feed_import_busy: "The server is reading other feeds. Try again in a moment (HTTP 429).",
  directory_unavailable: "The public directory did not answer. Try again in a moment (HTTP 502).",
  feed_recently_fetched:
    "This show was checked less than a minute ago. Try again in a minute (HTTP 429).",
};
/** A failure of a radio or podcast request in words. */
export const listenProblem = (e: unknown) => reasons[failure(e).code] ?? describe(e);

/** Why the server would refuse `text` as a public stream or feed address, or "". */
export function addressProblem(text: string) {
  const url = text.trim();
  if (!url) return "Enter the address.";
  if (!/^https:\/\//i.test(url)) return "Use an address that starts with https://.";
  const match = /^https:\/\/([^/?#\s]+)([^#\s]*)$/i.exec(url);
  if (!match || match[1].includes("@") || url.length > 2048) {
    return "Check the address. It must be a public https:// address.";
  }
  const port = /:(\d+)$/.exec(match[1])?.[1];
  if (port && port !== "443") return "Use the standard HTTPS port. The server opens only port 443.";
  return "";
}

const records = signal<RadioStation[]>([]);
const state = signal<{ session: number; loading: boolean; loaded: boolean; error?: ApiError }>({
  session: -1,
  loading: false,
  loaded: false,
});

const host = (url: string) => /^https:\/\/([^/:?#]+)/i.exec(url)?.[1] ?? "";
/** The station as the shared screens show it. Server stations have no playlist. */
export function stationModel(s: RadioStation): Station {
  return {
    id: s.id,
    title: s.title,
    genre: s.genre?.trim() ?? "",
    cover: s.image_url ?? "",
    country: s.country ?? undefined,
    now: s.description?.trim().split("\n")[0] || host(s.stream_url),
    description: s.description?.trim() || undefined,
    stream: s.stream_url,
  };
}
/** A station of the public directory as the player and the station page show it. */
export const directoryStation = (s: Schema["DirectoryStation"]): Station => ({
  id: "directory:" + s.stream_url,
  title: s.title,
  genre: s.genre ?? "",
  country: s.country ?? undefined,
  language: s.language ?? undefined,
  cover: s.image_url ?? "",
  now: host(s.stream_url),
  stream: s.stream_url,
  codec: s.codec ?? undefined,
  bitrate: s.bitrate_kbps ?? undefined,
  directory: s.stationuuid ?? undefined,
});
// Directory stations played this session. "Recently played" lists only IDs.
const tried = new Map<string, Station>();
export const triedStation = (id: string) => tried.get(id);
export function tryStation(s: Station) {
  if (s.id.startsWith("directory:")) tried.set(s.id, s);
  tuneIn(s);
}
export const radioBrowse = signal<Schema["RadioBrowse"] | undefined>();
export const stationAction = (id: string) => radioBrowse()?.actions.find((a) => a.id === id);
export const serverStations = computed(() => records().map(stationModel));
export const stationRecord = (id: string) => untracked(records).find((s) => s.id === id);
/** The account's record of a station, also when `s` comes from the public directory (reactive). */
export const savedStation = (s: Station) =>
  records().find((r) => r.id === s.id || r.stream_url === s.stream);
export const isFavoriteStation = (s: Station) =>
  fixtures() ? favorites().includes(s.id) : !!savedStation(s)?.favorite;
/** Loading, loaded and the last failure of the station list for this session. */
export const radioStatus = computed(() => {
  const s = state();
  return s.session === sessionVersion()
    ? s
    : { session: sessionVersion(), loading: false, loaded: false };
});

function show(list: RadioStation[]) {
  batch(() => {
    records.set(list);
    favorites.set(list.filter((s) => s.favorite).map((s) => s.id));
  });
}

// The account holds at most 128 stations, or two pages. A refresh supersedes a stale read.
let stationRead = 0;
export async function loadStations(refresh = false) {
  const session = untracked(sessionVersion);
  if (!refresh && untracked(state).session === session && untracked(state).loading) return;
  const read = ++stationRead;
  if (untracked(state).session !== session) show([]);
  state.set({ ...untracked(radioStatus), session, loading: true, error: undefined });
  try {
    const first = await request("GET", "/v1/radio", {
      query: { limit: 100, offset: 0, browse: true },
    });
    if (session !== untracked(sessionVersion) || read !== stationRead) return;
    const second = first.next_offset == null ? undefined : await request("GET", "/v1/radio", {
      query: { limit: 100, offset: first.next_offset },
    });
    if (session !== untracked(sessionVersion) || read !== stationRead) return;
    const all = new Map([...first.items, ...(second?.items ?? [])].map((s) => [s.id, s]));
    batch(() => {
      radioBrowse.set(first.radio ?? undefined);
      show([...all.values()]);
      state.set({ session, loading: false, loaded: true });
    });
  } catch (e) {
    if (session === untracked(sessionVersion) && read === stationRead) {
      state.set({ session, loading: false, loaded: untracked(state).loaded, error: failure(e) });
    }
  }
}
onLibraryChange(() => {
  stationRead++;
  radioBrowse.set(undefined);
  tried.clear();
  records.set([]);
  state.set({ session: -1, loading: false, loaded: false });
});

/** Loads the list once per session. */
export function ensureStations() {
  const s = untracked(radioStatus);
  if (!s.loaded && !s.loading && !s.error) void loadStations();
}

/** Adds a station (POST /v1/radio) and shows it in the list. */
export async function addStation(station: NewStation) {
  const session = untracked(sessionVersion);
  const made = await request("POST", "/v1/radio", { body: station });
  if (session === untracked(sessionVersion) && made?.id) {
    show([...untracked(records).filter((s) => s.id !== made.id), made]);
    void loadStations(true);
  }
  return made;
}

/** Saves a favorite (PUT /v1/radio/{id}/favorite). The list changes at once and returns on failure. */
export async function saveFavorite(id: string, favorite: boolean) {
  const session = untracked(sessionVersion);
  const old = untracked(records).find((s) => s.id === id);
  if (!old) return;
  const change = (on: boolean) => {
    batch(() => {
      records.update((list) => list.map((s) => (s.id === id ? { ...s, favorite: on } : s)));
      favorites.update((
        list,
      ) => (on ? [id, ...list.filter((i) => i !== id)] : list.filter((i) => i !== id)));
    });
  };
  change(favorite);
  try {
    await request("PUT", "/v1/radio/{id}/favorite", { path: { id }, body: { favorite } });
    if (session === untracked(sessionVersion)) void loadStations(true);
  } catch (e) {
    if (session === untracked(sessionVersion)) change(old.favorite);
    throw e;
  }
}

/** Saves a station from the public directory with its details. */
export const addDirectoryStation = (s: Station, favorite?: boolean) =>
  addStation({
    title: s.title,
    stream_url: s.stream ?? "",
    genre: s.genre || undefined,
    country: s.country,
    image_url: s.cover ? String(s.cover) : undefined,
    favorite,
  });

/** Adds or removes a favorite. A directory station is saved first. */
export async function setFavoriteStation(s: Station, favorite: boolean) {
  if (untracked(fixtures)) return toggleFavorite(s.id);
  const saved = untracked(() => savedStation(s));
  if (saved) await saveFavorite(saved.id, favorite);
  else if (favorite) await addDirectoryStation(s, true);
}

/** Removes a station (DELETE /v1/radio/{id}). The record comes back for an Undo. */
export async function removeStation(id: string) {
  const session = untracked(sessionVersion);
  const old = untracked(records).find((s) => s.id === id);
  await request("DELETE", "/v1/radio/{id}", { path: { id } });
  if (session === untracked(sessionVersion)) {
    show(untracked(records).filter((s) => s.id !== id));
    void loadStations(true);
  }
  return old;
}
/** Adds a removed station again with the same details. Its ID is new. */
export const restoreStation = (s: RadioStation) =>
  addStation({
    title: s.title,
    stream_url: s.stream_url,
    genre: s.genre ?? undefined,
    description: s.description ?? undefined,
    country: s.country ?? undefined,
    image_url: s.image_url ?? undefined,
    favorite: s.favorite,
  });
