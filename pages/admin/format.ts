// Display text for server figures, times and codes in the settings panels.
import type { Attempt } from "../../api/admin";

import { later, number, said } from "../../i18n";
import { shortMonths, weekdays } from "../../library";

export { bytes } from "../../library";
const pad = (n: number) => String(n).padStart(2, "0");

/** Read UTC timestamps and the earlier database and schedule formats. */
export function stamp(text?: string | null): number | undefined {
  if (!text) return undefined;
  let t = text.trim().replace(" ", "T").replace(/(\.\d{3})\d+/, "$1");
  if (/T\d\d:\d\d$/.test(t)) t += ":00Z";
  else t = t.replace(/([+-]\d\d)$/, "$1:00");
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? undefined : ms;
}
/** "21:52:04" in local time. */
export function clock(ms: number) {
  const d = new Date(ms);
  return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
}
/** "Dec 19, 21:52" in local time; "—" without a time. */
export function when(text?: string | null) {
  const ms = stamp(text);
  if (ms === undefined) return "—";
  const d = new Date(ms);
  return shortMonths[d.getMonth()] + " " + d.getDate() + ", " + pad(d.getHours()) + ":" +
    pad(d.getMinutes());
}
/** "4 min ago" from milliseconds since the epoch. */
export function ago(ms?: number) {
  if (ms === undefined) return "—";
  return span((Date.now() - ms) / 1000) + " ago";
}
/** "45 s", "4 min", "3 h", "2 d". */
export function span(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return s + " s";
  if (s < 3600) return Math.floor(s / 60) + " min";
  if (s < 86400) return Math.floor(s / 3600) + " h";
  return Math.floor(s / 86400) + " d";
}
/** Elapsed duration between two UTC timestamps, or "In progress" if unfinished. */
export function duration(start?: string | null, end?: string | null): string {
  if (!end) return "In progress";
  const s = stamp(start);
  const e = stamp(end);
  if (s === undefined || e === undefined) return "—";
  const secs = Math.max(0, (e - s) / 1000);
  if (secs < 1) return "< 1 s";
  if (secs < 60) return Math.round(secs) + " s";
  if (secs < 3600) {
    const m = Math.floor(secs / 60);
    const rem = Math.round(secs % 60);
    return rem ? m + " min " + rem + " s" : m + " min";
  }
  return span(secs);
}
export function count(n?: number | null) {
  if (n === undefined || n === null) return "—";
  return number(Math.round(n));
}
export const plural = (n: number, one: string, many = one + "s") =>
  count(n) + " " + (n === 1 ? one : many);
export const scanState = (scan: Attempt) =>
  scan.outcome ?? (scan.finished_at ? "finished" : "running");

export type Tone = "good" | "fair" | "poor" | "quiet" | "accent";

const stages: Record<string, [string, Tone]> = {
  queued: ["Waiting for a worker", "quiet"],
  running: ["Scanning", "accent"],
  finished: ["Finished", "quiet"],
  completed: ["Completed", "good"],
  failed: ["Failed", "poor"],
  cancelled: ["Cancelled", "quiet"],
  expired: ["History expired", "quiet"],
  interrupted: ["Interrupted", "fair"],
};
export const stage = (s: string): [string, Tone] => stages[s] ?? [s, "quiet"];

const jobStates: Record<string, [string, Tone]> = {
  available: ["Waiting", "quiet"],
  scheduled: ["Scheduled", "quiet"],
  pending: ["Pending", "quiet"],
  retryable: ["Will retry", "fair"],
  running: ["Running", "accent"],
  completed: ["Completed", "good"],
  cancelled: ["Cancelled", "quiet"],
  discarded: ["Failed", "poor"],
  failed: ["Failed", "poor"],
  queued: ["Queued", "quiet"],
  interrupted: ["Interrupted", "fair"],
};
export const jobState = (
  s?: string | null,
): [string, Tone] => (s ? (jobStates[s] ?? [s, "quiet"]) : ["Never run", "quiet"]);
export const jobFinal = (s: string) => ["completed", "cancelled", "discarded"].includes(s);
export const jobStateNames = [
  "available",
  "scheduled",
  "pending",
  "retryable",
  "running",
  "completed",
  "cancelled",
  "discarded",
];

