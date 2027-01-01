// Server administration (/v1/admin). The server checks the account's role on each request.
import { failure, request, requestBytes, type Schema } from "./client";
import type { operations } from "./openapi";

export type AdminLibrary = Schema["AdminLibrary"];
export type Attempt = Schema["Attempt"];
export type Event = Schema["Event"];
export type Overview = Schema["Overview"];
export type Playback = Schema["Playback"];
export type LibraryPath = Schema["LibraryPath"];
export type LibraryPathInput = Schema["LibraryPathInput"];
export type Issue = Schema["Issue"];
export type LoadSample = Schema["LoadSample"];
export type StorageReport = Schema["StorageReport"];
export type LogLine = Schema["Line"];
export type LogLevel = Schema["Severity"];

export const overview = () => request("GET", "/v1/admin/overview");
export const activity = (before?: Event["id"], limit = 50) =>
  request("GET", "/v1/admin/activity", { query: { before, limit } });

export type SubtitleAccount = Schema["SubtitleAccount"];
export const subtitleAccount = () => request("GET", "/v1/admin/subtitles/account");
export const subtitleSettings = () => request("GET", "/v1/admin/subtitles");
export const setSubtitleAccount = (
  body: { api_key: string; username: string; password: string },
) => request("PUT", "/v1/admin/subtitles", { body });
export const limitSubtitles = (body: { downloads_per_account_and_day: number }) =>
  request("PATCH", "/v1/admin/subtitles", { body });
export const removeSubtitleAccount = () => request("DELETE", "/v1/admin/subtitles");
/** The AcoustID account of this server, which recognizes songs by their sound. */
export type SoundAccount = Schema["AcoustIdConnection"];
export const soundAccount = () => request("GET", "/v1/admin/metadata/acoustid");
/** Asks for a link and a code. The person allows it on the website. */
export const connectSound = () => request("POST", "/v1/admin/metadata/acoustid");
export const disconnectSound = () => request("DELETE", "/v1/admin/metadata/acoustid");

export type Translation = Schema["TranslationSettings"];
export const translation = () => request("GET", "/v1/admin/translation");
export const setTranslation = (body: Schema["TranslationChange"]) =>
  request("PUT", "/v1/admin/translation", { body });
export const setTranslationKey = (translator: string, key: string) =>
  request("PUT", "/v1/admin/translation/{translator}/key", { path: { translator }, body: { key } });
export const removeTranslationKey = (translator: string) =>
  request("DELETE", "/v1/admin/translation/{translator}/key", { path: { translator } });

/** How many jobs of each queue run at once. Null returns a queue to its default. */
export const setWorkers = (queues: Schema["SetWorkers"]["queues"]) =>
  request("PATCH", "/v1/admin/workers", { body: { queues } });

/** Stops running work and starts the server again. It answers before it stops. */
export const restartServer = () => request("POST", "/v1/admin/restart");
export const roots = () => request("GET", "/v1/admin/roots");
export const libraries = () => request("GET", "/v1/admin/libraries");
export type FolderListing = Schema["FolderListing"];
/** Folders of the server, or of the SMB server that a library path uses. */
export const folders = (query: { path?: string; connection?: string; share?: string }) =>
  request("GET", "/v1/admin/folders", { query });
// Registration checks SMB paths in order, with up to 15 seconds per check.
const pathCheckMs = 15000;
export const addLibrary = (body: Schema["NewLibrary"]) =>
  request("POST", "/v1/admin/libraries", {
    body,
    timeout: pathCheckMs * (1 + body.paths.filter((path) => path.storage === "smb").length),
  });
export const configureLibrary = (id: string, body: Schema["LibrarySettings"]) =>
  request("PATCH", "/v1/admin/libraries/{id}", { path: { id }, body });
export const removeLibrary = (id: string) =>
  request("DELETE", "/v1/admin/libraries/{id}", { path: { id } });
export const addLibraryPath = (id: string, body: LibraryPathInput) =>
  request("POST", "/v1/admin/libraries/{id}/paths", {
    path: { id },
    body,
    timeout: body.storage === "smb" ? 2 * pathCheckMs : undefined,
  });
export const configureLibraryPath = (id: string, pathId: string, body: LibraryPathInput) =>
  request("PATCH", "/v1/admin/libraries/{id}/paths/{path_id}", {
    path: { id, path_id: pathId },
    body,
  });
