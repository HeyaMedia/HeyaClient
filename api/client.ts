// The connection to a Heya server: its address and the session token from
// signing in.
//
// The token goes into authenticated request headers and the app's storage.
// Errors carry a kind, the HTTP status and the server's problem code, never
// the request headers, so a message or log line cannot reveal the token.
import { batch, computed, platform, signal, Storage, untracked, UrlScheme } from "nsh";
import { later, said, t } from "../i18n";
import type { components, paths } from "./openapi";
import { START_WITHIN } from "../starting";

export type Schema = components["schemas"];
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Route<M extends Method> = {
  [P in keyof paths]: paths[P][Lowercase<M>] extends object ? P : never;
}[keyof paths];
// Optional query fields from server-provided destinations can be null. Omit them on the wire.
type Query<Q> = { [K in keyof Q]: undefined extends Q[K] ? Q[K] | null : Q[K] };
type ParametersFor<P> = {
  [K in keyof P as K extends "query" | "path" ? K : never]: K extends "query" ? Query<P[K]> : P[K];
};
type Options<O> = O extends { parameters: infer Params } ?
    & ParametersFor<Params>
    & { timeout?: number; signal?: AbortSignal }
    & (O extends { requestBody: { content: { "application/json": infer Body } } } ? { body: Body }
      : { body?: never })
  : never;
type Arguments<O> = {} extends Options<O> ? [options?: Options<O>] : [options: Options<O>];
type Json<R> = R extends { content: { "application/json": infer Body } } ? Body : void;
type Result<O> = O extends { responses: infer R } ? Json<R[Extract<keyof R, 200 | 201 | 202 | 204>]>
  : never;

interface RequestOptions {
  path?: Record<string, string | number>;
  query?: object;
  body?: unknown;
  timeout?: number;
  /** Ends a request that nothing waits for, which frees its connection. */
  signal?: AbortSignal;
}

export function url(route: string, { path, query }: RequestOptions) {
  const resource = route.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = path?.[key];
    if (value == null) throw new ApiError("invalid", 0, "invalid_input");
    return encodeURIComponent(String(value));
  });
  const params = Object.entries(query ?? {})
    .filter(([, value]) => value != null && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return params.length ? resource + "?" + params.join("&") : resource;
}

/** Whether the saved server and session have been read. */
export const restored = signal(false);
const keys = {
  server: "heya.server",
  token: "heya.token",
  username: "heya.username",
  others: "heya.servers",
};

export type Failure =
  | "address"
  | "offline"
  | "timeout"
  | "unauthorized"
  | "forbidden"
  | "conflict"
  | "missing"
  | "invalid"
  | "busy"
  | "unavailable"
  | "server";