const lookupStates: Record<string, [string, Tone]> = {
  queued: ["Queued", "quiet"],
  pending: ["Waiting for the metadata service", "quiet"],
  ready: ["Matched", "good"],
  needs_selection: ["Needs a choice", "fair"],
  needs_review: ["Needs review", "fair"],
  no_match: ["No match", "fair"],
  failed: ["Failed", "poor"],
  deleted: ["Removed by the service", "fair"],
};
export const lookupState = (s: string): [string, Tone] => lookupStates[s] ?? [s, "quiet"];
// Lookup filters still use the public lookup endpoint's states.
export const lookupStateNames = Object.keys(lookupStates).filter((state) =>
  state !== "needs_review"
);
export const retryable = (s: string) => ["failed", "no_match", "needs_selection"].includes(s);

const problems: Record<string, string> = {
  root_offline: "Library folder offline",
  empty_library: "No media found",
  changed_during_scan: "Files changed during the scan",
  inspection_failed: "File inspection failed",
  database_error: "Database error",
  io_error: "Read error",
  scan_failed: "Scan failed",
  job_failed: "Job failed",
  invalid_media: "Not playable media",
  request_expired: "Request expired",
  unrecognized_name: "Unrecognized name",
  invalid_sidecar: "Invalid sidecar file",
  invalid_document: "Unreadable document",
  invalid_comic: "Unreadable comic archive",
  sample_decode_failed: "Decode check failed",
  no_media_stream: "No playable stream",
};
export const problem = (
  code?: string | null,
) => (code ? (problems[code] ?? code.replace(/_/g, " ")) : "");

const actions: Record<string, string> = {
  "library.markers": "Skip marker detection requested",
  "library.refreshed": "Library metadata refresh requested",
  "metadata.refreshed": "Item metadata refresh requested",
  "metadata.undone": "Metadata change undone",
  "metadata.episode_order": "Episode order changed",
  "library.relocated": "Library folder changed",
  "library.path_added": "Library folder added",
  "library.path_updated": "Library folder updated",
  "library.path_deleted": "Library folder removed",
  "probe.requested": "Media inspection requested",
  "library.deleted": "Library removed",
  "user.deleted": "Account deleted",
  "user.limits": "Account limits changed",
  "user.permissions": "Account rights changed",
  "library.created": "Library added",
  "library.configured": "Library settings changed",
  "scan.requested": "Scan requested",
  "scan.started": "Scan started",
  "scan.completed": "Scan completed",
  "scan.failed": "Scan failed",
  "scan.cancelled": "Scan cancelled",
  "scan.interrupted": "Scan interrupted",
  "task.queued": "Task queued",
  "server.restart": "Restarted the server",
  "task.requested": "Task run requested",
  "task.completed": "Task completed",
  "task.failed": "Task failed",
  "task.cancelled": "Task cancelled",
  "task.interrupted": "Task interrupted",
  "queue.paused": "Queue paused",
  "queue.resumed": "Queue resumed",
  "account.password_changed": "Own password changed",
  "account.password_refused": "Wrong password at a password change",
  "account.sign_in_failed": "Wrong password at sign-in",
  "account.sessions_revoked": "Other devices signed out",
  "conversions.configured": "Conversion settings changed",
  "database.vacuum_requested": "Database tidy-up requested",
  "database.reindex_requested": "Index rebuild requested",
  "database.statements_reset": "Query statistics reset",
  "job.all_retried": "Failed jobs retried",
  "job.finished_removed": "Finished jobs cleared",
  "library.missing_removed": "Missing files removed",
  "library.short_song_hidden": "Short song hidden",
  "library.short_song_shown": "Short song listed again",
  "music_analysis.configured": "Music analysis settings changed",
  "music_analysis.models_requested": "Analysis models requested",
  "previews.configured": "Trickplay setting changed",
  "previews.queued": "Trickplay queued",
  "scan.all_cancelled": "All scans cancelled",
  "scan.all_requested": "Scan of every library requested",
  "video_cache.cleared": "Converted video cleared",
  "video_cache.configured": "Converted video limit changed",
  "job.retried": "Job retried",
  "job.cancel_requested": "Job cancellation requested",
  "schedule.configured": "Schedule changed",
  "logging.configured": "Log level changed",
  "metadata.retried": "Metadata lookup retried",
  "metadata.selected": "Metadata match chosen",
  "metadata.rejected": "Metadata match rejected",
  "metadata.reopened": "Metadata review reopened",
  "metadata.title_edited": "Title edited",
  "metadata.title_reset": "Title reset",
  "metadata.rematched": "New metadata match requested",
  "metadata.original_requested": "Original metadata requested",
  "metadata.season_order": "Episodes ordered by season",
  "metadata.absolute_order": "Episodes ordered by absolute number",
  "user.created": "Account created",
  "user.grants": "Library access changed",
  "user.role": "Role changed",
  "user.status": "Account enabled state changed",
  "user.password": "Password reset",
  "session.revoked": "Session revoked",
  "sonic.requested": "Music analysis requested",
  "playback.stopped": "Playback stopped",
  "work_window.configured": "Work hours changed",
  "library.file_assigned": "File placed by hand",
  "library.file_unassigned": "File follows its name again",
  "library.season_renumbered": "Episodes moved in a season",
  "library.season_renumber_undone": "Moved episodes put back",
  "library.season_numbering_kept": "Season numbering confirmed",
  "metadata.artwork_pinned": "Artwork chosen",
  "metadata.artwork_uploaded": "Artwork uploaded",
  "metadata.artwork_reset": "Artwork reset",
  "metadata.fields_edited": "Details edited",
  "metadata.fingerprint_requested": "Recognition by sound requested",
  "metadata.overview_edited": "Description edited",
  "metadata.overview_reset": "Description reset",
  "metadata.year_edited": "Year edited",
  "metadata.year_reset": "Year reset",
};
export const action = (a: string) => actions[a] ?? a;