export const removeLibraryPath = (id: string, pathId: string) =>
  request("DELETE", "/v1/admin/libraries/{id}/paths/{path_id}", { path: { id, path_id: pathId } });
export const detectMarkers = (id: string) =>
  request("POST", "/v1/admin/libraries/{id}/markers", { path: { id } });
export const startScan = (id: string, body: Schema["ScanOptions"]) =>
  request("POST", "/v1/admin/libraries/{id}/scans", { path: { id }, body });
export const startProbes = (id: string) =>
  request("POST", "/v1/admin/libraries/{id}/probes", { path: { id }, body: {} });

type IssueQuery = NonNullable<operations["adminLibraryIssues"]["parameters"]["query"]>;

export const issues = (id: string, query: IssueQuery) =>
  request("GET", "/v1/admin/libraries/{id}/issues", { path: { id }, query });
type ShortSongQuery = NonNullable<operations["adminShortSongs"]["parameters"]["query"]>;
export type ShortSongGroup = NonNullable<ShortSongQuery["group"]>;
/** Songs whose file is much shorter than the matched record. */
export const shortSongs = (id: string, query: ShortSongQuery) =>
  request("GET", "/v1/admin/libraries/{id}/short-songs", { path: { id }, query });
export type ShortSong = Awaited<ReturnType<typeof shortSongs>>["songs"][number];
/** Songs whose sound could not be measured because the file is damaged. */
export const unmeasuredSongs = (
  id: string,
  query: NonNullable<operations["adminUnmeasuredSongs"]["parameters"]["query"]>,
) => request("GET", "/v1/admin/libraries/{id}/unmeasured-songs", { path: { id }, query });
/** Hides a song until its file is replaced, or shows it again. */
export const hideShortSong = (id: string, file_id: string, on: boolean) =>
  request(on ? "PUT" : "DELETE", "/v1/admin/libraries/{id}/short-songs/{file_id}/hidden", {
    path: { id, file_id },
  });
export const scans = (query: NonNullable<operations["adminScans"]["parameters"]["query"]>) =>
  request("GET", "/v1/admin/scans", { query });

export const queues = () => request("GET", "/v1/admin/queues");
/** All queues, schedules, hours and running jobs in one answer. */
export const work = () => request("GET", "/v1/admin/work");
export type WorkQueue = Schema["WorkQueue"];
/** With `all`, the pause carries the mark of "pause all". Answers the queues that changed. */
export const pauseQueues = (queues: string[], paused: boolean, all = false) =>
  request("PUT", "/v1/admin/queues", {
    body: { queues, paused, all, confirm_resume: !paused },
  });
export type JobFilter = NonNullable<operations["adminJobs"]["parameters"]["query"]>;
export const jobs = (query: JobFilter) => request("GET", "/v1/admin/jobs", { query });
/** River can expire a job while a client is watching it. */
export async function job(id: number) {
  try {
    return await request("GET", "/v1/admin/jobs/{id}", { path: { id } });
  } catch (error) {
    if (failure(error).kind === "missing") return undefined;
    throw error;
  }
}
export const jobAction = (id: number, action: "cancel" | "retry") =>
  request("POST", "/v1/admin/jobs/{id}", { path: { id }, body: { action } });
export const schedules = () => request("GET", "/v1/admin/schedules");
export const setSchedule = (name: string, enabled?: boolean, expression?: string) =>
  request("PUT", "/v1/admin/schedules/{name}", { path: { name }, body: { enabled, expression } });
export const runSchedule = (name: string) =>
  request("POST", "/v1/admin/schedules/{name}/runs", { path: { name } });
export const runs = (before?: number, limit = 50) =>
  request("GET", "/v1/admin/runs", { query: { before, limit } });
export const lookups = (query: NonNullable<operations["adminLookups"]["parameters"]["query"]>) =>
  request("GET", "/v1/admin/metadata", { query });
export const lookup = (id: string) => request("GET", "/v1/admin/metadata/{id}", { path: { id } });
export const refreshItem = (id: string) =>
  request("POST", "/v1/admin/metadata/{id}/refresh", { path: { id } });