const messages: Record<string, string> = {
  wrong_password: later("The password is not right."),
  two_step_code_wrong: later(
    "This code is not right, or it was used already. Wait for the next one.",
  ),
  setup_ended: later("The setup took too long. Start it again."),
  username_taken: later("Another account has this name."),
  invalid_username: later("Use 1 to 100 characters, without a space at the start or the end."),
  address: later("Enter the server address, such as http://192.168.1.20:3070."),
  offline: later("The server does not answer. Check the address and that the server runs."),
  timeout: later("The server took too long to answer. Try again."),
  unauthorized: later(
    "The server rejected the session (HTTP 401). Sign in again in Settings › Server.",
  ),
  invalid_session: later(
    "The server rejected the session (HTTP 401). Sign in again in Settings › Server.",
  ),
  token_refused: later(
    "ListenBrainz does not accept that token. Copy it again from its settings page.",
  ),
  player_unreachable: later("That player is not connected any more."),
  forbidden: later("The server refused this request (HTTP 403)."),
  https_required: later(
    "This server only answers over https from outside your home. Use its https address.",
  ),
  admin_required: later(
    "The server refused this request (HTTP 403): this account is not a server administrator.",
  ),
  invalid_credentials: later(
    "Check your username and password or ask the administrator to check your access.",
  ),
  too_many_attempts: later(
    "There were too many wrong passwords. Wait a minute, then try again (HTTP 429).",
  ),
  wrong_code: later("The code is not right. Copy the newest one from the server log."),
  scan_active: later("A scan is running. Wait for it to finish or cancel it first."),
  episode_library_required: later("Choose a TV or anime library to compare episodes."),
  network_watch_unsupported: later(
    "A network share does not report changes. Enter the folder's path on the server first.",
  ),
  video_library_required: later("Choose a movie, TV or anime library to find intros and credits."),
  music_library_required: later("Choose a music library for audio analysis."),
  root_not_allowed: later("That folder is outside the approved library folders (HTTP 403)."),
  conflict: later(
    "The server changed in the meantime (HTTP 409). The list was refreshed. Try again.",
  ),
  room_changed: later("The party changed in the same moment. Look again, then try once more."),
  room_ended: later("This party is over, or you are not in it any more."),
  room_full: later("This party is full. 16 people can be in it."),
  queue_full: later("The party's queue is full. It holds 500 titles."),
  length_unknown: later("The server does not know yet how long this title is. Try again later."),
  in_another_room: later("You joined a party on another device at the same moment."),
  too_fast: later("That was a lot at once. Wait a moment, then try again."),
  party_link: later("This is not a link to a party. Copy the whole link again."),
  party_empty: later("Nothing plays in this party."),
  places_unreachable: later("The weather service does not answer. Try again later."),
  playlist_listen_only: later("You can listen to this playlist, but not change it."),
  playlist_not_yours: later("Only the owner of this playlist can add or remove people."),
  playlist_full: later("This playlist is full. It can be shared with 50 people."),
  already_exists: later("That name is already in use (HTTP 409)."),
  stream_limit: later(
    "This account already plays on as many devices as it may. Stop one of them first (HTTP 409).",
  ),
  quality_not_allowed: later(
    "This account may not play the file in this quality, and the server cannot make a smaller version. An administrator can change that (HTTP 403).",
  ),
  conversion_not_allowed: later(
    "This device cannot play the file as it is, and this account may not have it converted. An administrator can change that (HTTP 403).",
  ),
  download_not_allowed: later("This account may not keep files on a device (HTTP 403)."),
  edit_not_allowed: later("This account may not correct titles (HTTP 403)."),
  sign_in_required: later("Sign in again with your password to change this (HTTP 403)."),
  activity_not_allowed: later("This account may not see what others play (HTTP 403)."),
  age_excludes_editing: later(
    "An account with an age limit cannot correct titles, because an editor sees every title (HTTP 400).",
  ),
  admin_limit: later("An administrator cannot have limits (HTTP 400)."),
  clears_limits: later(
    "This account has streaming limits, and an administrator cannot have any (HTTP 409).",
  ),
  cannot_remove_own_admin_access: later(
    "One administrator who can sign in has to stay, and nobody can take their own role away (HTTP 409).",
  ),
  not_retryable: later("This item cannot be retried in its current state (HTTP 409)."),
  job_finalized: later("This job already finished (HTTP 409)."),
  run_schedule_again: later(
    "Maintenance jobs cannot be retried. Use Run now on the schedule instead (HTTP 409).",
  ),
  task_active: later("This task is already queued or running (HTTP 409)."),
  match_required: later("Choose a metadata match before refreshing this item."),
  invalid_candidate: later("This choice is out of date (HTTP 409). The candidates were refreshed."),
  enrichment_disabled: later(
    "Metadata lookups are off for this library (HTTP 409). Turn on Metadata in its settings.",
  ),
  missing: later("The server cannot find this record (HTTP 404). Someone may have removed it."),
  not_found: later("The server cannot find this record (HTTP 404). Someone may have removed it."),
  invalid: later("The server did not accept this input (HTTP 400)."),
  invalid_input: later("The server did not accept this input (HTTP 400)."),
  operation_expired: later(
    "The server could not confirm this edit. Check the result and try again.",
  ),
  stale_cursor: later("Your profile changed on the server. It was read again."),
  lyrics_pending: later("The lyrics services have not answered yet (HTTP 503)."),
  lyrics_unavailable: later("The lyrics services cannot be reached (HTTP 503)."),
  busy: later("The server is busy. Try again in a moment (HTTP 429)."),
  unavailable: later("The server cannot reach its database. Try again later (HTTP 503)."),
  conversion_failed: later("The server could not convert this file. Try another quality."),
  needs_conversion: later(
    "This device cannot play the file as it is. It has to be converted first.",
  ),
  not_a_track: later("This action is only for songs."),
  not_permitted: later("This account may not do that (HTTP 403)."),
  no_waveform: later("The server could not read the sound of this song."),
  no_sound: later("The server could not read the sound of this file."),
  too_many_items: later("That is too much at once. Choose fewer titles."),
  too_many_entries: later("This list is too long. Import it in smaller parts."),
  too_many: later("That is too much at once. Choose fewer."),
  invalid_language: later("The server does not know this language."),
  artwork_missing: later("There is no picture for this title."),
  invalid_lyrics: later("The server cannot read these lyrics. Check the times."),
  loves_off: later("Turn on loved songs for this service first."),
  metadata_unavailable: later(
    "The metadata service cannot be reached. Try again later (HTTP 503).",
  ),
  payload_too_large: later("This file is too large (HTTP 413)."),
  token_limit: later(
    "This account has 50 tokens, which is the most it can have. Remove one first.",
  ),
  event_limit: later("This account has too many open connections. Close Heya on another device."),
  not_the_host: later("Only the host of the party can do this."),
  web_unavailable: later("The server has no web page to show."),
  dry_run_first: later("Run the preview again first. The one you saw is out of date."),
  file_unavailable: later("This file cannot be read now. Check that its folder is there."),
  disks_do_not_answer: later(
    "The disks of this library do not answer. Heya tries again by itself. Try once more in a few minutes.",
  ),
  fix_over: later("This run is already over."),
  fix_running: later("Another run is still going. Wait for it to finish."),
  item_changed: later("This title changed in the meantime. Look at it again, then try once more."),
  match_busy_or_disabled: later(
    "A lookup is already running, or metadata is off for this library.",
  ),
  missing_lookup_evidence: later("There is not enough to search for. Choose a match by hand."),
  numbered_season_required: later("Only an episode with a season number can be looked up."),
  record_pending: later(
    "The metadata service is still preparing this record. Try again in a moment.",
  ),
  review_changed: later("This item changed in the meantime. The list was refreshed."),
  title_unchanged: later("This is already the title."),
  undo_taken: later("This change cannot be undone any more."),
  wrong_record_kind: later("This record is of another kind, such as a show for a movie."),
  changed_meanwhile: later(
    "Somebody changed this in the meantime. Look at it again, then try once more.",
  ),
  folder_failed: later("The server could not read this folder."),
  invalid_network: later("This is not a network address. Write it like 192.168.1.0/24."),
  job_held: later("This job waits because its queue is paused."),
  not_clearable: later("These jobs cannot be cleared."),
  reindex_running: later("The database is already rebuilding an index."),
  vacuum_running: later("The database is already cleaning up."),
  statistics_unavailable: later("The database does not keep these numbers."),
  service_unavailable: later(
    "The server cannot reach its files or its database. Try again later (HTTP 503).",
  ),
};

