// Read-only administration data for component, accessibility and screenshot tests.
// The separate server harness exercises administration writes against Heya.
import type {
  AdminLibrary,
  Attempt,
  Diagnostics,
  Playback,
  PlaybackPlan,
  ResourceSample,
  SonicLibrary,
  SupportReport,
  Event,
  Job,
  Lookup,
  Overview,
  QueueStatus,
  Run,
  Schedule,
  SignIn,
  User,
} from "../api/types";
import { browseAnswer, type Catalog } from "./browse";

export const origin = "http://heya.test:3070";
export const testToken = "0".repeat(32) + "f".repeat(32);

interface Request {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string | null;
}
interface Response {
  status?: number;
  body?: unknown;
  error?: string;
  delay?: number;
}

const films = "7b1d1c1e-0000-4000-8000-000000000001";
const music = "7b1d1c1e-0000-4000-8000-000000000002";
const owner = "a0000000-0000-4000-8000-000000000001";
const viewer = "a0000000-0000-4000-8000-000000000002";

export function serverState() {
  const libraries: AdminLibrary[] = [
    {
      id: films,
      name: "Films",
      kind: "movies",
      root_path: "/srv/media/Films",
      watch: true,
      scheduled: true,
      enrich: true,
      upstream: false,
      indexed: true,
      scanned_at: "2026-12-19 20:37:02.41+00",
      last_report: { files: 1284, identified: 1270, needs_review: 14, invalid_media: 2, invalid_sidecars: 0, added: 3, updated: 1, unchanged: 1280, missing: 0 },
      items: 1102,
      missing: 3,
      indexed_bytes: 18_402_113_200_000,
    },
    {
      id: music,
      name: "Music",
      kind: "music",
      root_path: "/srv/media/Music",
      watch: false,
      scheduled: false,
      enrich: false,
      upstream: false,
      indexed: false,
      scanned_at: "2026-12-18 09:12:44.03+00",
      last_report: { files: 9021, identified: 8990, needs_review: 31, invalid_media: 0, invalid_sidecars: 1 },
      items: 642,
      missing: 0,
      indexed_bytes: 412_550_000_000,
    },
  ];
  const queues: QueueStatus[] = [
    { name: "default", paused: false, registered: true, waiting: 0, running: 0, completed: 214, discarded: 0, cancelled: 0, oldest_wait_seconds: null },
    { name: "library", paused: false, registered: true, waiting: 1, running: 1, completed: 88, discarded: 1, cancelled: 2, oldest_wait_seconds: 42 },
    { name: "maintenance", paused: false, registered: true, waiting: 0, running: 0, completed: 301, discarded: 0, cancelled: 0, oldest_wait_seconds: null },
    { name: "markers", paused: false, registered: true, waiting: 0, running: 0, completed: 3, discarded: 0, cancelled: 0, oldest_wait_seconds: null },
    { name: "sonic", paused: false, registered: true, waiting: 1180, running: 2, completed: 7810, discarded: 3, cancelled: 0, oldest_wait_seconds: 640 },
  ];
  const jobs: Job[] = [
    { id: 912, queue: "library", kind: "library_scan", state: "running", attempt: 1, max_attempts: 3, created_at: "2026-12-19 21:50:01.2+00", scheduled_at: "2026-12-19 21:50:01.2+00", attempted_at: "2026-12-19 21:50:02.9+00", finalized_at: null, task: null, library_id: films, error_code: null },
    { id: 911, queue: "library", kind: "library_scan", state: "available", attempt: 0, max_attempts: 3, created_at: "2026-12-19 21:49:40.1+00", scheduled_at: "2026-12-19 21:49:40.1+00", attempted_at: null, finalized_at: null, task: null, library_id: music, error_code: null },
    { id: 905, queue: "library", kind: "library_scan", state: "discarded", attempt: 3, max_attempts: 3, created_at: "2026-12-19 18:02:10.0+00", scheduled_at: "2026-12-19 18:02:10.0+00", attempted_at: "2026-12-19 18:20:11.0+00", finalized_at: "2026-12-19 18:20:12.0+00", task: null, library_id: films, error_code: "root_offline" },
    { id: 901, queue: "maintenance", kind: "maintenance", state: "completed", attempt: 1, max_attempts: 1, created_at: "2026-12-19 17:17:00.0+00", scheduled_at: "2026-12-19 17:17:00.0+00", attempted_at: "2026-12-19 17:17:00.4+00", finalized_at: "2026-12-19 17:17:01.0+00", task: "cleanup", library_id: null, error_code: null },
  ];
  const scans: Attempt[] = [
    { id: 77, library_id: films, library: "Films", job_id: 912, stage: "inspecting", started_at: "2026-12-19 21:50:03.0+00", finished_at: null, total: 1290, processed: 516, error_code: null, report: null },
    { id: 76, library_id: films, library: "Films", job_id: 905, stage: "failed", started_at: "2026-12-19 18:20:11.2+00", finished_at: "2026-12-19 18:20:11.9+00", total: null, processed: 0, error_code: "root_offline", report: null },
    { id: 75, library_id: music, library: "Music", job_id: 880, stage: "completed", started_at: "2026-12-18 09:10:00.0+00", finished_at: "2026-12-18 09:12:44.0+00", total: 9021, processed: 9021, error_code: null, report: { files: 9021, added: 12, updated: 2, missing: 0 } },
  ];
  const schedules: Schedule[] = [
    { name: "cleanup", expression: "17 * * * *", enabled: true, next_run: "2026-12-19 22:17", last_run: "2026-12-19 21:17", state: "completed", affected: 4 },
    { name: "library_scan", expression: "37 * * * *", enabled: false, next_run: null, last_run: "2026-12-18 09:37", state: "completed", affected: 1 },
  ];
  const runs: Run[] = [
    { job_id: 901, name: "cleanup", queued_at: "2026-12-19 21:17:00.0+00", started_at: "2026-12-19 21:17:00.4+00", finished_at: "2026-12-19 21:17:01.0+00", state: "completed", affected: 4 },
    { job_id: 870, name: "library_scan", queued_at: "2026-12-18 09:37:00.0+00", started_at: "2026-12-18 09:37:00.5+00", finished_at: "2026-12-18 09:37:01.2+00", state: "completed", affected: 1 },
  ];
  const lookups: Lookup[] = [
    {
      id: "c0000000-0000-4000-8000-000000000001",
      library_id: films,
      kind: "movie",
      title: "Alien",
      enabled: true,
      state: "needs_selection",
      attempts: 1,
      request_id: "d0000000-0000-4000-8000-000000000001",
      entity_id: null,
      error_code: null,
      due: null,
      refresh_pending: false,
      refresh_error: null,
      candidates: [
        { candidate: "e0000000-0000-4000-8000-000000000001", kind: "movie", title: "Alien", date: "1979-05-25", id: null, musicbrainz: null },
        { candidate: "e0000000-0000-4000-8000-000000000002", kind: "movie", title: "Alien", date: "1992-02-14", id: null, musicbrainz: null },
      ],
    },
    {
      id: "c0000000-0000-4000-8000-000000000002",
      library_id: films,
      kind: "movie",
      title: "Untitled Home Video",
      enabled: true,
      state: "failed",
      attempts: 3,
      request_id: null,
      entity_id: null,
      error_code: "request_expired",
      due: null,
      refresh_pending: false,
      refresh_error: null,
      candidates: [],
    },
  ];
  const users: User[] = [
    { id: owner, username: "owner", admin: true, enabled: true, library_ids: [films, music], sessions: 2 },
    { id: viewer, username: "viewer", admin: false, enabled: true, library_ids: [films], sessions: 1 },
  ];
  const sessions: SignIn[] = [
    { id: "b0000000-0000-4000-8000-000000000001", user_id: owner, username: "owner", client_name: "Heya Desktop", current: true, created_at: "2026-12-19 21:40:00.0+00", expires_at: "2027-01-18 21:40:00.0+00", valid_tickets: 0 },
    { id: "b0000000-0000-4000-8000-000000000002", user_id: owner, username: "owner", current: false, created_at: "2026-12-12 08:00:00.0+00", expires_at: "2027-01-11 08:00:00.0+00", valid_tickets: 1 },
    { id: "b0000000-0000-4000-8000-000000000003", user_id: viewer, username: "viewer", current: false, created_at: "2026-12-18 19:22:00.0+00", expires_at: "2027-01-17 19:22:00.0+00", valid_tickets: 2 },
  ];
  const events: Event[] = Array.from({ length: 70 }, (_, i) => ({
    id: 500 - i,
    occurred_at: "2026-12-19 21:" + String(50 - Math.floor(i / 2)).padStart(2, "0") + ":00.0+00",
    actor_id: i % 3 ? owner : null,
    username: i % 3 ? "owner" : null,
    action: ["scan.started", "user.created", "queue.resumed", "task.completed", "metadata.selected"][i % 5],
    subject: String(1000 + i),
  }));
  const plan = (action: PlaybackPlan["action"], reasons: string[]): PlaybackPlan => ({
    action,
    container: "mkv",
    output: action === "transcode" ? {container:"mpegts",video_codec:"h264",height:1080,audio_codec:"aac",channels:2,kbps:6000} : null,
    video: 0,
    audio: 1,
    subtitle: null,
    video_codec: "hevc",
    audio_codec: action === "direct" ? "eac3" : "aac",
    copy_audio: action === "direct" || action === "remux",
    channels: action === "direct" ? 6 : 2,
    height: action === "transcode" ? 1080 : 2160,
    kbps: action === "transcode" ? 6000 : 41200,
    duration_ms: 7_020_000,
    tone_map: action === "transcode",
    deinterlace: false,
    reasons,
    workload: "video/hevc/yuv420p10le/3840x2160/smpte2084/h264/1080/6000",
  });
  const playback: Playback[] = [
    { id: "90000000-0000-4000-8000-000000000001", file_id: "91000000-0000-4000-8000-000000000001", title: "The Arrival", client_name: "Living room", username: "viewer", created_at: "2026-12-19 21:31:00.0+00", last_read_at: "2026-12-19 21:51:58.0+00", expires_at: "2026-12-20 01:31:00.0+00", plan: plan("transcode", ["hdr", "resolution", "bitrate"]), last_segment: 214, last_segment_kbps: 5432, seeks: 3, delivered_bytes: 912_000_000, decoder: "hevc_videotoolbox", encoder: "h264_videotoolbox", error_code: null },
    { id: "90000000-0000-4000-8000-000000000002", file_id: "91000000-0000-4000-8000-000000000002", username: "owner", created_at: "2026-12-19 21:45:00.0+00", last_read_at: "2026-12-19 21:52:01.0+00", expires_at: "2026-12-20 01:45:00.0+00", plan: plan("direct", []), last_segment: null, seeks: 0, delivered_bytes: 2_410_000_000, decoder: null, encoder: null, error_code: null },
  ];
  const hardware: Diagnostics = {
    devices: [
      { id: "software", index: 0, name: "CPU (libavcodec)", engine: "software", decode: true, encode: true },
      { id: "videotoolbox", index: 0, name: "Apple M2 Max", engine: "video_toolbox", decode: true, encode: true },
    ],
    benchmarks: {
      "video/hevc/yuv420p10le/3840x2160/smpte2084/h264/1080/6000": [
        { decoder: "hevc_videotoolbox", encoder: "h264_videotoolbox", elapsed_ms: 412, usable: true },
        { decoder: "hevc", encoder: "h264_videotoolbox", elapsed_ms: 1180, usable: true },
        { decoder: "hevc", encoder: "libx264", elapsed_ms: 3920, usable: true },
      ],
    },
    active: { videotoolbox: 1 },
    cooling_down: 0,
  };
  const sonic: SonicLibrary[] = [
    { library_id: music, name: "Music", scheduled: true, pending: false, eligible: 9021, analyzed: 7810, failed: 3, queued: 1180, mean_ms: 2140, latest_provider: "CoreML (Neural Engine)", latest_timings: { cpu: { us: 9120, verified: true }, coreml: { us: 2310, cosine: 0.9991, verified: true } } },
  ];
  const http = "p0000000-0000-4000-8000-000000000001";
  const worker = "p0000000-0000-4000-8000-000000000002";
  const resources: ResourceSample[] = [http, worker].flatMap((instance, n) =>
    Array.from({ length: 24 }, (_, i) => ({
      instance_id: instance,
      sampled_at: "2026-12-19 21:" + String(40 + Math.floor(i / 2)).padStart(2, "0") + ":" + (i % 2 ? "30" : "00") + "+00",
      cpu_percent: i === 0 ? null : n ? 120 + ((i * 37) % 160) : 4 + ((i * 7) % 12),
      resident_bytes: (n ? 820 : 96) * 1_000_000 + i * 2_000_000,
      total_bytes: 64_000_000_000,
      available_bytes: 31_000_000_000 - i * 50_000_000,
      video_jobs: n && i > 18 ? 2 : 0,
    })),
  );
  const report: SupportReport = {
    version: "0.3.0",
    os: "macos",
    architecture: "aarch64",
    ffmpeg: true,
    ffprobe: true,
    model_version: "discogs-effnet-bs64-1",
    video_candidates: ["software", "video_toolbox"],
    services: {
      observed_at: "2026-12-19 21:52:00+00",
      http_processes: 1,
      workers: 1,
      schedulers: 1,
      database_bytes: 1_240_000_000,
      migration: 9,
      scan_errors_24h: 1,
      playback_errors: 0,
      sonic_errors: 3,
      sonic_profiles: 7810,
      pending_snapshots: 3,
      failed_snapshots: 0,
      peak_cpu_percent: 278.5,
      peak_resident_bytes: 866_000_000,
    },
    library: { libraries: 2, files: 10305, identified: 10260, needs_review: 45, invalid_media: 2, invalid_sidecars: 1 },
    queue: { waiting: 1181, running: 3, discarded: 4 },
  };
  return {
    resources,
    report,
    playback,
    hardware,
    sonic,
    libraries,
    roots: ["/srv/media"],
    queues,
    jobs,
    scans,
    schedules,
    runs,
    lookups,
    users,
    sessions,
    events,
    observed: 0,
    /** What the account can browse: nothing unless a test adds it. */
    catalog: { libraries: [], items: [] } as Catalog,
  };
}
export type ServerState = ReturnType<typeof serverState>;