export const refreshLibrary = (id: string) =>
  request("POST", "/v1/admin/libraries/{id}/metadata/refresh", { path: { id } });
export const retryLookup = (id: string) =>
  request("POST", "/v1/admin/metadata/{id}/retry", { path: { id } });
/** `batch` names the choice for `matching.undo`. */
export const selectLookup = (id: string, choice: string, batch?: string) =>
  request("POST", "/v1/admin/metadata/{id}/select", { path: { id }, body: { choice, batch } });

export const users = () => request("GET", "/v1/admin/users");
export const createUser = (username: string, password: string) =>
  request("POST", "/v1/admin/users", { body: { username, password } });
export const changeUser = (id: string, body: Schema["AccountChanges"]) =>
  request("PATCH", "/v1/admin/users/{id}", { path: { id }, body });
export const deleteUser = (id: string) =>
  request("DELETE", "/v1/admin/users/{id}", { path: { id } });
/** For somebody who lost their phone: the password alone signs in again. */
export const endTwoStep = (id: string) =>
  request("DELETE", "/v1/admin/users/{id}/two-step", { path: { id } });
export type WorkKind = Schema["WorkKind"];
/** The metadata providers that are not asked at the moment. */
export const stoppedProviders = () => request("GET", "/v1/admin/metadata/providers");
export const setWorkWindow = (kind: WorkKind["kind"], body: Schema["DailyWindow"]) =>
  request("PUT", "/v1/admin/work-windows/{kind}", { path: { kind }, body });
export const clearWorkWindow = (kind: WorkKind["kind"]) =>
  request("DELETE", "/v1/admin/work-windows/{kind}", { path: { kind } });
export const sessions = () => request("GET", "/v1/admin/sessions");
export const revokeSession = (id: string) =>
  request("DELETE", "/v1/admin/sessions/{id}", { path: { id } });
/** What the device behind a sign-in can and cannot play. Null leaves it to its app. */
export const setDeviceAbilities = (id: string, body: Schema["Abilities"]) =>
  request("PUT", "/v1/admin/sessions/{id}/abilities", { path: { id }, body });

export const hardware = () => request("GET", "/v1/admin/hardware");
export const playback = () => request("GET", "/v1/admin/playback");
export const commandPlayback = (id: string, body: Schema["PlaybackCommand"]) =>
  request("POST", "/v1/admin/playback/{id}/commands", { path: { id }, body });
export const stopPlayback = (id: string) =>
  request("DELETE", "/v1/admin/playback/{id}", { path: { id } });
export const sonic = () => request("GET", "/v1/admin/sonic");
export const startSonic = (id: string, body: Schema["SonicOptions"]) =>
  request("POST", "/v1/admin/libraries/{id}/sonic", { path: { id }, body });
export const resources = () => request("GET", "/v1/admin/resources");
export const diagnostics = () => request("GET", "/v1/admin/diagnostics");
export const load = () => request("GET", "/v1/admin/load");
/** The load over a longer time. A time without a point had no server running. */
export const loadHistory = (range: Schema["Range"]) =>
  request("GET", "/v1/admin/history", { query: { range } });
/** Finished jobs by hour and queue, for a day or a week. */
export const jobHistory = (range: "day" | "week") =>
  request("GET", "/v1/admin/history/jobs", { query: { range } });
export const traffic = () => request("GET", "/v1/admin/traffic");
/** The computer that the server runs on. */
export const system = () => request("GET", "/v1/admin/system");
export const storage = () => request("GET", "/v1/admin/storage");
export type LibraryNumbers = Schema["Card"];
/** The titles, sizes and some pictures of every library. */
export const libraryCards = () => request("GET", "/v1/admin/library-cards");
export const logs = (query: NonNullable<operations["adminLogs"]["parameters"]["query"]>) =>
  request("GET", "/v1/admin/logs", { query });
export type LogSummary = Schema["Summary"];
/** The kept lines counted by time, by part of the server and by message. */
export const logSummary = (
  query: NonNullable<operations["adminLogSummary"]["parameters"]["query"]>,
) => request("GET", "/v1/admin/logs/summary", { query });
/** Folders and files that the last scan could not open. */
export const unreadPaths = (id: string) =>
  request("GET", "/v1/admin/libraries/{id}/unread", { path: { id } });