export class ApiError extends Error {
  constructor(
    readonly kind: Failure,
    readonly status: number,
    /** The server's problem code (`root_not_allowed`), or the kind. */
    readonly code: string,
    /** The problem body's other fields, such as a conflict's current state. */
    readonly detail: Record<string, unknown> = {},
  ) {
    super(
      said(messages[code]) ??
        said(messages[kind]) ??
        (status
          ? t("The server reported an error (HTTP {status}).", { status })
          : t("The server reported an error.")),
    );
    this.name = "ApiError";
  }
}
export const failure = (
  e: unknown,
): ApiError => (e instanceof ApiError ? e : new ApiError("server", 0, "server"));
export const describe = (e: unknown) => failure(e).message;
const passing: Failure[] = ["offline", "timeout", "busy", "unavailable"];
/** Whether the same request can succeed later, such as after a server restart. */
export const passes = (e: unknown) => passing.includes(failure(e).kind);

function kindOf(status: number): Failure {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "missing";
  if (status === 409) return "conflict";
  if (status === 408 || status === 504) return "timeout";
  if (status === 429) return "busy";
  if (status === 503) return "unavailable";
  if (status >= 400 && status < 500) return "invalid";
  return "server";
}

/** "http://host:3070" from what someone typed; a bare host gets http. */
export function normalize(address: string) {
  let text = address.trim();
  if (!text) throw new ApiError("address", 0, "address");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = "http://" + text;
  const match = /^(https?):\/\/([^/?#\s]+)(\/[^?#\s]*)?$/i.exec(text);
  if (!match || match[2].includes("@")) throw new ApiError("address", 0, "address");
  return (match[1].toLowerCase() + "://" + match[2] + (match[3] ?? "")).replace(/\/+$/, "");
}
/** A plain HTTP address outside this computer sends the password unencrypted. */
export function exposed(address: string) {
  return !/^https:/i.test(address) && !!hostOf(address) && !localOnly(address);
}
/** An address that only this computer can use, so another device needs a different one. */
export function localOnly(address: string) {
  const host = hostOf(address);
  return /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/.test(host);
}
function hostOf(address: string) {
  const rest = address.trim().replace(/^[a-z]+:\/\//i, "");
  if (rest === "::1") return rest;
  return (/^(\[[^\]]+\]|[^:/]+)/.exec(rest)?.[1] ?? "").toLowerCase();
}

/** The last server address, as somebody typed it. What this device keeps is filed under it. */
export const server = signal("");
/** Another address of the same server, while it is in use. */
const proven = signal("");
/** Where requests go: `server`, or an address that api/way.ts proved to be the same server. */
export const way = computed(() => proven() || server());
const token = signal("");
// Playback and navigation can outlive a login even when the server address stays the same.
export const sessionVersion = signal(0);
const listeners = new Set<(keepSettings: boolean) => void>();
const signOutListeners = new Set<(staying: boolean) => Promise<void>>();
/** Runs while the session still works. `staying`: only the server in use changes, and the session goes on. */
export function beforeSignOut(listener: (staying: boolean) => Promise<void>) {
  signOutListeners.add(listener);
  return () => {
    signOutListeners.delete(listener);
  };
}
export function onLibraryChange(listener: (keepSettings: boolean) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function changed(keepSettings: boolean) {
  for (const listener of listeners) listener(keepSettings);
}
function setToken(value: string) {
  if (value !== untracked(token)) {
    token.set(value);
    sessionVersion.update((v) => v + 1);
  }
}
/** Requests go to this address from now on. Only api/way.ts knows whether they may. */
export const setWay = (address: string) => proven.set(address);
/** Requests go to the typed address again, unless they do so already. */
export function dropWay(address: string) {
  if (untracked(proven) === address) proven.set("");
}
let stillProven = (_address: string): Promise<boolean> => Promise.resolve(false);
/** Sets who says whether an address that answered too late still leads to the server. */
export const askWay = (by: typeof stillProven) => void (stillProven = by);
/** Whether a request failed because of the way, which is then given up. */
async function gone(base: string, error: ApiError) {
  if (base === untracked(server)) return false;
  // An answer of the server, also a refusal, came through. A proxy answers 502 and 504 itself.
  if (!["offline", "timeout"].includes(error.kind) && error.status !== 502) return false;
  if (untracked(proven) !== base) return true;
  // A slow answer is no reason to go back.
  if (error.kind === "timeout" && await stillProven(base)) return false;
  dropWay(base);
  return true;
}
/**
 * Runs a request, and once more at the typed address when the way there is gone. `once`: it may
 * have arrived already and must not do so twice, so the next one goes to the typed address.
 */
async function through<T>(
  run: (base: string, second: boolean) => Promise<T>,
  { once, signal }: { once?: boolean; signal?: AbortSignal } = {},
): Promise<T> {
  const base = untracked(way);
  const [typed, secret] = [untracked(server), untracked(token)];
  try {
    return await run(base, false);
  } catch (e) {
    if (base === typed || signal?.aborted || !await gone(base, failure(e))) throw e;
    if (once || typed !== untracked(server) || secret !== untracked(token)) throw e;
    return await run(typed, true);
  }
}
/** The token must not follow a redirect of an address that nobody typed. */
const redirectOf = (base: string) => base === untracked(server) ? undefined : "error" as const;

/** The username used to sign in, shown beside the server. */
export const username = signal("");
type KeptServer = { address: string; username: string; token: string };
const kept = signal<KeptServer[]>([]);
/** The other servers this device is signed in to. Each one has its own session. */
export const otherServers = computed(() =>
  kept().filter((other) => other.address !== server() || !token()).map((other) => ({
    address: other.address,
    username: other.username,
  }))
);
async function keepServers(list: KeptServer[]) {
  kept.set(list);
  await (list.length
    ? Storage.setItem(keys.others, JSON.stringify(list))
    : Storage.removeItem(keys.others)).catch(() => {});
}
/** The kept servers with the one in use and without `address`, which comes into use. */
function serversBut(address: string) {
  const now = {
    address: untracked(server),
    username: untracked(username),
    token: untracked(token),
  };
  const list = untracked(kept).filter((other) =>
    other.address !== address && other.address !== now.address
  );
  return now.token && now.address !== address ? [...list, now] : list;
}
/** Hands the session to native code that asks the server itself. It must not keep or log it. */
export function withSession(use: (server: string, username: string, token: string) => boolean) {
  const [base, name, secret] = [untracked(server), untracked(username), untracked(token)];
  return !!base && !!secret && use(base, name, secret);
}
/**
 * `none`: no saved server address. `signedOut`: a server without a session.
 * `online` / `offline`: a session, and whether the server answered last.
 * `expired`: the server answered 401, so the session is gone.
 */
export type Link = "none" | "signedOut" | "online" | "offline" | "expired";
export const link = signal<Link>("none");
export const signedIn = computed(() => !!token());

/** Ends with the first of the two. */
function firstOf(...signals: AbortSignal[]) {
  const both = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) both.abort();
    else signal.addEventListener("abort", () => both.abort());
  }
  return both.signal;
}

async function send(
  base: string,
  method: Method,
  path: string,
  body: unknown,
  secret: string,
  // Loading has no limit: a slow answer is better than none.
  timeout = method === "GET" ? 0 : 15000,
  plain: boolean | "bytes" = false,
  signal?: AbortSignal,
  redirect?: "error",
): Promise<unknown> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const raw = body instanceof Blob;
  if (raw) headers["Content-Type"] = body.type || "application/octet-stream";
  else if (body !== undefined) headers["Content-Type"] = "application/json";
  if (secret) headers.Authorization = "Bearer " + secret;
  const limit = timeout ? AbortSignal.timeout(timeout) : undefined;
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers,
      body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
      redirect,
      signal: limit && signal ? firstOf(limit, signal) : limit ?? signal,
    });
  } catch (e) {
    const late = limit?.aborted || (e as { name?: string } | undefined)?.name === "TimeoutError";
    throw new ApiError(late ? "timeout" : "offline", 0, late ? "timeout" : "offline");
  }
  if (res.ok && plain === "bytes") {
    try {
      return new Uint8Array(await res.arrayBuffer());
    } catch {
      throw new ApiError("offline", 0, "offline");
    }
  }
  const text = await res.text().catch(() => "");
  if (res.ok) {
    if (plain) return text;
    if (!text && [201, 202, 204].includes(res.status)) return;
    try {
      return JSON.parse(text);
    } catch {
      // The server went away in the middle of its answer. The same request can succeed later.
      if (!text || /json/.test(res.headers.get("content-type") ?? "")) {
        throw new ApiError("offline", 0, "offline");
      }
      throw new ApiError("server", res.status, "server");
    }
  }
  let problem: unknown;
  try {
    problem = JSON.parse(text);
  } catch {
    // A proxy's HTML error page has no problem code.
  }
  throw refusal(res.status, problem);
}
/** The error for an answer that is not a success, with the code that its body names. */
export function refusal(status: number, problem: unknown) {
  const detail = problem && typeof problem === "object" && !Array.isArray(problem)
    ? problem as Record<string, unknown>
    : {};
  const code = typeof detail.code === "string" && /^[a-z_]{1,64}$/.test(detail.code)
    ? detail.code
    : "";
  const kind = kindOf(status);
  return new ApiError(kind, status, code || kind, detail);
}