function overview(s: ServerState): Overview {
  s.observed++;
  return {
    observed_at: "2026-12-19 21:52:" + String(s.observed % 60).padStart(2, "0") + ".000000+00",
    traffic: { requests: 18240 + s.observed * 7, client_errors: 31, server_errors: 0, active_transfers: 2, transfers: 412, media_bytes_read: 94_310_000_000 },
    stats: {
      service: "heya",
      version: "0.3.0",
      queue: { waiting: 1, running: 1, discarded: 1 },
      library: { libraries: 2, files: 10305, identified: 10260, needs_review: 45, invalid_media: 2, invalid_sidecars: 1 },
      schedules: s.schedules,
    },
    processes: [
      { id: "p0000000-0000-4000-8000-000000000001", version: "0.3.0", http: true, worker: false, cron: false, metadata_configured: false, started_at: "2026-12-19 08:00:00+00", last_seen_seconds: 2, online: true },
      { id: "p0000000-0000-4000-8000-000000000002", version: "0.3.0", http: false, worker: true, cron: true, metadata_configured: true, started_at: "2026-12-19 08:00:01+00", last_seen_seconds: 4, online: true },
      { id: "p0000000-0000-4000-8000-000000000003", version: "0.2.9", http: false, worker: true, cron: false, metadata_configured: false, started_at: "2026-12-18 08:00:01+00", last_seen_seconds: 3600, online: false },
    ],
    database: { postgres_version: "18.1", size_bytes: 1_240_000_000, migration: 7, connections: 6, idle: 4 },
    counts: { users: s.users.length, sessions: s.sessions.length, running_scans: s.scans.filter((a) => !a.finished_at).length, failed_scans_24h: 1 },
    queues: s.queues,
    metadata: {
      connected_before: true,
      completed_cursor: 4410,
      catalog_cursor: 99120,
      next_poll: "2026-12-19 21:53:00+00",
      last_sync_at: "2026-12-19 21:51:30+00",
      last_activity_at: "2026-12-19 21:51:30+00",
      last_error_at: null,
      last_activity: null,
      pending_snapshots: 3,
      failed_snapshots: 0,
      lookup_counts: { ready: 1180, needs_selection: 1, failed: 1, queued: 4 },
    },
    activity: s.events.slice(0, 15),
  };
}

