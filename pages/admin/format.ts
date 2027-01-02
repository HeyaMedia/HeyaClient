// Display text for server figures, times and codes in the settings panels.
import type { Attempt } from "../../api/admin";

import { later, number, plural as counted, said, t } from "../../i18n";
import { dayAndTime } from "../../i18n/dates";

export { bytes } from "../../library";
const pad = (n: number) => String(n).padStart(2, "0");

/** Read UTC timestamps and the earlier database and schedule formats. */
export function stamp(text?: string | null): number | undefined {
  if (!text) return undefined;
  let item = text.trim().replace(" ", "T").replace(/(\.\d{3})\d+/, "$1");
  if (/T\d\d:\d\d$/.test(item)) item += ":00Z";
  else item = item.replace(/([+-]\d\d)$/, "$1:00");
  const ms = Date.parse(item);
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
  return dayAndTime(d, pad(d.getHours()) + ":" + pad(d.getMinutes()));
}
/** "4 min ago" from milliseconds since the epoch. */
export function ago(ms?: number) {
  if (ms === undefined) return "—";
  return t("{time} ago", { time: span((Date.now() - ms) / 1000) });
}
/** "45 s", "4 min", "3 h", "2 d". */
export function span(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return t("{n} s", { n: s });
  if (s < 3600) return t("{n} min", { n: Math.floor(s / 60) });
  if (s < 86400) return t("{n} h", { n: Math.floor(s / 3600) });
  return t("{n} d", { n: Math.floor(s / 86400) });
}
/** Elapsed duration between two UTC timestamps, or "In progress" if unfinished. */
export function duration(start?: string | null, end?: string | null): string {
  if (!end) return t("In progress");
  const s = stamp(start);
  const e = stamp(end);
  if (s === undefined || e === undefined) return "—";
  const secs = Math.max(0, (e - s) / 1000);
  if (secs < 1) return "< " + t("{n} s", { n: 1 });
  if (secs < 60) return t("{n} s", { n: Math.round(secs) });
  if (secs < 3600) {
    const m = Math.floor(secs / 60);
    const rem = Math.round(secs % 60);
    return rem
      ? t("{minutes} min {seconds} s", { minutes: m, seconds: rem })
      : t("{n} min", { n: m });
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

const stages = (): Record<string, [string, Tone]> => ({
  queued: [t("Waiting to start"), "quiet"],
  running: [t("Scanning"), "accent"],
  finished: [t("Finished"), "quiet"],
  completed: [t("Completed"), "good"],
  failed: [t("Failed"), "poor"],
  cancelled: [t("Cancelled"), "quiet"],
  expired: [t("History expired"), "quiet"],
  interrupted: [t("Interrupted"), "fair"],
});
export const stage = (s: string): [string, Tone] => stages()[s] ?? [s, "quiet"];

const jobStates = (): Record<string, [string, Tone]> => ({
  available: [t("Waiting"), "quiet"],
  scheduled: [t("Scheduled"), "quiet"],
  pending: [t("Pending"), "quiet"],
  retryable: [t("Will retry"), "fair"],
  running: [t("Running"), "accent"],
  completed: [t("Completed"), "good"],
  cancelled: [t("Cancelled"), "quiet"],
  discarded: [t("Failed"), "poor"],
  failed: [t("Failed"), "poor"],
  queued: [t("Queued"), "quiet"],
  interrupted: [t("Interrupted"), "fair"],
});
export const jobState = (
  s?: string | null,
): [string, Tone] => (s ? (jobStates()[s] ?? [s, "quiet"]) : [t("Never run"), "quiet"]);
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

const lookupStates = (): Record<string, [string, Tone]> => ({
  queued: [t("Queued"), "quiet"],
  pending: [t("Waiting for the metadata service"), "quiet"],
  ready: [t("Matched"), "good"],
  needs_selection: [t("Needs a choice"), "fair"],
  needs_review: [t("Needs review"), "fair"],
  no_match: [t("No match"), "fair"],
  failed: [t("Failed"), "poor"],
  deleted: [t("Removed by the service"), "fair"],
});
export const lookupState = (s: string): [string, Tone] => lookupStates()[s] ?? [s, "quiet"];
// Lookup filters still use the public lookup endpoint's states.
export const lookupStateNames = () =>
  Object.keys(lookupStates()).filter((state) => state !== "needs_review");
export const retryable = (s: string) => ["failed", "no_match", "needs_selection"].includes(s);

const problems: Record<string, string> = {
  root_offline: later("Library folder offline"),
  empty_library: later("No media found"),
  changed_during_scan: later("Files changed during the scan"),
  inspection_failed: later("File inspection failed"),
  database_error: later("Database error"),
  io_error: later("Read error"),
  scan_failed: later("Scan failed"),
  job_failed: later("Job failed"),
  invalid_media: later("Not playable media"),
  request_expired: later("Request expired"),
  unrecognized_name: later("Unrecognized name"),
  invalid_sidecar: later("The file next to it cannot be read"),
  invalid_document: later("Unreadable document"),
  invalid_comic: later("Unreadable comic archive"),
  sample_decode_failed: later("Decode check failed"),
  no_media_stream: later("No playable stream"),
};
export const problem = (
  code?: string | null,
) => (code ? (said(problems[code]) ?? code.replace(/_/g, " ")) : "");

const actions: Record<string, string> = {
  "library.markers": later("Skip marker detection requested"),
  "library.refreshed": later("Library metadata refresh requested"),
  "metadata.refreshed": later("Item metadata refresh requested"),
  "metadata.undone": later("Metadata change undone"),
  "metadata.episode_order": later("Episode order changed"),
  "library.relocated": later("Library folder changed"),
  "library.path_added": later("Library folder added"),
  "library.path_updated": later("Library folder updated"),
  "library.path_deleted": later("Library folder removed"),
  "probe.requested": later("Media inspection requested"),
  "library.deleted": later("Library removed"),
  "user.deleted": later("Account deleted"),
  "user.limits": later("Account limits changed"),
  "user.permissions": later("Account rights changed"),
  "library.created": later("Library added"),
  "library.configured": later("Library settings changed"),
  "scan.requested": later("Scan requested"),
  "scan.started": later("Scan started"),
  "scan.completed": later("Scan completed"),
  "scan.failed": later("Scan failed"),
  "scan.cancelled": later("Scan cancelled"),
  "scan.interrupted": later("Scan interrupted"),
  "task.queued": later("Task queued"),
  "server.restart": later("Restarted the server"),
  "task.requested": later("Task run requested"),
  "task.completed": later("Task completed"),
  "task.failed": later("Task failed"),
  "task.cancelled": later("Task cancelled"),
  "task.interrupted": later("Task interrupted"),
  "queue.paused": later("Queue paused"),
  "queue.resumed": later("Queue resumed"),
  "account.password_changed": later("Own password changed"),
  "account.password_refused": later("Wrong password at a password change"),
  "account.sign_in_failed": later("Wrong password at sign-in"),
  "account.sessions_revoked": later("Other devices signed out"),
  "clean_up.requested": later("Clean-up started by hand"),
  "clean_up.configured": later("Days for missing files changed"),
  "network.addresses": later("Server addresses changed"),
  "secure.configured": later("Secure connections changed"),
  "router.configured": later("Port at the router changed"),
  "conversions.configured": later("Conversion settings changed"),
  "database.vacuum_requested": later("Database tidy-up requested"),
  "database.reindex_requested": later("Index rebuild requested"),
  "database.statements_reset": later("Query statistics reset"),
  "job.all_retried": later("Failed jobs retried"),
  "job.finished_removed": later("Finished jobs cleared"),
  "library.missing_removed": later("Missing files removed"),
  "library.short_song_hidden": later("Short song hidden"),
  "library.short_song_shown": later("Short song listed again"),
  "music_analysis.configured": later("Music analysis settings changed"),
  "music_analysis.models_requested": later("Analysis models requested"),
  "previews.configured": later("Trickplay setting changed"),
  "previews.queued": later("Trickplay queued"),
  "scan.all_cancelled": later("All scans cancelled"),
  "scan.all_requested": later("Scan of every library requested"),
  "video_cache.cleared": later("Converted video cleared"),
  "video_cache.configured": later("Converted video limit changed"),
  "job.retried": later("Job retried"),
  "job.cancel_requested": later("Job cancellation requested"),
  "schedule.configured": later("Schedule changed"),
  "logging.configured": later("Log level changed"),
  "metadata.retried": later("Title looked up again"),
  "metadata.selected": later("Metadata match chosen"),
  "metadata.rejected": later("Metadata match rejected"),
  "metadata.reopened": later("Metadata review reopened"),
  "metadata.title_edited": later("Title edited"),
  "metadata.title_reset": later("Title reset"),
  "metadata.rematched": later("New metadata match requested"),
  "metadata.original_requested": later("Original metadata requested"),
  "metadata.season_order": later("Episodes ordered by season"),
  "metadata.acoustid_requested": later("AcoustID connection started"),
  "metadata.acoustid_removed": later("AcoustID disconnected"),
  "metadata.absolute_order": later("Episodes ordered by absolute number"),
  "user.created": later("Account created"),
  "user.grants": later("Library access changed"),
  "user.role": later("Role changed"),
  "user.status": later("Account enabled state changed"),
  "user.password": later("Password reset"),
  "session.revoked": later("Session revoked"),
  "sonic.requested": later("Music analysis requested"),
  "playback.stopped": later("Playback stopped"),
  "work_window.configured": later("Work hours changed"),
  "library.file_assigned": later("File placed by hand"),
  "library.file_unassigned": later("File follows its name again"),
  "library.season_renumbered": later("Episodes moved in a season"),
  "library.season_renumber_undone": later("Moved episodes put back"),
  "library.season_numbering_kept": later("Season numbering confirmed"),
  "metadata.artwork_pinned": later("Artwork chosen"),
  "metadata.artwork_uploaded": later("Artwork uploaded"),
  "metadata.artwork_reset": later("Artwork reset"),
  "metadata.fields_edited": later("Details edited"),
  "metadata.fingerprint_requested": later("Recognition by sound requested"),
  "metadata.overview_edited": later("Description edited"),
  "metadata.overview_reset": later("Description reset"),
  "metadata.year_edited": later("Year edited"),
  "metadata.year_reset": later("Year reset"),
  "network.configured": later("Home networks changed"),
  "certificate.changed": later("Certificate changed"),
  "certificate.removed": later("Certificate removed"),
  "domain.changed": later("Domain of the server changed"),
  "domain.removed": later("Domain of the server removed"),
  "stream_limits.configured": later("Limits from outside changed"),
  "account.device_allowed": later("Device signed in with a code"),
  "account.first_administrator": later("First administrator created"),
  "app_password.created": later("App password created"),
  "job.rescued": later("Stuck job started again"),
  "job.waiting_removed": later("Waiting jobs removed"),
  "metadata.fix_started": later("Repair of matches started"),
  "metadata.kept": later("Metadata match kept"),
  "service_server.added": later("Plex server added"),
  "service_server.changed": later("Plex server changed"),
  "service_server.folders": later("Folders of a Plex server changed"),
  "service_server.removed": later("Plex server removed"),
  "subtitle.deleted": later("Subtitle deleted"),
  "subtitles.configured": later("Subtitle settings changed"),
  "translation.configured": later("Translation settings changed"),
};
export const action = (a: string) => said(actions[a]) ?? a;

const kindNames: Record<string, string> = {
  movies: later("Movies"),
  tv: "TV",
  anime: later("Anime"),
  music: later("Music"),
  music_videos: later("Music videos"),
  music_video: later("Music video"),
  books: later("Books"),
  audiobooks: later("Audiobooks"),
  library_scan: later("Library scan"),
  markers: later("Skip markers"),
  detect_markers: later("Find skip markers"),
  on_screen: later("Find out who is on screen"),
  save_beside: later("Save beside the media"),
  metadata_refresh: later("Metadata refresh"),
  maintenance: later("Maintenance"),
  probe: later("Queue check"),
  cleanup: later("Cleanup"),
  clean_up: later("Clean up"),
  missing_files: later("Missing files"),
  unused_data: later("Unused data"),
  sonic: later("Music analysis"),
  sonic_analysis: later("Music analysis"),
  artwork_warm: later("Prepare artwork"),
  track_fingerprint: later("Identify song by sound"),
  track_loudness: later("Measure loudness"),
  unmeasured_songs: later("Damaged songs"),
  video_trickplay: "Trickplay",
  video_keyframes: later("Find keyframes"),
  library_process: later("Process library"),
  library_probe: later("Read media files"),
  library_identify: later("Identify files"),
  metadata_matching: later("Match metadata"),
  library_purge: later("Remove library"),
  default: later("Default"),
  library: later("Library"),
  primary: later("Primary"),
  extra: later("Extra"),
  nfo: "NFO",
  plexmatch: later("Plexmatch"),
  artwork: later("Artwork"),
  subtitle: later("Subtitle"),
  lyrics: later("Lyrics"),
};
export const named = (k?: string | null) =>
  k ? (said(kindNames[k]) ?? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " ")) : "";

/** What each queue does, in the words of the Activity page. */
const queueNames: Record<string, string> = {
  library: later("Library scans"),
  library_processing: later("File details"),
  artwork: later("Artwork"),
  audio_preparation: later("Loudness"),
  sonic: later("Music analysis"),
  sonic_levels: later("Loudness of upcoming songs"),
  sonic_now: later("Analysis of upcoming songs"),
  video_preparation: "Trickplay",
  markers: later("Intros and credits"),
  beside: later("Saving beside the media"),
  maintenance: later("Cleanup and schedules"),
  default: later("Other work"),
};
export const queueName = (queue: string) => said(queueNames[queue]) ?? named(queue);

const playbackActions = (): Record<string, [string, Tone]> => ({
  direct: [t("Direct play"), "good"],
  remux: [t("Remux"), "accent"],
  convert_audio: [t("Audio conversion"), "fair"],
  transcode: [t("Transcode"), "fair"],
});
export const playbackAction = (a: string): [string, Tone] =>
  playbackActions()[a] ?? [a.replace(/_/g, " "), "quiet"];

const reasons: Record<string, string> = {
  container: later("container"),
  video_codec: later("video codec"),
  audio_codec: later("audio codec"),
  channels: later("audio channels"),
  bitrate: later("bitrate"),
  resolution: later("resolution"),
  hdr: later("HDR"),
  bit_depth: later("10-bit video"),
  device_video_codec: later("what this device cannot play"),
  device_hdr: later("a device without HDR"),
  device_bit_depth: later("a device without 10-bit video"),
  hls_video_format: later("HLS video format"),
};
export const reason = (r: string) => said(reasons[r]) ?? r.replace(/_/g, " ");

const engines: Record<string, string> = {
  software: later("Software"),
  video_toolbox: "VideoToolbox",
  nvidia: "NVIDIA",
  vaapi: "VA-API",
  quick_sync: later("Intel Quick Sync"),
  amf: later("Amd amf"),
};
export const engine = (e: string) => said(engines[e]) ?? e;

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
  if (day(at) === day(now)) return t("until {time}", { time: clock(at).slice(0, 5) });
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  return (day(at) === next.toDateString()
    ? t("until tomorrow")
    : t("until {time}", { time: when(new Date(at).toISOString()) }));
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
  if (ms >= 60000) return t("{n} min", { n: number(ms / 60000, 1) });
  if (ms >= 1000) return t("{n} s", { n: number(ms / 1000, ms < 10000 ? 1 : 0) });
  if (ms > 0 && ms < 0.01) return "<" + t("{n} ms", { n: number(0.01) });
  return t("{n} ms", { n: number(Number(ms.toFixed(ms < 1 ? 2 : ms < 10 ? 1 : 0))) });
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
export function cron(item: Timing, ahead = zone()): string | undefined {
  if (item.every === "hours") {
    return wrap(item.minute - ahead, 60) + (item.step > 1 ? " */" + item.step : " *") + " * * *";
  }
  const utc = item.hour * 60 + item.minute - ahead;
  const at = wrap(utc, 60) + " " + Math.floor(wrap(utc, minutesOfDay) / 60);
  const shift = Math.floor(utc / minutesOfDay);
  if (item.every === "day") return at + " * * *";
  if (item.every === "week") return at + " * * " + wrap(item.weekday + shift, 7);
  return shift ? undefined : at + " " + item.day + " * *";
}
const weekly = [
  later("Every Sunday at {time}"),
  later("Every Monday at {time}"),
  later("Every Tuesday at {time}"),
  later("Every Wednesday at {time}"),
  later("Every Thursday at {time}"),
  later("Every Friday at {time}"),
  later("Every Saturday at {time}"),
];
const field = (text: string) => (/^\d+$/.test(text) ? Number(text) : undefined);
/**
 * A UTC cron expression in words and local time: "Every hour at :17", "Every
 * day at 03:30". An expression without a simple reading comes back unchanged.
 */
export function cadence(expression: string, ahead = zone()) {
  const minutes = /^\*\/(\d+) \* \* \* \*$/.exec(expression.trim().replace(/\s+/g, " "))?.[1];
  if (minutes) return counted(Number(minutes), "Every {n} minutes", "Every {n} minutes");
  const item = timing(expression, ahead);
  if (!item) return expression;
  const time = pad(item.hour) + ":" + pad(item.minute);
  if (item.every === "hours") {
    return (item.step > 1
      ? counted(item.step, "Every {n} hours at :{minute}", "Every {n} hours at :{minute}", {
        minute: pad(item.minute),
      })
      : t("Every hour at :{minute}", { minute: pad(item.minute) }));
  }
  if (item.every === "day") return t("Every day at {time}", { time });
  if (item.every === "week") {
    return said(weekly[item.weekday], { time }) ?? "";
  }
  return t("Day {day} of each month at {time}", { day: item.day, time });
}

/** The states of a job that is not over. */
export const working = ["available", "pending", "scheduled", "retryable", "running"];