type Reading = { path: string; answer: Promise<unknown> };
let readings: Reading[] | undefined;
/** Runs a read and says which addresses it asked, as far as it asked them at once. */
export function readingOf<T>(load: () => Promise<T>): { answer: Promise<T>; asked: Reading[] } {
  const outer = readings;
  const asked: Reading[] = readings = [];
  try {
    return { answer: load(), asked };
  } finally {
    readings = outer;
  }
}

/** Both runtimes can authenticate the upgrade through a WebSocket subprotocol. */
export function openEventSocket() {
  const base = untracked(way);
  const secret = untracked(token);
  if (!base || !secret) {
    throw new ApiError("unauthorized", 401, "unauthorized");
  }
  return new WebSocket(base.replace(/^http/, "ws") + "/v1/events/ws", [
    "heya.events.v1",
    "heya.bearer." + secret,
  ]);
}

/** The event stream is optional. Its failure must not mark normal requests offline. */
export async function openEventStream(signal: AbortSignal) {
  const base = untracked(way);
  const typed = untracked(server);
  const secret = untracked(token);
  const version = untracked(sessionVersion);
  if (!base || !secret) {
    throw new ApiError("unauthorized", 401, "unauthorized");
  }
  const events = getUrl("/v1/events", { query: { catalog: true } });
  const response = await fetch(base + events, {
    headers: { Accept: "text/event-stream", Authorization: "Bearer " + secret },
    redirect: "error",
    signal,
  }).catch(async (e) => {
    // The next connection takes the typed address.
    if (!signal.aborted) await gone(base, new ApiError("offline", 0, "offline"));
    throw e;
  });
  if (
    signal.aborted || version !== untracked(sessionVersion) || typed !== untracked(server) ||
    secret !== untracked(token)
  ) {
    throw new ApiError("unauthorized", 401, "invalid_session");
  }
  if (response.status === 401) void end("expired");
  if (
    !response.ok || !response.body ||
    !response.headers.get("content-type")?.startsWith("text/event-stream")
  ) {
    throw new ApiError("server", response.status, "events_unavailable");
  }
  return response.body.getReader();
}