const kindNames: Record<string, string> = {
  movies: "Movies",
  tv: "TV",
  anime: "Anime",
  music: "Music",
  books: "Books",
  audiobooks: "Audiobooks",
  library_scan: "Library scan",
  markers: "Skip markers",
  detect_markers: "Find skip markers",
  save_beside: "Save beside the media",
  metadata_refresh: "Metadata refresh",
  maintenance: "Maintenance",
  probe: "Queue check",
  cleanup: "Cleanup",
  sonic: "Music analysis",
  sonic_analysis: "Music analysis",
  artwork_warm: "Prepare artwork",
  track_fingerprint: "Identify song by sound",
  track_loudness: "Measure loudness",
  video_trickplay: "Trickplay",
  video_keyframes: "Find keyframes",
  library_process: "Process library",
  library_probe: "Read media files",
  library_identify: "Identify files",
  metadata_matching: "Match metadata",
  library_purge: "Remove library",
  default: "Default",
  library: "Library",
  primary: "Primary",
  extra: "Extra",
  nfo: "NFO",
  plexmatch: "Plexmatch",
  artwork: "Artwork",
  subtitle: "Subtitle",
  lyrics: "Lyrics",
};
export const named = (k?: string | null) =>
  k ? (kindNames[k] ?? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " ")) : "";

/** What each queue does, in the words of the Activity page. */
const queueNames: Record<string, string> = {
  library: "Library scans",
  library_processing: "File details",
  artwork: "Artwork",
  audio_preparation: "Loudness",
  sonic: "Music analysis",
  sonic_levels: "Loudness of upcoming songs",
  sonic_now: "Analysis of upcoming songs",
  video_preparation: "Trickplay",
  markers: "Intros and credits",
  beside: "Saving beside the media",
  maintenance: "Cleanup and schedules",
  default: "Other work",
};
export const queueName = (queue: string) => queueNames[queue] ?? named(queue);

const playbackActions: Record<string, [string, Tone]> = {
  direct: ["Direct play", "good"],
  remux: ["Remux", "accent"],
  convert_audio: ["Audio conversion", "fair"],
  transcode: ["Transcode", "fair"],
};
export const playbackAction = (a: string): [string, Tone] =>
  playbackActions[a] ?? [a.replace(/_/g, " "), "quiet"];

const reasons: Record<string, string> = {
  container: "container",
  video_codec: "video codec",
  audio_codec: "audio codec",
  channels: "audio channels",
  bitrate: "bitrate",
  resolution: "resolution",
  hdr: "HDR",
  bit_depth: "10-bit video",
  hls_video_format: "HLS video format",
};
export const reason = (r: string) => reasons[r] ?? r.replace(/_/g, " ");

const engines: Record<string, string> = {
  software: later("Software"),
  video_toolbox: "VideoToolbox",
  nvidia: "NVIDIA",
  vaapi: "VA-API",
  quick_sync: "Intel Quick Sync",
  amf: "AMD AMF",
};
export const engine = (e: string) => engines[e] ? said(engines[e]) : e;

/** A repeating time that people can choose, in this device's time zone. */
export interface Timing {
  every: "hours" | "day" | "week" | "month";
  /** For "hours": run once in this many hours. */
  step: number;
  minute: number;
  hour: number;
  /** 0 is Sunday. */
  weekday: number;
  day: number;
}
/** Minutes that this device's clock is ahead of UTC. */
export const zone = () => -new Date().getTimezoneOffset();