function page<T>(list: T[], q: URLSearchParams, idOf: (t: T) => number) {
  const before = q.get("before");
  const limit = Number(q.get("limit") ?? 50);
  return list.filter((t) => !before || idOf(t) < Number(before)).slice(0, limit);
}

function answer(s: ServerState, r: Request): Response {
  const url = new URL(r.url);
  const path = url.pathname;
  const q = url.searchParams;
  const signed = r.headers.authorization === "Bearer " + testToken || r.headers.Authorization === "Bearer " + testToken;
  if (!signed) return { status: 401, body: { code: "invalid_session" } };
  if (r.method === "GET" && path === "/v1/sessions/current") return { body: { id: owner, username: "owner", admin: true } };
  if (r.method === "GET" && path === "/v1/libraries") return { body: s.catalog.libraries };
  const browsed = browseAnswer(s.catalog, { ...r, body: r.body ?? null });
  if (browsed) return browsed;
  const missing = { status: 404, body: { code: "not_found" } };
  if (r.method !== "GET" || !path.startsWith("/v1/admin/")) return missing;

  switch (path.slice("/v1/admin/".length)) {
    case "overview": return { body: overview(s) };
    case "activity": return { body: page(s.events, q, (e) => e.id) };
    case "roots": return { body: s.roots };
    case "libraries": return { body: s.libraries.map((l) => {
      const last = s.scans.find((a) => a.library_id === l.id);
      return { ...l, last_attempt_id: last?.id, last_stage: last?.stage, last_error_code: last?.error_code };
    }) };
    case "scans": {
      const rows = s.scans.filter((a) =>
        (q.get("active") !== "true" || !a.finished_at) &&
        (!q.has("job_id") || a.job_id === Number(q.get("job_id"))) &&
        (!q.has("library_id") || a.library_id === q.get("library_id")),
      );
      return { body: page(rows, q, (a) => a.id) };
    }
    case "queues": return { body: s.queues };
    case "jobs": {
      const rows = s.jobs.filter((job) =>
        (["queue", "kind", "state"] as const).every((field) => !q.has(field) || job[field] === q.get(field)),
      );
      return { body: page(rows, q, (j) => j.id) };
    }
    case "schedules": return { body: s.schedules };
    case "runs": return { body: page(s.runs, q, (x) => x.job_id) };
    case "metadata": {
      const rows = s.lookups.filter((item) =>
        (!q.has("state") || item.state === q.get("state")) &&
        (!q.has("library_id") || item.library_id === q.get("library_id")),
      );
      const offset = Number(q.get("offset") ?? 0);
      return { body: rows.slice(offset, offset + Number(q.get("limit") ?? 50)) };
    }
    case "resources": return { body: s.resources };
    case "diagnostics": return { body: s.report };
    case "hardware": return { body: s.hardware };
    case "playback": return { body: s.playback };
    case "sonic": return { body: s.sonic };
    case "users": return { body: s.users };
    case "sessions": return { body: s.sessions };
    default: return missing;
  }
}

/** `open()`'s `network` option for a stand-in server at `origin`. */
export function network(s: ServerState) {
  const route = (r: Request) => answer(s, r);
  return Object.fromEntries(["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => [m + " " + origin + "/*", route]));
}
/** `open()`'s `storage` option for an app already signed in to the stand-in server. */
export const signedInStorage = { "heya.server": origin, "heya.token": testToken, "heya.username": "owner" };