// Library changes that someone asks for on this device show at once.
let edited = 0;
const edits = /^\/v1\/(?:admin\/|music\/tracks\/)/;
const ownWrites = new Set<(path: string) => void>();
/** Hears the address of each change that this device made. */
export const onOwnWrite = (listener: (path: string) => void) => void ownWrites.add(listener);
/** This device changed the library in the last few seconds. */
export const editedLately = () => Date.now() - edited < 20000;

/** Calls the signed-in server with the session token. A 401 ends the session on this device. */
export function request<M extends Method, P extends Route<M>>(
  method: M,
  route: P,
  ...args: Arguments<paths[P][Lowercase<M>]>
): Promise<Result<paths[P][Lowercase<M>]>>;
export function request(method: Method, route: string, options: RequestOptions = {}) {
  const notes = method === "GET" ? readings : undefined;
  const answer = ask(method, route, options);
  if (notes) {
    try {
      notes.push({ path: url(route, options), answer });
    } catch {
      // An address that is not complete: the request itself fails with it.
    }
  }
  return answer;
}
let carrier:
  | ((path: string, body: unknown) => Promise<{ status: number; value?: unknown } | undefined>)
  | undefined;
/** Sets what carries reports while it can. It answers undefined when it cannot. */
export const carryReports = (by: NonNullable<typeof carrier>) => void (carrier = by);
/** Like a PUT request, over the open connection when there is one. Only for what may arrive twice. */
export function report<P extends Route<"PUT">>(
  route: P,
  ...args: Arguments<paths[P]["put"]>
): Promise<Result<paths[P]["put"]>>;
export async function report(route: string, options: RequestOptions = {}) {
  const secret = untracked(token);
  const answer = secret ? await carrier?.(url(route, options), options.body) : undefined;
  if (untracked(token) !== secret) throw new ApiError("unauthorized", 401, "invalid_session");
  // A sign-in that ended is found the usual way.
  if (!answer || answer.status === 401) return await ask("PUT", route, options);
  if (answer.status >= 200 && answer.status < 300) return answer.value;
  throw refusal(answer.status, answer.value);
}
async function ask(method: Method, route: string, options: RequestOptions) {
  const secret = untracked(token);
  let last = untracked(way);
  if (!last || !secret) throw new ApiError("unauthorized", 401, "unauthorized");
  try {
    const path = url(route, options);
    const edit = method !== "GET" && edits.test(route);
    if (edit) edited = Date.now();
    const result = await through(async (base, second) => {
      last = base;
      try {
        return await send(
          base,
          method,
          path,
          options.body,
          secret,
          options.timeout ??
            (method === "POST" && route.startsWith("/v1/play") ? START_WITHIN : undefined),
          false,
          options.signal,
          redirectOf(base),
        );
      } catch (e) {
        // The first one arrived, and only its answer was lost.
        if (second && method === "DELETE" && failure(e).status === 404) return;
        throw e;
      }
    }, { once: method === "POST" || method === "PATCH", signal: options.signal });
    if (edit) edited = Date.now();
    if (method !== "GET") { for (const listener of [...ownWrites]) listener(path); }
    if (untracked(token) !== secret) throw new ApiError("unauthorized", 401, "invalid_session");
    if (untracked(token) === secret && untracked(link) !== "online") link.set("online");
    return result;
  } catch (e) {
    const error = failure(e);
    // A canceled request says nothing about the server.
    if (options.signal?.aborted) throw error;
    if (untracked(token) === secret) {
      if (error.kind === "offline" || error.kind === "timeout") {
        // The typed address was not asked yet, so nobody knows about the server.
        if (last === untracked(way)) link.set("offline");
      } else if (error.kind === "unauthorized") void end("expired");
      else if (untracked(link) !== "online") link.set("online");
    }
    throw error;
  }
}

