// Server administration (/v1/admin). Every call uses the session token; the
// server checks the account's role on each request.
import { failure, request } from "./client";
import type {
  AccountChanges,
  AdminLibrary,
  Attempt,
  Delivery,
  Diagnostics,
  Event,
  Issue,
  Job,
  LibrarySettings,
  Lookup,
  NewLibrary,
  Overview,
  Playback,
  QueueStatus,
  ResourceSample,
  Run,
  Schedule,
  ScanOptions,
  SignIn,
  SonicLibrary,
  SonicOptions,
  SupportReport,
  User,
} from "./types";

function path(base: string, query?: object) {
  const parts = Object.entries((query ?? {}) as Record<string, string | number | boolean | null | undefined>)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(String(v)));
  return "/v1/admin/" + base + (parts.length ? "?" + parts.join("&") : "");
}
const id = (value: string | number) => encodeURIComponent(String(value));

export const overview = () => request<Overview>("GET", path("overview"));
export const activity = (before?: number, limit = 50) => request<Event[]>("GET", path("activity", { before, limit }));

export const roots = () => request<string[]>("GET", path("roots"));
export const libraries = () => request<AdminLibrary[]>("GET", path("libraries"));
export const addLibrary = (input: NewLibrary) => request<{ id: string }>("POST", path("libraries"), input);
export const configureLibrary = (library: string, changes: LibrarySettings) =>
  request<void>("PATCH", path("libraries/" + id(library)), changes);
export const removeLibrary = (library: string) => request<void>("DELETE", path("libraries/" + id(library)));
export const detectMarkers = (library: string) =>
  request<{job_id: number}>("POST", path("libraries/" + id(library) + "/markers"));
export const startScan = (library: string, options: ScanOptions) =>
  request<{ job_id: number }>("POST", path("libraries/" + id(library) + "/scans"), options);
export const issues = (library: string, offset = 0, limit = 50) =>
  request<Issue[]>("GET", path("libraries/" + id(library) + "/issues", { offset, limit }));
export const scans = (filter: { library_id?: string; job_id?: number; active?: boolean; before?: number; limit?: number }) =>
  request<Attempt[]>("GET", path("scans", filter));

export const queues = () => request<QueueStatus[]>("GET", path("queues"));
export const pauseQueue = (name: string, paused: boolean) => request<void>("PUT", path("queues/" + id(name)), { paused });
export interface JobFilter {
  queue?: string;
  kind?: string;
  state?: string;
  before?: number;
  limit?: number;
}
export const jobs = (filter: JobFilter) => request<Job[]>("GET", path("jobs", filter));
/** River can expire a job while a client is watching it. */
export async function job(jobId: number) {
  try {
    return await request<Job>("GET", path("jobs/" + id(jobId)));
  } catch (error) {
    if (failure(error).kind === "missing") return undefined;
    throw error;
  }
}
export const jobAction = (jobId: number, action: "cancel" | "retry") =>
  request<Delivery>("POST", path("jobs/" + id(jobId)), { action });
export const schedules = () => request<Schedule[]>("GET", path("schedules"));
export const setSchedule = (name: string, enabled?: boolean, expression?: string) =>
  request<void>("PUT", path("schedules/" + id(name)), { enabled, expression });
export const runSchedule = (name: string) => request<Delivery>("POST", path("schedules/" + id(name) + "/runs"));
export const runs = (before?: number, limit = 50) => request<Run[]>("GET", path("runs", { before, limit }));
export const lookups = (filter: { library_id?: string; state?: string; offset?: number; limit?: number }) =>
  request<Lookup[]>("GET", path("metadata", filter));
export const lookup = (item: string) => request<Lookup>("GET", path("metadata/" + id(item)));
export const refreshItem = (item: string) =>
  request<{ queued: number }>("POST", path("metadata/" + id(item) + "/refresh"));
export const refreshLibrary = (library: string) =>
  request<{ queued: number }>("POST", path("libraries/" + id(library) + "/metadata/refresh"));
export const retryLookup = (item: string) => request<void>("POST", path("metadata/" + id(item) + "/retry"));
export const selectLookup = (item: string, choice: string) =>
  request<void>("POST", path("metadata/" + id(item) + "/select"), { choice });

export const users = () => request<User[]>("GET", path("users"));
export const createUser = (username: string, password: string) =>
  request<{ id: string }>("POST", path("users"), { username, password });
export const changeUser = (user: string, changes: AccountChanges) =>
  request<void>("PATCH", path("users/" + id(user)), changes);
export const deleteUser = (user: string) => request<void>("DELETE", path("users/" + id(user)));
export const sessions = () => request<SignIn[]>("GET", path("sessions"));
export const revokeSession = (session: string) => request<void>("DELETE", path("sessions/" + id(session)));

export const hardware = () => request<Diagnostics>("GET", path("hardware"));
export const playback = () => request<Playback[]>("GET", path("playback"));
export const stopPlayback = (session: string) => request<void>("DELETE", path("playback/" + id(session)));
export const sonic = () => request<SonicLibrary[]>("GET", path("sonic"));
export const startSonic = (library: string, options: SonicOptions) =>
  request<{ queued: number }>("POST", path("libraries/" + id(library) + "/sonic"), options);
export const resources = () => request<ResourceSample[]>("GET", path("resources"));
export const diagnostics = () => request<SupportReport>("GET", path("diagnostics"));
