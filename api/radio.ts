// The signed-in account's internet radio stations: GET, POST /v1/radio,
// PUT /v1/radio/{id}/favorite and DELETE /v1/radio/{id}. A station's stream
// is a public HTTPS address the player opens directly, without the session.
// The list lives here for the session; favorites also show in the store's
// `favorites`, which the playbar's heart reads.
import { batch, computed, signal, untracked } from "nsh";
import { later, said, t } from "../i18n";
import {
  type ApiError,
  describe,
  failure,
  onLibraryChange,
  request,
  type Schema,
  sessionVersion,
} from "./client";
import { usualCountry } from "./countries";
import type { Station } from "../model";
import { favorites } from "../store";

export type RadioStation = Schema["RadioStation"];
export type NewStation = Schema["StationInput"];

const reasons: Record<string, string> = {
  invalid_source_url: later(
    "The server did not accept this address. Use a public address (HTTP 400).",
  ),
  source_limit: later(
    "You reached the limit of 128 stations or 64 podcasts. Remove one first (HTTP 409).",
  ),
  invalid_feed: later(
    "This address is not an RSS or Atom podcast feed the server can read (HTTP 422).",
  ),
  feed_too_large: later(
    "The feed is larger than 32 MiB, so the server stopped reading it (HTTP 422).",
  ),
  feed_unavailable: later("The server could not download the feed. Check the address (HTTP 502)."),
  feed_timeout: later(
    "The feed took longer than eight seconds to answer. Try again later (HTTP 504).",
  ),
  feed_rate_limited: later(
    "The server reads one feed every ten seconds per account. Try again in a moment (HTTP 429).",
  ),
  feed_import_busy: later("The server is reading other feeds. Try again in a moment (HTTP 429)."),
  directory_unavailable: later(
    "The public directory did not answer. Try again in a moment (HTTP 502).",
  ),
  feed_recently_fetched: later(
    "This show was checked less than a minute ago. Try again in a minute (HTTP 429).",
  ),
};
/** A failure of a radio or podcast request in words. */
export const listenProblem = (e: unknown) => said(reasons[failure(e).code]) ?? describe(e);

/**
 * Why the server would refuse `text` as a public address, or "". A feed needs
 * https on port 443; a station's `stream` may also be http, on any port.
 */
export function addressProblem(text: string, stream = false) {
  const url = text.trim();
  if (!url) return t("Enter the address.");
  const start = stream ? t("http:// or https://") : "https://";
  if (!(stream ? /^https?:\/\//i : /^https:\/\//i).test(url)) {
    return t("Use an address that starts with {start}.", { start });
  }
  const match = /^https?:\/\/([^/?#\s]+)([^#\s]*)$/i.exec(url);
  if (!match || match[1].includes("@") || url.length > 2048) {
    return t("Check the address. It must be a public {start} address.", { start });
  }
  const port = /:(\d+)$/.exec(match[1])?.[1];
  if (!stream && port && port !== "443") {
    return t("Use the standard HTTPS port. The server opens only port 443.");
  }
  return "";
}

const records = signal<RadioStation[]>([]);
const state = signal<{ session: number; loading: boolean; loaded: boolean; error?: ApiError }>({
  session: -1,
  loading: false,
  loaded: false,
});

const host = (url: string) => /^https?:\/\/([^/:?#]+)/i.exec(url)?.[1] ?? "";
/** The station as the shared screens show it. Server stations have no playlist. */
function stationModel(s: RadioStation): Station {
  return {
    id: s.id,
    title: s.title,
    genre: s.genre?.trim() ?? "",
    cover: s.image_url ?? "",
    country: s.country ? usualCountry(s.country) : undefined,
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
  country: s.country ? usualCountry(s.country, s.country_code) : undefined,
  language: s.language ?? undefined,
  cover: s.image_url ?? "",
  now: host(s.stream_url),
  stream: s.stream_url,
  codec: s.codec ?? undefined,
  bitrate: s.bitrate_kbps ?? undefined,
  website: s.homepage ?? undefined,
  directory: s.stationuuid ?? undefined,
});
const plays = signal<Schema["RadioPlay"][]>([]);
/** The plays without a station's earlier ones. The directory can give a station's stream
 * another address from one day to the next. */
export const eachOnce = (list: Schema["RadioPlay"][]) =>
  list.filter((p, i) =>
    list.findIndex((q) =>
      q.stream_url === p.stream_url || !!p.station_uuid && q.station_uuid === p.station_uuid
    ) === i
  );
/** The stations that the account played most recently, newest first. */
export const recentStations = computed(() =>
  eachOnce(plays()).map((p): Station => {
    const saved = records().find((s) => s.stream_url === p.stream_url);
    return saved ? stationModel(saved) : {
      id: "directory:" + p.stream_url,
      title: p.title,
      genre: "",
      cover: p.image_url ?? "",
      now: host(p.stream_url),
      stream: p.stream_url,
      directory: p.station_uuid ?? undefined,
    };
  })
);
async function loadPlays() {
  const session = untracked(sessionVersion);
  try {
    const list = await request("GET", "/v1/radio/plays", { query: { limit: 50 } });
    if (session !== untracked(sessionVersion)) return;
    // A station that started meanwhile stays first.
    const now = untracked(plays);
    plays.set([...now, ...list.filter((p) => !now.some((n) => n.stream_url === p.stream_url))]);
  } catch {
    // Without the list, its row stays hidden. The stations show their own problem.
  }
}
/** Keeps a station that started to play as the account's most recent one. */
export function notePlay(s: Station) {
  if (!s.stream) return;
  const play = {
    title: s.title,
    stream_url: s.stream,
    image_url: s.cover ? String(s.cover) : undefined,
    station_id: untracked(() => savedStation(s))?.id,
    station_uuid: s.directory,
  };
  plays.update((list) => [
    { ...play, played_at: new Date().toISOString() },
    ...list.filter((p) => p.stream_url !== s.stream),
  ]);
  void request("POST", "/v1/radio/plays", { body: play }).catch(() => {
    // The station plays on. It stays in this session's list.
  });
}
export const radioBrowse = signal<Schema["RadioBrowse"] | undefined>();
export const stationAction = (id: string) => radioBrowse()?.actions.find((a) => a.id === id);
export const serverStations = computed(() => records().map(stationModel));
export const stationRecord = (id: string) => untracked(records).find((s) => s.id === id);
/** The account's record of a station, also when `s` comes from the public directory (reactive). */
export const savedStation = (s: Station) =>
  records().find((r) => r.id === s.id || r.stream_url === s.stream);
export const isFavoriteStation = (s: Station) => !!savedStation(s)?.favorite;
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
  plays.set([]);
  records.set([]);
  state.set({ session: -1, loading: false, loaded: false });
});

/** Loads the list once per session. */
export function ensureStations() {
  const s = untracked(radioStatus);
  if (!s.loaded && !s.loading && !s.error) {
    void loadStations();
    void loadPlays();
  }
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