/** Reads a file the server writes as text, such as an exported playlist. */
export async function requestText(path: string): Promise<string> {
  const secret = untracked(token);
  if (!untracked(way) || !secret) throw new ApiError("unauthorized", 401, "unauthorized");
  return await through((base) =>
    send(base, "GET", path, undefined, secret, undefined, true, undefined, redirectOf(base))
  ) as string;
}

/** Reads a file the server writes as bytes, such as the support file. */
export async function requestBytes(path: string): Promise<Uint8Array> {
  const secret = untracked(token);
  if (!untracked(way) || !secret) throw new ApiError("unauthorized", 401, "unauthorized");
  return await through((base) =>
    send(base, "GET", path, undefined, secret, undefined, "bytes", undefined, redirectOf(base))
  ) as Uint8Array;
}

/** A picture that the server has painted for this. Painting takes up to some minutes. */
export async function paint(path: string, body: unknown, signal: AbortSignal): Promise<Blob> {
  const secret = untracked(token);
  if (!untracked(way) || !secret) throw new ApiError("unauthorized", 401, "unauthorized");
  const bytes = await through(
    (base) => send(base, "POST", path, body, secret, 330000, "bytes", signal, redirectOf(base)),
    { once: true },
  ) as Uint8Array;
  const type = bytes[0] === 137 ? "image/png" : bytes[0] === 255 ? "image/jpeg" : "image/webp";
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type });
}

/** Sends a file as it is, such as a picture for a poster. */
export async function upload(path: string, file: Blob): Promise<unknown> {
  const secret = untracked(token);
  if (!untracked(way) || !secret) throw new ApiError("unauthorized", 401, "unauthorized");
  edited = Date.now();
  const answer = await through(
    (base) => send(base, "POST", path, file, secret, 120000, false, undefined, redirectOf(base)),
    { once: true },
  );
  edited = Date.now();
  return answer;
}

/** Ends the session on this device, because another server answers at the typed address. */
export const endForeign = () => end("expired");
async function end(state: "signedOut" | "expired") {
  batch(() => {
    setToken("");
    proven.set("");
    changed(true);
    link.set(untracked(server) ? state : "none");
  });
  await Storage.removeItem(keys.token).catch(() => {});
}

function isLogin(value: unknown): value is Schema["Login"] {
  return typeof value === "object" && value !== null && "token" in value &&
    typeof value.token === "string" && value.token.length > 0;
}