const two = (n: number) => String(n).padStart(2, "0");
/** "1:30", "01.30" or "0130" as "01:30". Undefined for anything else. */
export function timeOfDay(text: string) {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(text.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return;
  return two(Number(m[1])) + ":" + m[2];
}
/** When waiting work goes on: "until 14:30", "until tomorrow" or "until Dec 29, 02:00". */
export function until(at: number, now = Date.now()) {
  const day = (ms: number) => new Date(ms).toDateString();
  if (day(at) === day(now)) return "until " + clock(at).slice(0, 5);
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  return "until " +
    (day(at) === next.toDateString() ? "tomorrow" : when(new Date(at).toISOString()));
}
/** The server's time of day, only when its clock differs from this device's. */
export function serverClock(at?: { now: string; utc_offset_minutes: number }) {
  if (!at || at.utc_offset_minutes === zone()) return;
  const there = new Date(Date.parse(at.now) + at.utc_offset_minutes * 60000);
  return two(there.getUTCHours()) + ":" + two(there.getUTCMinutes());
}
const minutesOfDay = 1440;
const wrap = (n: number, size: number) => ((n % size) + size) % size;

/** A time in milliseconds, in the unit that reads best. */
export function elapsed(ms: number) {
  if (ms >= 60000) return (ms / 60000).toFixed(1) + " min";
  if (ms >= 1000) return (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + " s";
  if (ms > 0 && ms < 0.01) return "<0.01 ms";
  return Number(ms.toFixed(ms < 1 ? 2 : ms < 10 ? 1 : 0)) + " ms";
}

/** Reads a UTC cron expression as local time. Undefined for one only cron can describe. */
export function timing(expression: string, ahead = zone()): Timing | undefined {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5 || parts[3] !== "*") return;
  const [minute, hour, day, , weekday] = parts;
  const m = field(minute);
  const h = field(hour);
  if (m === undefined || m > 59) return;
  const base: Timing = { every: "day", step: 1, minute: m, hour: 0, weekday: 1, day: 1 };
  const step = hour === "*" ? "1" : /^\*\/(\d+)$/.exec(hour)?.[1];
  if (step && day === "*" && weekday === "*") {
    return { ...base, every: "hours", step: Number(step), minute: wrap(m + ahead, 60) };
  }
  if (h === undefined || h > 23) return;
  const local = h * 60 + m + ahead;
  const time = {
    hour: Math.floor(wrap(local, minutesOfDay) / 60),
    minute: wrap(local, 60),
  };
  const shift = Math.floor(local / minutesOfDay);
  if (day === "*" && weekday === "*") return { ...base, ...time };
  if (day === "*" && field(weekday) !== undefined && field(weekday)! < 8) {
    return { ...base, ...time, every: "week", weekday: wrap(field(weekday)! + shift, 7) };
  }
  // Another day of the month here than in UTC: months differ in length, so no fixed day fits.
  if (weekday === "*" && field(day) !== undefined && !shift) {
    return { ...base, ...time, every: "month", day: field(day)! };
  }
}
/** The UTC cron expression for a local time, or undefined when no fixed one fits. */
export function cron(t: Timing, ahead = zone()): string | undefined {
  if (t.every === "hours") {
    return wrap(t.minute - ahead, 60) + (t.step > 1 ? " */" + t.step : " *") + " * * *";
  }
  const utc = t.hour * 60 + t.minute - ahead;
  const at = wrap(utc, 60) + " " + Math.floor(wrap(utc, minutesOfDay) / 60);
  const shift = Math.floor(utc / minutesOfDay);
  if (t.every === "day") return at + " * * *";
  if (t.every === "week") return at + " * * " + wrap(t.weekday + shift, 7);
  return shift ? undefined : at + " " + t.day + " * *";
}
export { weekdays };
const field = (text: string) => (/^\d+$/.test(text) ? Number(text) : undefined);
/**
 * A UTC cron expression in words and local time: "Every hour at :17", "Every
 * day at 03:30". An expression without a simple reading comes back unchanged.
 */
export function cadence(expression: string, ahead = zone()) {
  const minutes = /^\*\/(\d+) \* \* \* \*$/.exec(expression.trim().replace(/\s+/g, " "))?.[1];
  if (minutes) return "Every " + minutes + " minutes";
  const t = timing(expression, ahead);
  if (!t) return expression;
  const time = pad(t.hour) + ":" + pad(t.minute);
  if (t.every === "hours") {
    return (t.step > 1 ? "Every " + t.step + " hours" : "Every hour") + " at :" + pad(t.minute);
  }
  if (t.every === "day") return "Every day at " + time;
  if (t.every === "week") return "Every " + weekdays[t.weekday] + " at " + time;
  return "Day " + t.day + " of each month at " + time;
}

/** The states of a job that is not over. */
export const working = ["available", "pending", "scheduled", "retryable", "running"];