export const logVerbosity = () => request("GET", "/v1/admin/log-level");
/** Null returns to the configured level. */
export const setLogVerbosity = (level: Schema["LogVerbosity"] | null) =>
  request("PUT", "/v1/admin/log-level", { body: { level } });
/** A zip with the diagnostics report, settings and the recent log, without secrets. */
export const supportBundle = () => requestBytes("/v1/admin/support-bundle");

export const videoCache = () => request("GET", "/v1/admin/video-cache");
/** Null returns to the server's own limit. */
export const limitVideoCache = (limit_bytes: number | null) =>
  request("PUT", "/v1/admin/video-cache", { body: { limit_bytes } });
export const clearVideoCache = () => request("DELETE", "/v1/admin/video-cache");
export const conversions = () => request("GET", "/v1/admin/conversions");
export const setConversions = (body: Schema["SetConversions"]) =>
  request("PATCH", "/v1/admin/conversions", { body });
// The first answer plans every video file, which takes a while in a large library.
export const previews = () => request("GET", "/v1/admin/previews");
export const setPreviews = (generation: Schema["Generation"]) =>
  request("PUT", "/v1/admin/previews", { body: { generation } });
export const markers = () => request("GET", "/v1/admin/markers");
export const setMarkers = (online_markers: boolean) =>
  request("PUT", "/v1/admin/markers", { body: { online_markers } });
export const queuePreviews = (id: string) =>
  request("POST", "/v1/admin/libraries/{id}/previews", { path: { id }, timeout: 120_000 });
export type BeatsProgress = Schema["BeatsProgress"];
export const stepSongs = (
  step: string,
  state: Schema["MusicStepState"],
  offset: number,
  limit: number,
) =>
  request("GET", "/v1/admin/music-analysis/steps/{step}/songs", {
    path: { step },
    query: { state, offset, limit },
  });
export const musicAnalysis = () => request("GET", "/v1/admin/music-analysis");
/** What is left out stays as it is. */
export const setMusicAnalysis = (body: Schema["SetMusicAnalysis"]) =>
  request("PUT", "/v1/admin/music-analysis", { body });
export const downloadModels = () => request("POST", "/v1/admin/music-analysis/models");

export const scanAll = () => request("POST", "/v1/admin/scans");
export const cancelScans = () => request("DELETE", "/v1/admin/scans");
export const retryFailedJobs = (queue?: string) =>
  request("POST", "/v1/admin/jobs/retries", { body: { queue }, timeout: 60_000 });
export const removeFinishedJobs = (queue?: string) =>
  request("DELETE", "/v1/admin/jobs", { query: { queue }, timeout: 60_000 });
export const ageRatings = () => request("GET", "/v1/admin/age-ratings");
export const setAgeRatings = (country: string) =>
  request("PUT", "/v1/admin/age-ratings", { body: { country } });
export type AppKind = "jellyfin" | "subsonic" | "mcp";
/** Whether apps made for another server may sign in, and what Heya lacks before that. */
export const compatibleApps = (kind: AppKind) =>
  kind === "jellyfin"
    ? request("GET", "/v1/admin/apps/jellyfin")
    : kind === "mcp"
    ? request("GET", "/v1/admin/apps/mcp")
    : request("GET", "/v1/admin/apps/subsonic");
export const setCompatibleApps = (kind: AppKind, enabled: boolean) =>
  kind === "jellyfin"
    ? request("PUT", "/v1/admin/apps/jellyfin", { body: { enabled } })
    : kind === "mcp"
    ? request("PUT", "/v1/admin/apps/mcp", { body: { enabled } })
    : request("PUT", "/v1/admin/apps/subsonic", { body: { enabled } });
export const discovery = () => request("GET", "/v1/admin/discovery");
export const setDiscovery = (enabled: boolean) =>
  request("PUT", "/v1/admin/discovery", { body: { enabled } });
export const database = () => request("GET", "/v1/admin/database");
export const vacuumDatabase = () => request("POST", "/v1/admin/database/vacuum");
export const indexes = () => request("GET", "/v1/admin/database/indexes");
export const rebuildIndex = (index: string) =>
  request("POST", "/v1/admin/database/reindex", { body: { index } });
export const resetStatements = () => request("POST", "/v1/admin/database/statements/reset");