function readServers(text: string | null): KeptServer[] {
  try {
    const list: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(list)
      ? list.filter((other) =>
        [other?.address, other?.username, other?.token].every((v) => typeof v === "string" && v)
      )
      : [];
  } catch {
    return [];
  }
}

let restoring: Promise<void> | undefined;
/** Reads the saved server and session once. It sends nothing: the first panel that needs the server uses them. */
export function restore() {
  restoring ??= (async () => {
    const [base, secret, name, others] = await Promise.all([
      Storage.getItem(keys.server),
      Storage.getItem(keys.token),
      Storage.getItem(keys.username),
      Storage.getItem(keys.others),
    ]).catch(() => [null, null, null, null]);
    if (secret && !base) {
      await Storage.removeItem(keys.token).catch(() => {});
    }
    batch(() => {
      if (name) username.set(name);
      kept.set(readServers(others));
      // The server that serves the browser client is the one to sign in to.
      const page = platform.os === "web" ? UrlScheme.url() : null;
      const address = base ?? (page?.startsWith("http") ? new URL(page).origin : "");
      server.set(address);
      const saved = base ? secret ?? "" : "";
      setToken(saved);
      link.set(saved ? "online" : address ? "signedOut" : "none");
      restored.set(true);
    });
  })();
  return restoring;
}

/** Whether the server at this address has no account yet. */
export async function needsAdministrator(address: string) {
  const route = "/v1/setup" satisfies Route<"GET">;
  try {
    const state = await send(normalize(address), "GET", route, undefined, "", 5000);
    return (state as Partial<Schema["SetupState"]> | null)?.needed === true;
  } catch {
    return false;
  }
}

/** Creates the server's first account, with the code from its log. */
export async function createAdministrator(address: string, account: Schema["FirstAdministrator"]) {
  const route = "/v1/setup" satisfies Route<"POST">;
  await send(normalize(address), "POST", route, account, "");
}

/** The account has another name now. The session goes on. */
export async function renamed(name: string) {
  username.set(name);
  await Storage.setItem(keys.username, name).catch(() => {});
}

const signIns = new Set<(address: string) => Promise<void>>();
/** Runs after somebody signed in with a password, before the server comes into use. */
export const onSignIn = (listener: (address: string) => Promise<void>) =>
  void signIns.add(listener);
/** Signs in (POST /v1/sessions, with `code` for an account with two-step sign-in) and keeps the server and token for the next launch. Nothing changes when it fails. */
export async function signIn(address: string, name: string, password: string, code?: string) {
  const base = normalize(address);
  const route = "/v1/sessions" satisfies Route<"POST">;
  const credentials = {
    username: name,
    password,
    ...(code ? { code } : {}),
    client_name: platform.os === "web" ? t("Heya in the browser") : t("Heya Desktop"),
  } satisfies Options<paths[typeof route]["post"]>["body"];
  const login = await send(base, "POST", route, credentials, "");
  if (!isLogin(login)) {
    throw new ApiError("server", 200, "server");
  }
  for (const listener of signIns) await listener(base).catch(() => {});
  await use({ address: base, username: name, token: login.token });
}

/** Makes this the server in use. The one before it stays signed in and is kept beside it. */
async function use(next: KeptServer) {
  if (untracked(token)) {
    await Promise.allSettled([...signOutListeners].map((listener) => listener(true)));
  }
  const others = serversBut(next.address);
  batch(() => {
    kept.set(others);
    proven.set("");
    server.set(next.address);
    setToken(next.token);
    restored.set(true);
    username.set(next.username);
    changed(true);
    link.set("online");
  });
  await keepServers(others);
  await Promise.all([
    Storage.setItem(keys.server, next.address),
    Storage.setItem(keys.token, next.token),
    Storage.setItem(keys.username, next.username),
  ]).catch(() => {});
}

const sessionRoute = "/v1/sessions/current" satisfies Route<"GET"> & Route<"DELETE">;

/** Changes to another kept server. Nothing changes when it does not answer. */
export async function switchServer(address: string) {
  const next = untracked(kept).find((other) => other.address === address);
  if (!next) return;
  try {
    await send(next.address, "GET", sessionRoute, undefined, next.token, 8000);
  } catch (e) {
    const error = failure(e);
    if (error.kind === "unauthorized") {
      await keepServers(untracked(kept).filter((other) => other !== next));
    }
    // A server that answers with a fault of its own can still be looked at.
    if (["unauthorized", "offline", "timeout"].includes(error.kind)) throw error;
  }
  await use(next);
}

/** Ends the session on another kept server and forgets it. */
export async function removeServer(address: string) {
  const other = untracked(kept).find((one) => one.address === address);
  if (!other) return;
  await keepServers(untracked(kept).filter((one) => one !== other));
  await send(other.address, "DELETE", sessionRoute, undefined, other.token).catch(() => {});
}

/**
 * Ends the session on the server (DELETE /v1/sessions/current), then on this
 * device. Resolves false when the server did not confirm: the session then
 * stays valid there until it expires or an administrator revokes it.
 */
export async function signOut() {
  const version = untracked(sessionVersion);
  await Promise.allSettled([...signOutListeners].map((listener) => listener(false)));
  if (version !== untracked(sessionVersion)) return true;
  let confirmed = true;
  try {
    await request("DELETE", "/v1/sessions/current");
  } catch (e) {
    confirmed = failure(e).kind === "unauthorized";
  }
  if (version === untracked(sessionVersion) || !untracked(token)) await end("signedOut");
  return confirmed;
}

/** Removes the saved address. */
export async function forget() {
  if (untracked(token)) await signOut();
  batch(() => {
    server.set("");
    link.set("none");
  });
  await Storage.removeItem(keys.server).catch(() => {});
}

function getUrl<P extends Route<"GET">>(route: P, options: Options<paths[P]["get"]>) {
  return url(route, options);
}

export function readDocument(file: string, signal?: AbortSignal) {
  return readBinary(getUrl("/v1/files/{id}/content", { path: { id: file } }), signal);
}

export function readSeekFrame(file: string, at: number, signal: AbortSignal) {
  const path = getUrl("/v1/files/{id}/preview", { path: { id: file }, query: { at_ms: at } });
  return readBinary(path, signal);
}

export type SourceState = "ready" | "server" | "files";
/** Whether the server answers and can read this file, by its first byte. */
export async function sourceState(file: string): Promise<SourceState> {
  try {
    const path = getUrl("/v1/files/{id}/content", { path: { id: file } });
    await readBinary(path, AbortSignal.timeout(8000), { Range: "bytes=0-0" });
    return "ready";
  } catch (e) {
    // A body that stops arriving ends in the timeout, which is no answer either.
    if (!(e instanceof ApiError)) return "server";
    const { kind, status } = e;
    if (kind === "offline" || kind === "timeout" || status === 502) return "server";
    // Any other refusal is about the title, and a new stream names it.
    return status === 503 ? "files" : "ready";
  }
}

export function readArtwork(path: string, signal?: AbortSignal) {
  const file = /^\/v1\/files\/[a-f0-9-]{36}\/artwork(?:\?v=[a-z0-9]+)?$/;
  const item =
    /^\/v1\/items\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/artwork\/(?:poster|backdrop|logo|still|cover|portrait)\?w=[0-9]+(?:&v=[a-f0-9]{12}(?:&extra=[a-f0-9-]{36}|&pick=[a-f0-9]{12})?)?$/;
  const playlist = /^\/v1\/playlists\/[A-Za-z0-9_-]{1,128}\/cover\?w=[0-9]+&v=[a-f0-9]{12}$/;
  const missing =
    /^\/v1\/collections\/[A-Za-z0-9:%._-]{1,128}\/missing\/[0-9]+\/poster\?w=[0-9]+(?:&v=[a-f0-9]{12})?$/;
  const known =
    /^\/v1\/people\/[a-f0-9-]{36}\/known-for\/(?:movie|series)\/[0-9]+\/poster\?w=[0-9]+(?:&v=[a-f0-9]{12})?$/;
  const portrait = /^\/v1\/people\/[a-f0-9-]{36}\/artwork\/portrait\?w=[0-9]+(?:&v=[a-f0-9]{12})?$/;
  // A provider's picture that belongs to no item, such as a station's or a match's.
  const picture =
    /^\/v1\/pictures\/artwork\/(?:poster|backdrop|logo|still|cover|portrait)\?w=[0-9]+&v=[a-f0-9]{12}&pick=[a-f0-9]{12}$/;
  const allowed = [file, item, playlist, missing, known, portrait, picture];
  if (path.trim() !== path || !allowed.some((address) => address.test(path))) {
    throw new Error("Invalid artwork path");
  }
  return readBinary(path, signal);
}

async function readBinary(
  path: string,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
) {
  const secret = untracked(token);
  if (!secret || !untracked(way)) throw new ApiError("unauthorized", 401, "invalid_session");
  const res = await through(async (base) => {
    const answer = await fetch(base + path, {
      signal,
      headers: { ...headers, Authorization: "Bearer " + secret },
      redirect: redirectOf(base),
    }).catch(() => {
      throw new ApiError("offline", 0, "offline");
    });
    if (answer.status === 502 && base !== untracked(server)) {
      throw new ApiError("server", 502, "server");
    }
    return answer;
  }, { signal });
  if (secret !== untracked(token)) throw new ApiError("unauthorized", 401, "invalid_session");
  if (res.status === 401) void end("expired");
  if (!res.ok) throw new ApiError(kindOf(res.status), res.status, kindOf(res.status));
  const bytes = await res.arrayBuffer();
  if (secret !== untracked(token)) throw new ApiError("unauthorized", 401, "invalid_session");
  return new Uint8Array(bytes);
}
