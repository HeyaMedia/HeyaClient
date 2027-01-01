// Administration data for component, accessibility and screenshot tests.
// Library and folder forms use the same request and response shapes as Heya.
import type { DomainAnswer, SetCloudflare } from "../api/domain";
import type { StreamLimits } from "../api/outside";
import type { RouterPort, SetRouterPort } from "../api/router";
import type { SecureConnections } from "../api/secure";
import type { Schema } from "../api/client";
import { kinds } from "../api/types";
import type {
  AdminLibrary,
  Attempt,
  Diagnostics,
  Event,
  Issue,
  Job,
  LibraryPath,
  Lookup,
  Overview,
  Playback,
  PlaybackPlan,
  QueueStatus,
  ResourceSample,
  Run,
  Schedule,
  SignIn,
  SonicLibrary,
  SupportReport,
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
const shows = "7b1d1c1e-0000-4000-8000-000000000005";
const archive = "7b1d1c1e-0000-4000-8000-000000000006";
export const fixtureId = (id: number) =>
  "019b0000-0000-7000-8000-" + id.toString(16).padStart(12, "0");
const filmPath = fixtureId(1);
const musicPath = fixtureId(2);
const showShare = fixtureId(3);
const showLocal = fixtureId(4);
const archivePath = fixtureId(5);
const http = fixtureId(601);
const worker = fixtureId(602);
const retiredWorker = fixtureId(603);
const owner = "a0000000-0000-4000-8000-000000000001";
const viewer = "a0000000-0000-4000-8000-000000000002";

/** A day of load by quarter hours, or another range. The server was off for a while. */
function loadHistory(range: string): Schema["ServerHistory"] {
  const [step, amount] =
    ({ hour: [60, 60], week: [7200, 84], month: [21600, 124] } as Record<string, number[]>)[
      range
    ] ?? [900, 96];
  const now = Math.floor(Date.now() / 1000 / step) * step;
  const points = Array.from({ length: amount }, (_, i) => ({
    at: new Date((now - (amount - 1 - i) * step) * 1000).toISOString(),
    cpu_percent: 22 + 14 * Math.sin(i / 8) + (i % 17 === 0 ? 30 : 0),
    memory_used_bytes: 31e9 + 4e9 * Math.sin(i / 20),
    memory_total_bytes: 64e9,
    disk_read_bytes_per_second: Math.max(0, 40e6 * Math.sin(i / 11)),
    disk_write_bytes_per_second: 2e6,
    network_in_bytes_per_second: 1e6,
    network_out_bytes_per_second: Math.max(0, 9e6 * Math.sin(i / 14)),
    streams: i % 30 > 20 ? 2 : 0,
    conversions: i % 30 > 25 ? 1 : 0,
    requests: i % 23 ? 240 : 0,
    median_ms: i % 23 ? 9 : null,
    slow_ms: i % 23 ? 60 + 45 * Math.sin(i / 6) : null,
  }));
  return {
    step_seconds: step,
    points: points.filter((_, i) => i < amount * 0.4 || i > amount * 0.5),
  };
}

function jobHours(hours: number): Schema["JobHour"][] {
  const now = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  return Array.from({ length: hours }, (_, i) => ({
    at: new Date(now - (hours - 1 - i) * 3_600_000).toISOString(),
    queue: i % 2 ? "library" : "maintenance",
    done: Math.round(400 + 380 * Math.sin(i / 3)),
    failed: i % 9 ? 0 : 40,
  }));
}

function loadSamples(): Schema["LoadSample"][] {
  const end = Date.parse("2026-12-19T21:52:00Z");
  return Array.from({ length: 240 }, (_, i) => ({
    at: new Date(end - (239 - i) * 15_000).toISOString(),
    cpu_percent: 14 + 8 * Math.sin(i / 9) + (i > 130 ? 34 + 9 * Math.sin(i / 3) : 0),
    memory_used_bytes: 31e9 + 2.2e9 * Math.sin(i / 40) + (i > 130 ? 3e9 : 0),
    memory_total_bytes: 64e9,
    media_bytes_per_second: i > 130 ? 5.6e6 + 1.4e6 * Math.sin(i / 2) : i > 60 && i < 90 ? 2e6 : 0,
    requests: 12,
    streams: i > 185 ? 2 : i > 130 ? 1 : 0,
    video_jobs: i > 130 ? 1 : 0,
  }));
}

function trafficReport(): Schema["TrafficReport"] {
  const end = Date.parse("2026-12-19T21:52:00Z");
  const route = (
    method: string,
    route: string,
    requests: number,
    median_ms: number,
    slow_ms: number,
    client_errors = 0,
    server_errors = 0,
  ) => ({ method, route, requests, median_ms, slow_ms, client_errors, server_errors });
  return {
    totals: {
      requests: 48_211,
      client_errors: 312,
      server_errors: 3,
      active_transfers: 2,
      transfers: 5120,
      media_bytes_read: 412e9,
    },
    requests: {
      waiting: 3,
      median_ms: 8,
      slow_ms: 181,
      minutes: Array.from({ length: 60 }, (_, i) => ({
        at: new Date(end - (59 - i) * 60_000).toISOString(),
        requests: Math.round(60 + 42 * Math.sin(i / 5) + (i > 40 ? 90 : 0)),
        client_errors: i % 17 ? 0 : 2,
        server_errors: i === 44 ? 3 : 0,
        median_ms: 8,
        slow_ms: 120 + 70 * Math.sin(i / 4) + (i === 44 ? 900 : 0),
      })),
      routes: [
        route("GET", "/v1/items/{id}/artwork/{role}", 31_402, 2.8, 22.6, 118),
        route("GET", "/v1/files/{id}/content", 5120, 5.7, 45.3),
        route("PUT", "/v1/players/current", 4210, 4, 11.3),
        route("GET", "/v1/browse", 1903, 32, 181),
        route("POST", "/v1/browse/resolve", 1204, 22.6, 90.5),
        route("GET", "/v1/items/{id}", 960, 45.3, 256, 12),
        route("GET", "/v1/search", 311, 128, 1024),
        route("POST", "/v1/sonic/mixes", 44, 724, 2896, 0, 3),
        route("POST", "/v1/sessions", 21, 90.5, 128, 9),
        route("", "", 173, 0.25, 0.35, 173),
      ],
    },
    listeners: [
      { account_id: owner, username: "owner", streams: 3 },
      { account_id: viewer, username: "viewer", streams: 1 },
    ],
    sign_ins: {
      accepted: 12,
      failed: 11,
      limited: 2,
      recent: [
        {
          at: "2026-12-19T21:40:00Z",
          username: "viewer",
          address: "192.168.1.42",
          client_name: "Living room",
          limited: true,
        },
        {
          at: "2026-12-19T21:39:00Z",
          username: null,
          address: "203.0.113.9",
          client_name: null,
          limited: false,
        },
      ],
    },
  };
}

function storageReport(): Schema["StorageReport"] {
  const library = (n: number, name: string, kind: string, files: number, size: number) => ({
    id: "70000000-0000-4000-8000-00000000000" + n,
    name,
    kind,
    files,
    bytes: size,
  });
  return {
    data_path: "/srv/heya",
    backup: { last_at: "2024-05-02T03:30:00Z", overdue: false },
    measured_at: "2026-12-19 21:50:00.0+00",
    database_bytes: 1_240_000_000,
    folders: [
      { name: "artwork", bytes: 6_410_000_000, files: 48_211 },
      { name: "video", bytes: 4_900_000_000, files: 812 },
      { name: "previews-v1", bytes: 1_730_000_000, files: 640 },
      { name: "models", bytes: 912_000_000, files: 7 },
      { name: "backups", bytes: 240_000_000, files: 2 },
      { name: "metadata", bytes: 96_000_000, files: 3_310 },
    ],
    disks: [
      { mount: "/", total_bytes: 994e9, available_bytes: 312e9, data: true, libraries: [] },
      {
        mount: "/srv/media",
        total_bytes: 16e12,
        available_bytes: 210e9,
        data: false,
        libraries: ["Films", "Music", "Shows"],
      },
    ],
    libraries: [
      library(1, "Films", "movies", 1184, 9.4e12),
      library(2, "Shows", "tv", 5210, 4.9e12),
      library(3, "Music", "music", 9021, 612e9),
      library(4, "Archive", "movies", 0, 0),
    ],
  };
}

function logLines(): Schema["Line"][] {
  const rows: [Schema["Severity"], string, string, string][] = [
    ["info", "heya::http", "request", "method=GET path=/v1/home status=200 elapsed_ms=18"],
    ["info", "heya::library::scan", "scan started", "library=Films"],
    ["warn", "heya::metadata", "lookup will be retried", "attempt=2 error=timed out"],
    ["info", "heya::http::playback", "stream opened", "action=transcode encoder=h264_videotoolbox"],
    ["error", "heya::library::scan", "scan failed", "library=Films error=Library folder offline"],
    ["info", "heya::scheduler", "task queued", "task=cleanup"],
    ["info", "heya::sonic", "track analyzed", "elapsed_ms=2140"],
  ];
  return Array.from({ length: 140 }, (_, i) => {
    const [level, source, message, details] = rows[i % rows.length];
    return {
      sequence: 140 - i,
      at: new Date(Date.parse("2026-12-19T21:52:00Z") - i * 7_300).toISOString(),
      level,
      part: source.split("::")[1],
      source,
      message,
      details,
    };
  });
}

/** Lines from a level up that hold the asked text and part. */
function matchingLines(lines: Schema["Line"][], q: URLSearchParams) {
  const order = ["debug", "info", "warn", "error"];
  const least = order.indexOf(q.get("level") ?? "info");
  const text = (q.get("q") ?? "").toLowerCase();
  const part = q.get("part");
  return lines.filter((line) =>
    order.indexOf(line.level) >= least && (!part || line.part === part) &&
    (line.message + line.details + line.source).toLowerCase().includes(text)
  );
}

function logSummary(all: Schema["Line"][], q: URLSearchParams): Schema["Summary"] {
  const step = 60_000;
  const lines = matchingLines(all, q);
  const buckets = new Map<number, Schema["Bucket"]>();
  const parts = new Map<string, number>();
  const repeated = new Map<string, Schema["Repeated"]>();
  for (const line of all) parts.set(line.part, (parts.get(line.part) ?? 0) + 1);
  for (const line of lines) {
    const at = Math.floor(Date.parse(line.at) / step) * step;
    const bucket = buckets.get(at) ??
      { at: new Date(at).toISOString(), debug: 0, info: 0, warn: 0, error: 0 };
    if (line.level in bucket) bucket[line.level as "info"]++;
    buckets.set(at, bucket);
    const key = line.level + line.message;
    const { level, part, message, details } = line;
    const same = repeated.get(key) ?? { level, part, message, details, last_at: line.at, count: 0 };
    same.count++;
    repeated.set(key, same);
  }
  return {
    step_seconds: step / 1000,
    buckets: [...buckets.values()].reverse(),
    parts: [...parts].map(([name, lines]) => ({ name, lines })),
    repeated: [...repeated.values()].sort((a, b) => b.count - a.count),
  };
}

/** Conversions, converted video, previews, analysis models and the database. */
function engineState() {
  return {
    conversions: {
      active_jobs: 1,
      video_jobs: 6,
      engine: "auto",
      engines: [{
        id: "videotoolbox",
        index: 0,
        name: "Apple M2 Max",
        engine: "video_toolbox",
        decode: true,
        encode: true,
      }],
    } as Schema["Conversions"],
    cache: {
      size_bytes: 3_120_000_000,
      files: 1840,
      limit_bytes: 5_368_709_120,
      limit_source: "default",
    } as Schema["VideoCache"],
    previews: {
      generation: "on_demand",
      libraries: [
        {
          library_id: films,
          name: "Films",
          kind: "movies",
          ready: 412,
          beside: 400,
          made: 12,
          missing: 574,
          eligible: 986,
          failed: 4,
          dropped: 0,
          uncounted: 0,
        },
        // As a server before 0.1.8 answers.
        {
          library_id: shows,
          name: "Shows",
          kind: "tv",
          ready: 2210,
          eligible: 2210,
          failed: 0,
          dropped: 0,
          uncounted: 0,
        },
      ],
    } as Schema["Previews"],
    markers: {
      online_markers: false,
      libraries: [
        { library_id: films, videos: 986, chapters: 210, detected: 31, online: 45 },
        { library_id: shows, videos: 2210, chapters: 1400, detected: 640, online: 20 },
      ],
    } as Schema["SkipMarkers"],
    analysis: {
      tracks_at_once: 1,
      default_tracks_at_once: 4,
      most_tracks_at_once: 32,
      memory_gb: 4,
      default_memory_gb: 4,
      models: [
        {
          name: "discogs-effnet-bs64",
          purpose: "Genre, style and similar songs",
          installed: true,
          size_bytes: 18_400_000,
          size_exact: true,
        },
        {
          name: "clap-htsat-unfused",
          purpose: "Search by description",
          installed: false,
          size_bytes: 615_000_000,
          size_exact: true,
        },
      ],
      libraries: [{ library_id: music, name: "Music", tracks: 9021, with_text_embedding: 3120 }],
    } as Schema["MusicAnalysis"],
    casting: null as string | null,
    castDevices: [{
      id: "ca000000-0000-4000-8000-000000000001",
      name: "Living room TV",
      model: "Chromecast",
      address: "192.168.1.30",
      port: 8009,
      video: true,
      by_hand: false,
      everyone: true,
      accounts: [],
      seen_at: "2026-12-27T18:00:00Z",
    }] as Schema["CastDevice"][],
    addresses: {
      found: [{ url: "http://192.168.1.10:3070", place: "home" }],
      container: false,
      own: [],
      revision: 1,
    } as Schema["ServerAddresses"],
    /** Undefined for a server from before 0.1.14. `refusal` is the code that new files get. */
    certificate: { certificate: null, problem: null } as Schema["ServerCertificate"] | undefined,
    certificateRefusal: "",
    /** The domain that the server gets a certificate for. Undefined for a server before 0.1.14. */
    domain: undefined as DomainAnswer | undefined,
    /** What the pretended Cloudflare has for the domain already. */
    records: "",
    /** Undefined for a server before 0.1.14. */
    secure: undefined as SecureConnections | undefined,
    /** Undefined for a server before 0.1.14. */
    router: undefined as RouterPort | undefined,
    /** Undefined for a server before 0.1.14. */
    limits: undefined as StreamLimits | undefined,
    /** What heya.media finds, or the status and code that a check gets instead. */
    reach: { address: "203.0.113.7", open: true, same_address: false } as
      | Schema["Reach"]
      | [number, string],
    cleanUp: cleanUpState(),
    questions: [] as Schema["CleanUpQuestion"][],
    /** The code that a start or an answer of the clean-up gets instead. */
    cleanUpRefusal: undefined as string | undefined,
    database: {
      size_bytes: 1_240_000_000,
      cache_hit_rate: 0.9934,
      groups: [
        { name: "music", bytes: 610_000_000 },
        { name: "catalog", bytes: 380_000_000 },
        { name: "metadata", bytes: 190_000_000 },
        { name: "activity", bytes: 34_000_000 },
        { name: "jobs", bytes: 16_000_000 },
        { name: "other", bytes: 10_000_000 },
      ],
      tables: [
        {
          name: "sonic_analysis",
          rows_estimate: 7810,
          table_bytes: 402_000_000,
          index_bytes: 188_000_000,
          dead_rows: 1204,
          last_vacuum: "2026-12-19T03:12:00Z",
        },
        {
          name: "library_files",
          rows_estimate: 10305,
          table_bytes: 9_400_000,
          index_bytes: 6_100_000,
          dead_rows: 88,
          last_vacuum: null,
        },
      ],
      vacuum: null,
    } as Schema["AdminDatabase"],
    indexes: {
      indexes: [
        {
          name: "sonic_analysis_embedding_idx",
          table: "sonic_analysis",
          bytes: 154_000_000,
          valid: true,
        },
        { name: "library_files_pkey", table: "library_files", bytes: 2_100_000, valid: false },
      ],
      reindex: null,
    } as Schema["DatabaseIndexes"],
    ageRatings: { country: "US" } as Schema["AgeRatings"],
    discovery: {
      enabled: false,
      announcing: false,
      state: "off",
      jellyfin: "off",
      contained: false,
      name: "Living room",
    },
    network: {
      home: [],
      home_usual: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10"],
      proxies: [],
      you: { address: "192.168.1.5", home: true, proxy: null },
      ignored_proxy: { address: "10.0.0.7", at: "2026-12-19T20:00:00Z" },
      revision: 3,
    } as Schema["Network"],
    workers: [
      { queue: "library", workers: 1, default: 1, max: 4 },
      { queue: "artwork", workers: 2, default: 4, max: 16 },
    ] as Schema["QueueWorkers"][],
  };
}

/** As on a large server: many songs are gone for good, and no question is open. */
function cleanUpState(): Schema["CleanUp"] {
  const night = new Date();
  night.setDate(night.getDate() - 1);
  night.setHours(3, 30, 0, 0);
  const last_run_at = night.toISOString();
  const part = (
    id: Schema["CleanUpPartId"],
    more: Partial<Schema["CleanUpPart"]>,
  ): Schema["CleanUpPart"] => ({
    id,
    titles: null,
    files: null,
    bytes: null,
    last_run_at,
    last_result: { titles: null, files: null, bytes_freed: 0, failed: false },
    running: false,
    size_before: null,
    size_after: null,
    kinds: [],
    ...more,
  });
  return {
    parts: [
      part("missing_files", {
        titles: 1441,
        files: 1441,
        last_result: { titles: 12, files: 14, bytes_freed: null, failed: false },
      }),
      part("unused_data", {
        files: 18_310,
        bytes: 4_200_000_000,
        kinds: [
          { kind: "beside_media", files: 912, bytes: 5_100_000_000 },
          { kind: "seek_previews", files: 640, bytes: 3_900_000_000 },
          { kind: "loudness_curves", files: 17_600, bytes: 290_000_000 },
          { kind: "converted_subtitles", files: 70, bytes: 10_000_000 },
        ],
      }),
      part("optimize_database", {
        bytes: 8_200_000_000,
        size_before: 8_900_000_000,
        size_after: 8_200_000_000,
        last_result: { titles: null, files: null, bytes_freed: 700_000_000, failed: false },
      }),
      part("trash", {
        titles: 3,
        files: 41,
        bytes: 1_300_000_000,
        last_run_at: null,
        last_result: null,
      }),
    ],
    last_run_at,
    bytes_freed: 700_000_000,
    running: false,
    next_run_at: new Date(night.getTime() + 2 * 86_400_000).toISOString(),
    missing_days: 30,
  };
}

export function serverState() {
  const libraries: AdminLibrary[] = [
    {
      id: films,
      name: "Films",
      kind: "movies",
      paths: [{ id: filmPath, storage: "local", path: "/srv/media/Films", has_credentials: false }],
      scheduled: true,
      enrich: true,
      detect_markers: false,
      use_local_data: true,
      auto_collections: true,
      on_screen: true,
      save_pictures: false,
      save_nfo: false,
      metadata_refresh_days: 0,
      metadata_language: "en-US",
      watch: false,
      watch_status: { state: "off" },
      shares_folders_with: [],
    },
    {
      id: music,
      name: "Music",
      kind: "music",
      paths: [{
        id: musicPath,
        storage: "local",
        path: "/srv/media/Music",
        has_credentials: false,
      }],
      scheduled: false,
      enrich: false,
      detect_markers: false,
      use_local_data: true,
      auto_collections: true,
      on_screen: true,
      save_pictures: false,
      save_nfo: false,
      metadata_refresh_days: 0,
      metadata_language: "en-US",
      watch: false,
      watch_status: { state: "off" },
      shares_folders_with: [],
    },
    {
      id: shows,
      name: "Shows",
      kind: "tv",
      paths: [
        {
          id: showShare,
          storage: "smb",
          path: "TV Shows",
          host: "nas.local",
          share: "media",
          port: 445,
          has_credentials: true,
        },
        { id: showLocal, storage: "local", path: "/srv/media/Shows", has_credentials: false },
      ],
      scheduled: true,
      enrich: true,
      detect_markers: false,
      use_local_data: true,
      auto_collections: true,
      on_screen: true,
      save_pictures: false,
      save_nfo: false,
      metadata_refresh_days: 0,
      metadata_language: "en-US",
      watch: false,
      watch_status: { state: "off" },
      shares_folders_with: [],
    },
    {
      id: archive,
      name: "Archive",
      kind: "movies",
      paths: [{
        id: archivePath,
        storage: "smb",
        path: "Films",
        host: "offline.local",
        port: 4450,
        share: "backup",
        has_credentials: false,
      }],
      scheduled: false,
      enrich: false,
      detect_markers: false,
      use_local_data: true,
      auto_collections: true,
      on_screen: true,
      save_pictures: false,
      save_nfo: false,
      metadata_refresh_days: 0,
      metadata_language: "en-US",
      watch: false,
      watch_status: { state: "off" },
      shares_folders_with: [],
    },
  ];
  const issues: Issue[] = [
    {
      id: fixtureId(21),
      library_path_id: filmPath,
      path: "Missing.mkv",
      class: "primary",
      status: "missing",
      missing: true,
    },
    {
      id: fixtureId(22),
      library_path_id: showShare,
      path: "Pilot.mkv",
      class: "primary",
      status: "error",
      missing: false,
      issue: "inspection_failed",
    },
    {
      id: fixtureId(23),
      library_path_id: showLocal,
      path: "Pilot.nfo",
      class: "sidecar",
      status: "ok",
      missing: false,
      issue: "invalid_sidecar",
    },
  ];
  const queues: QueueStatus[] = [
    {
      name: "default",
      paused: false,
      paused_with_all: false,
      registered: true,
      waiting: 0,
      running: 0,
      completed: 214,
      discarded: 0,
      cancelled: 0,
      oldest_wait_seconds: null,
    },
    {
      name: "library",
      paused: false,
      paused_with_all: false,
      registered: true,
      waiting: 1,
      running: 1,
      completed: 88,
      discarded: 1,
      cancelled: 2,
      oldest_wait_seconds: 42,
    },
    {
      name: "maintenance",
      paused: false,
      paused_with_all: false,
      registered: true,
      waiting: 0,
      running: 0,
      completed: 301,
      discarded: 0,
      cancelled: 0,
      oldest_wait_seconds: null,
    },
    {
      name: "markers",
      paused: false,
      paused_with_all: false,
      registered: true,
      waiting: 0,
      running: 0,
      completed: 3,
      discarded: 0,
      cancelled: 0,
      oldest_wait_seconds: null,
    },
    {
      name: "sonic",
      paused: false,
      paused_with_all: false,
      registered: true,
      waiting: 1180,
      running: 2,
      completed: 7810,
      discarded: 3,
      cancelled: 0,
      oldest_wait_seconds: 640,
    },
  ];
  const jobs: Job[] = [
    {
      id: 912,
      queue: "library",
      kind: "library_scan",
      state: "running",
      attempt: 1,
      max_attempts: 3,
      created_at: "2026-12-19 21:50:01.2+00",
      scheduled_at: "2026-12-19 21:50:01.2+00",
      attempted_at: "2026-12-19 21:50:02.9+00",
      finalized_at: null,
      task: null,
      library_id: films,
      error_code: null,
    },
    {
      id: 911,
      queue: "library",
      kind: "library_scan",
      state: "available",
      attempt: 0,
      max_attempts: 3,
      created_at: "2026-12-19 21:49:40.1+00",
      scheduled_at: "2026-12-19 21:49:40.1+00",
      attempted_at: null,
      finalized_at: null,
      task: null,
      library_id: music,
      error_code: null,
    },
    {
      id: 905,
      queue: "library",
      kind: "library_scan",
      state: "discarded",
      attempt: 3,
      max_attempts: 3,
      created_at: "2026-12-19 18:02:10.0+00",
      scheduled_at: "2026-12-19 18:02:10.0+00",
      attempted_at: "2026-12-19 18:20:11.0+00",
      finalized_at: "2026-12-19 18:20:12.0+00",
      task: null,
      library_id: films,
      error_code: "root_offline",
    },
    {
      id: 901,
      queue: "maintenance",
      kind: "maintenance",
      state: "completed",
      attempt: 1,
      max_attempts: 1,
      created_at: "2026-12-19 17:17:00.0+00",
      scheduled_at: "2026-12-19 17:17:00.0+00",
      attempted_at: "2026-12-19 17:17:00.4+00",
      finalized_at: "2026-12-19 17:17:01.0+00",
      task: "cleanup",
      library_id: null,
      error_code: null,
    },
  ];
  const scans: Attempt[] = [
    {
      id: fixtureId(78),
      library_id: films,
      library: "Films",
      waiting: false,
      started_at: "2026-12-19T21:50:03Z",
      finished_at: null,
      outcome: null,
      added_count: 0,
      changed_count: 0,
      missing_count: 0,
      failed_count: 0,
      summary_counts: null,
    },
    {
      id: fixtureId(77),
      library_id: films,
      library: "Films",
      waiting: false,
      started_at: "2026-12-19T20:35:00Z",
      finished_at: "2026-12-19T20:37:02.41Z",
      outcome: "completed",
      added_count: 3,
      changed_count: 1,
      missing_count: 3,
      failed_count: 2,
      summary_counts: null,
      summary: "1284 files observed, 0 awaiting processing",
    },
    {
      id: fixtureId(76),
      library_id: films,
      library: "Films",
      waiting: false,
      started_at: "2026-12-19T18:20:11.2Z",
      finished_at: "2026-12-19T18:20:11.9Z",
      outcome: "failed",
      added_count: 0,
      changed_count: 0,
      missing_count: 0,
      failed_count: 0,
      summary_counts: null,
      summary: "root_offline",
    },
    {
      id: fixtureId(75),
      library_id: shows,
      library: "Shows",
      waiting: false,
      started_at: "2026-12-19T18:00:00Z",
      finished_at: "2026-12-19T18:02:10.12Z",
      outcome: "completed",
      added_count: 12,
      changed_count: 2,
      missing_count: 0,
      failed_count: 0,
      summary_counts: null,
      summary: "2410 files observed, 0 awaiting processing",
    },
    {
      id: fixtureId(74),
      library_id: music,
      library: "Music",
      waiting: false,
      started_at: "2026-12-18T09:10:00Z",
      finished_at: "2026-12-18T09:12:44Z",
      outcome: "completed",
      added_count: 12,
      changed_count: 2,
      missing_count: 0,
      failed_count: 0,
      summary_counts: null,
      summary: "9021 files observed, 0 awaiting processing",
    },
  ];
  const schedules: Schedule[] = [
    {
      name: "cleanup",
      expression: "17 * * * *",
      enabled: true,
      next_run: "2026-12-19 22:17",
      last_run: "2026-12-19 21:17",
      state: "completed",
      affected: 4,
    },
    {
      name: "library_scan",
      expression: "37 * * * *",
      enabled: false,
      next_run: null,
      last_run: "2026-12-18 09:37",
      state: "completed",
      affected: 1,
    },
  ];
  const runs: Run[] = [
    {
      job_id: 901,
      name: "cleanup",
      queued_at: "2026-12-19 21:17:00.0+00",
      started_at: "2026-12-19 21:17:00.4+00",
      finished_at: "2026-12-19 21:17:01.0+00",
      state: "completed",
      affected: 4,
    },
    {
      job_id: 870,
      name: "library_scan",
      queued_at: "2026-12-18 09:37:00.0+00",
      started_at: "2026-12-18 09:37:00.5+00",
      finished_at: "2026-12-18 09:37:01.2+00",
      state: "completed",
      affected: 1,
    },
  ];
  const lookups: Lookup[] = [
    {
      id: "c0000000-0000-4000-8000-000000000001",
      library_id: films,
      candidates_pending: false,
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
      fingerprint_candidates: [],
      candidates: [
        {
          candidate: "e0000000-0000-4000-8000-000000000001",
          kind: "movie",
          title: "Alien",
          date: "1979-05-25",
          id: null,
          musicbrainz: null,
        },
        {
          candidate: "e0000000-0000-4000-8000-000000000002",
          kind: "movie",
          title: "Alien",
          date: "1992-02-14",
          id: null,
          musicbrainz: null,
        },
      ],
    },
    {
      id: "c0000000-0000-4000-8000-000000000002",
      library_id: films,
      candidates_pending: false,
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
      fingerprint_candidates: [],
      candidates: [],
    },
  ];
  const users: User[] = [
    {
      id: owner,
      username: "owner",
      two_step: false,
      admin: true,
      enabled: true,
      library_ids: [films, music],
      all_libraries: false,
      sessions: 2,
      played_ms_30d: 97_320_000,
      streaming: { may_convert_video: true },
      outside: {},
      permissions: {
        may_download: true,
        may_edit_metadata: true,
        may_see_activity: true,
        may_translate: true,
        may_fetch_subtitles: true,
        may_share_playing: true,
        may_use_ai: true,
        may_use_mcp: true,
        may_request: false,
      },
      age: { max_age: null, show_unrated: false },
      last_played_at: "2026-12-19T21:52:01Z",
    },
    {
      id: viewer,
      username: "viewer",
      two_step: false,
      admin: false,
      enabled: true,
      library_ids: [films],
      all_libraries: false,
      sessions: 1,
      played_ms_30d: 0,
      streaming: { may_convert_video: true },
      outside: {},
      permissions: {
        may_download: true,
        may_edit_metadata: false,
        may_see_activity: false,
        may_translate: true,
        may_fetch_subtitles: true,
        may_share_playing: true,
        may_use_ai: false,
        may_use_mcp: true,
        may_request: false,
      },
      age: { max_age: null, show_unrated: false },
      last_played_at: null,
    },
  ];
  const sessions: (SignIn & { app?: string })[] = [
    {
      id: "b0000000-0000-4000-8000-000000000001",
      user_id: owner,
      username: "owner",
      client_name: "Heya Desktop",
      current: true,
      api_token: false,
      created_at: "2026-12-19 21:40:00.0+00",
      expires_at: "2027-01-18 21:40:00.0+00",
      valid_tickets: 0,
      abilities: {},
    },
    {
      id: "b0000000-0000-4000-8000-000000000002",
      user_id: owner,
      username: "owner",
      current: false,
      api_token: false,
      created_at: "2026-12-12 08:00:00.0+00",
      expires_at: "2027-01-11 08:00:00.0+00",
      valid_tickets: 1,
      abilities: {},
    },
    {
      id: "b0000000-0000-4000-8000-000000000003",
      user_id: viewer,
      username: "viewer",
      current: false,
      api_token: false,
      created_at: "2026-12-18 19:22:00.0+00",
      expires_at: "2027-01-17 19:22:00.0+00",
      valid_tickets: 2,
      abilities: {},
    },
  ];
  const actions: Event["action"][] = [
    "scan.started",
    "user.created",
    "queue.resumed",
    "task.completed",
    "metadata.selected",
  ];
  const events: Event[] = Array.from({ length: 70 }, (_, i) => ({
    id: fixtureId(500 - i),
    occurred_at: "2026-12-19T21:" + String(50 - Math.floor(i / 2)).padStart(2, "0") + ":00Z",
    actor_id: i % 3 ? owner : null,
    username: i % 3 ? "owner" : null,
    action: actions[i % actions.length],
    subject: String(1000 + i),
  }));
  const plan = (action: PlaybackPlan["action"], reasons: string[]): PlaybackPlan => ({
    action,
    container: "mkv",
    output: action === "transcode"
      ? {
        container: "mpegts",
        video_codec: "h264",
        height: 1080,
        audio_codec: "aac",
        channels: 2,
        kbps: 6000,
      }
      : null,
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
    {
      id: "90000000-0000-4000-8000-000000000001",
      file_id: "91000000-0000-4000-8000-000000000001",
      title: "The Arrival",
      entity_kind: "movie",
      position_ms: 2_520_000,
      client_name: "Living room",
      username: "viewer",
      paused: false,
      player: { paused: false },
      created_at: "2026-12-19 21:31:00.0+00",
      last_read_at: "2026-12-19 21:51:58.0+00",
      expires_at: "2026-12-20 01:31:00.0+00",
      plan: plan("transcode", ["hdr", "resolution", "bitrate"]),
      last_segment: 214,
      last_segment_kbps: 5432,
      seeks: 3,
      delivered_bytes: 912_000_000,
      decoder: "hevc_videotoolbox",
      encoder: "h264_videotoolbox",
      error_code: null,
    },
    {
      id: "90000000-0000-4000-8000-000000000002",
      file_id: "91000000-0000-4000-8000-000000000002",
      title: "Ozymandias",
      entity_kind: "episode",
      parent_title: "Breaking Bad",
      position_ms: 1_120_000,
      client_name: "Heya Desktop",
      username: "owner",
      paused: false,
      created_at: "2026-12-19 21:45:00.0+00",
      last_read_at: "2026-12-19 21:52:01.0+00",
      expires_at: "2026-12-20 01:45:00.0+00",
      plan: plan("direct", []),
      last_segment: null,
      seeks: 0,
      delivered_bytes: 2_410_000_000,
      decoder: null,
      encoder: null,
      error_code: null,
    },
  ];
  const hardware: Diagnostics = {
    devices: [
      {
        id: "software",
        index: 0,
        name: "CPU (libavcodec)",
        engine: "software",
        decode: true,
        encode: true,
      },
      {
        id: "videotoolbox",
        index: 0,
        name: "Apple M2 Max",
        engine: "video_toolbox",
        decode: true,
        encode: true,
      },
    ],
    benchmarks: {
      "video/hevc/yuv420p10le/3840x2160/smpte2084/h264/1080/6000": [
        {
          decoder: "hevc_videotoolbox",
          encoder: "h264_videotoolbox",
          elapsed_ms: 412,
          usable: true,
          chosen: "on_card",
          processor_steps: 0,
        },
        {
          decoder: "hevc",
          encoder: "h264_videotoolbox",
          elapsed_ms: 1180,
          usable: true,
          chosen: null,
          processor_steps: 2,
        },
        {
          decoder: "hevc",
          encoder: "libx264",
          elapsed_ms: 3920,
          usable: true,
          chosen: null,
          processor_steps: 3,
        },
      ],
    },
    active: { videotoolbox: 1 },
    cooling_down: 0,
  };
  const sonic: SonicLibrary[] = [
    {
      library_id: music,
      name: "Music",
      scheduled: true,
      pending: false,
      eligible: 9021,
      analyzed: 7810,
      counting: false,
      failed: 3,
      queued: 1180,
      mean_ms: 2140,
      latest_provider: "CoreML (Neural Engine)",
      latest_timings: {
        cpu: { us: 9120, verified: true },
        coreml: { us: 2310, cosine: 0.9991, verified: true },
      },
    },
  ];
  const resources: ResourceSample[] = [
    {
      instance_id: http,
      sampled_at: "2026-12-19T21:51:58Z",
      cpu_percent: 9,
      resident_bytes: 142_000_000,
      total_bytes: 64_000_000_000,
      available_bytes: 29_850_000_000,
      video_jobs: 0,
    },
    {
      instance_id: worker,
      sampled_at: "2026-12-19T21:51:56Z",
      cpu_percent: 171,
      resident_bytes: 866_000_000,
      total_bytes: 64_000_000_000,
      available_bytes: 29_850_000_000,
      video_jobs: 2,
    },
  ];
  const inventory = {
    query_id: "4318502035862546874",
    label: "Read file inventory",
    calls: 4,
    rows: 10305,
    total_ms: 654.3,
    mean_ms: 163.575,
    max_ms: 308.2,
    temp_bytes_written: 0,
  };
  const queueClaim = {
    query_id: "-2530980574183026495",
    label: "Claim queue jobs",
    calls: 2450,
    rows: 411,
    total_ms: 1274,
    mean_ms: 0.52,
    max_ms: 9.2,
    temp_bytes_written: 0,
  };
  const report: SupportReport = {
    database: {
      version: "18.7",
      started_at: "2026-12-19 08:00:00+00",
      connections: 12,
      active: 3,
      waiting_on_lock: 0,
      vector_version: "0.8.7",
      statements_version: "1.12",
      tracking: "active",
      reset_at: "2026-12-19 08:00:00+00",
      slowest: [inventory, queueClaim],
      most_time: [queueClaim, inventory],
    },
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
    library: {
      libraries: 2,
      files: 10305,
      identified: 10260,
      needs_review: 45,
      invalid_media: 2,
      invalid_sidecars: 1,
    },
    queue: { waiting: 1181, running: 3, discarded: 4 },
  };
  return {
    resources,
    report,
    playback,
    /** When the certificate runs out, if that is soon. */
    certificateEnds: null as string | null,
    hardware,
    sonic,
    libraries,
    issues,
    occupiedPaths: new Set([filmPath, musicPath, showShare, showLocal]),
    nextId: 1000,
    /** As a server before 0.1.8, which watches no folder with a network address. */
    refusesWatch: false,
    load: loadSamples(),
    storage: storageReport(),
    traffic: trafficReport(),
    logs: logLines(),
    engine: engineState(),
    password: "owner password",
    /** Two-step sign-in of the account in use. Every code is 123456. */
    twoStep: { enabled: false, since: null, recovery_codes_left: 0 } as Schema["TwoStepStatus"],
    scrobbling: {
      listenbrainz: null,
      lastfm: null,
      lastfm_available: false,
    } as Schema["Scrobbling"],
    silentDisks: [] as Schema["SilentFolder"][],
    stoppedProviders: [] as Schema["StoppedProvider"][],
    jellyfin: {
      enabled: false,
      sign_ins: 0,
    } as Schema["CompatibleApps"],
    subsonic: {
      enabled: false,
      sign_ins: 0,
    } as Schema["CompatibleApps"],
    mcp: { enabled: false, sign_ins: 0 } as Schema["CompatibleApps"],
    myMcp: { allowed: true, on: true },
    workWindows: {
      now: new Date().toISOString(),
      utc_offset_minutes: -new Date().getTimezoneOffset(),
      kinds: ([
        ["library_scans", "library"],
        ["maintenance", "maintenance"],
        ["music_analysis", "sonic"],
        ["skip_markers", "markers"],
        ["audio_preparation", "audio_preparation"],
        ["video_preparation", "video_preparation"],
        ["artwork", "artwork"],
      ] as const).map(([kind, queue]) => ({
        kind,
        queue,
        window: null,
        open: true,
        paused: false,
        running: 0,
        waiting: 0,
      })),
    } as Schema["WorkWindows"],
    tokens: [{
      id: "token-1",
      name: "Home automation",
      created_at: "2026-10-02T09:12:00Z",
      last_used_at: "2026-12-19T21:40:00Z",
      expires_at: null,
      read_only: false,
      app: null,
    }] as Schema["ApiToken"][],
    roots: ["/srv/media"],
    queues,
    jobs,
    scans,
    imports: [] as Schema["RunningImport"][],
    schedules,
    runs,
    lookups,
    fingerprints: { status: "working", tried: 412, matched: 371, waiting: 26 } as Schema[
      "FingerprintSummary"
    ],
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
    traffic: {
      requests: 18240 + s.observed * 7,
      client_errors: 31,
      server_errors: 0,
      active_transfers: 2,
      transfers: 412,
      media_bytes_read: 94_310_000_000,
    },
    stats: {
      service: "heya",
      version: "0.3.0",
      queue: { waiting: 1, running: 1, discarded: 1 },
      library: {
        libraries: 2,
        files: 10305,
        identified: 10260,
        needs_review: 45,
        invalid_media: 2,
        invalid_sidecars: 1,
      },
      schedules: s.schedules,
    },
    imports: s.imports,
    processes: [
      {
        id: http,
        version: "0.3.0",
        http: true,
        worker: false,
        cron: false,
        metadata_configured: false,
        started_at: "2026-12-19 08:00:00+00",
        last_seen_seconds: 2,
        online: true,
      },
      {
        id: worker,
        version: "0.3.0",
        http: false,
        worker: true,
        cron: true,
        metadata_configured: true,
        started_at: "2026-12-19 08:00:01+00",
        last_seen_seconds: 4,
        online: true,
      },
      {
        id: retiredWorker,
        version: "0.2.9",
        http: false,
        worker: true,
        cron: false,
        metadata_configured: false,
        started_at: "2026-12-18 08:00:01+00",
        last_seen_seconds: 3600,
        online: false,
      },
    ],
    database: {
      postgres_version: "18.1",
      size_bytes: 1_240_000_000,
      migration: 7,
      connections: 6,
      idle: 4,
    },
    counts: {
      users: s.users.length,
      sessions: s.sessions.length,
      running_scans: s.scans.filter((a) => !a.finished_at).length,
      failed_scans_24h: 1,
    },
    certificate_ends: s.certificateEnds,
    backup: s.storage.backup,
    queues: s.queues,
    metadata: {
      connected_before: true,
      completed_cursor: 4410,
      catalog_cursor: 99120,
      next_poll: "2026-12-19 21:53:00+00",
      last_sync_at: "2026-12-19 21:51:30+00",
      last_activity_at: "2026-12-19 21:51:30+00",
      last_error_at: null,
      pending_snapshots: 3,
      failed_snapshots: 1,
      lookup_counts: { ready: 1180, needs_review: 1, failed: 1, queued: 3 },
      fingerprints: s.fingerprints,
    },
    activity: s.events.slice(0, 15),
  };
}

function work(s: ServerState): Schema["Work"] {
  return {
    now: new Date().toISOString(),
    utc_offset_minutes: s.workWindows.utc_offset_minutes,
    matching: { pending: 3, failed: 1 },
    scans: s.scans.filter((scan) => !scan.finished_at),
    jobs: s.jobs.filter((job) => job.state === "running"),
    schedules: s.schedules,
    queues: s.queues.map((x) => {
      const held = s.engine.workers.find((w) => w.queue === x.name);
      const kind = s.workWindows.kinds.find((k) => k.queue === x.name);
      return {
        queue: x.name,
        paused: x.paused,
        paused_with_all: x.paused_with_all,
        paused_by: x.paused_by,
        paused_since: x.paused_since,
        waiting: x.waiting,
        running: x.running,
        failed: x.discarded,
        open: kind?.open ?? true,
        window: kind?.window,
        window_kind: kind?.kind,
        workers: held?.workers ?? 1,
        default_workers: held?.default ?? 1,
        max_workers: held?.max ?? 1,
      };
    }),
  };
}

function page<T>(list: T[], q: URLSearchParams, idOf?: (row: T) => string | number) {
  const before = q.get("before");
  const offset = Number(q.get("offset") ?? 0);
  const limit = Math.max(1, Math.min(200, Number(q.get("limit") ?? 50)));
  if (before && idOf) {
    list = list.filter((row) => {
      const id = idOf(row);
      return typeof id === "number" ? id < Number(before) : id < before;
    });
  }
  return list.slice(offset, offset + limit);
}

function json(text?: string | null): Record<string, unknown> {
  try {
    const value = JSON.parse(text ?? "null");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}
/** What the server reads in the files. The files of the tests are no real ones. */
export const ownCertificate = (days = 80, names = ["heya.example.com"]): Schema["Certificate"] => ({
  names,
  issuer: "C=US, O=Example Trust, CN=E1",
  from: new Date(Date.now() - 86_400_000).toISOString(),
  until: new Date(Date.now() + days * 86_400_000).toISOString(),
});
const problem = (status: number, code: string): Response => ({ status, body: { code } });
const failed = (x: object): x is Response => "status" in x;
const sameEndpoint = (a: LibraryPath, b: LibraryPath) =>
  a.storage === b.storage && a.host === b.host && a.port === b.port && a.share === b.share;
const sameLocation = (a: LibraryPath, b: LibraryPath) => sameEndpoint(a, b) && a.path === b.path;
const validName = (value: unknown): value is string =>
  typeof value === "string" && value === value.trim() && value.length > 0 && value.length <= 160;
const compareScans = (a: Attempt, b: Attempt) =>
  Date.parse(b.started_at) - Date.parse(a.started_at) || b.id.localeCompare(a.id);

function pathRow(s: ServerState, input: unknown, current?: LibraryPath): LibraryPath | Response {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return problem(400, "invalid_input");
  }
  const { storage, path, host, port = 445, share, username, password, guest } = input as Record<
    string,
    unknown
  >;
  if (typeof path !== "string") return problem(400, "invalid_input");
  const id = current?.id ?? fixtureId(s.nextId++);
  if (storage === "local") {
    if (
      !path.startsWith("/") || Object.keys(input).some((key) => key !== "storage" && key !== "path")
    ) {
      return problem(400, "invalid_input");
    }
    const parts: string[] = [];
    for (const part of path.split("/")) {
      if (part === "..") parts.pop();
      else if (part && part !== ".") parts.push(part);
    }
    const canonical = "/" + parts.join("/");
    const allowed = (folder: string) =>
      !s.roots.length ||
      s.roots.some((root) => folder === root || folder.startsWith(root.replace(/\/$/, "") + "/"));
    if (!allowed(path) || !allowed(canonical)) return problem(403, "root_not_allowed");
    return { id, storage, path: canonical, has_credentials: false };
  }
  if (
    storage !== "smb" || typeof host !== "string" || !host || /[\s/@?#\\]/.test(host) ||
    typeof share !== "string" || !share || /[\\/]/.test(share) || share === "." || share === ".."
  ) {
    return problem(400, "invalid_input");
  }
  const smbPort = port ?? 445;
  if (
    typeof smbPort !== "number" || !Number.isInteger(smbPort) || smbPort < 1 || smbPort > 65535 ||
    (guest !== undefined && typeof guest !== "boolean")
  ) return problem(400, "invalid_input");
  const parts = path.split(/[\\/]/).filter((part) => part && part !== ".");
  if (parts.includes("..")) return problem(400, "invalid_input");
  const supplied = username != null || password != null;
  if (
    supplied && (guest || typeof username !== "string" || !username || typeof password !== "string")
  ) {
    return problem(400, "invalid_input");
  }
  const address = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (!current && address.startsWith("offline")) return problem(502, "smb_unreachable");
  if (!current && parts.includes("Missing")) return problem(502, "smb_not_found");
  const row: LibraryPath = {
    id,
    storage,
    path: parts.join("/"),
    host: address,
    share,
    port: smbPort,
    has_credentials: false,
  };
  row.has_credentials = supplied ||
    (!guest && !!current?.has_credentials && sameEndpoint(current, row));
  return row;
}

function pathsRequest(
  s: ServerState,
  r: Request,
  library: AdminLibrary,
  id?: string,
): Response | undefined {
  const current = library.paths.find((path) => path.id === id);
  if (id && !current) return problem(404, "not_found");
  if (r.method === "GET") return { body: current ?? library.paths };
  const scanning = s.scans.some((scan) => scan.library_id === library.id && !scan.finished_at);
  if (current && r.method === "DELETE") {
    if (scanning) return problem(409, "scan_active");
    if (s.occupiedPaths.has(current.id)) return problem(409, "library_path_in_use");
    if (library.paths.length === 1) return problem(409, "library_last_path");
    library.paths = library.paths.filter((path) => path.id !== id);
    return { status: 204 };
  }
  if (r.method !== (current ? "PATCH" : "POST")) return undefined;
  const row = pathRow(s, json(r.body), current);
  if (failed(row)) return row;
  if (scanning) return problem(409, "scan_active");
  if (current && !sameLocation(current, row) && s.occupiedPaths.has(current.id)) {
    return problem(409, "library_path_in_use");
  }
  if (library.paths.some((path) => path.id !== id && sameLocation(path, row))) {
    return problem(409, "library_path_exists");
  }
  if (current) {
    library.paths = library.paths.map((path) => path.id === id ? row : path);
    return { status: 204 };
  }
  library.paths.push(row);
  return { status: 201, body: { id: row.id } };
}

function changeAccount(s: ServerState, r: Request, route: string): Response | undefined {
  const phoneless = /^\/v1\/admin\/users\/([^/]+)\/two-step$/.exec(route)?.[1];
  if (phoneless && r.method === "DELETE") {
    s.users.find((u) => u.id === phoneless)!.two_step = false;
    return { status: 204 };
  }
  const id = /^\/v1\/admin\/users\/([^/]+)$/.exec(route)?.[1];
  if (!id || r.method !== "PATCH") return undefined;
  const user = s.users.find((u) => u.id === id);
  if (!user) return problem(404, "not_found");
  const { password: _, ...changes } = json(r.body);
  Object.assign(user, changes);
  if (changes.all_libraries) user.library_ids = s.libraries.map((library) => library.id);
  if (changes.library_ids) user.all_libraries = false;
  return { status: 204 };
}

function write(s: ServerState, r: Request, route: string): Response | undefined {
  const match = /^\/v1\/admin\/libraries(?:\/([^/]+)(\/paths(?:\/([^/]+))?)?)?$/.exec(route);
  if (!match) return undefined;
  const [, id, paths, pathId] = match;
  const current = s.libraries.find((library) => library.id === id);
  if (id && !current) return problem(404, "not_found");
  if (current && paths) return pathsRequest(s, r, current, pathId);
  if (current && r.method === "DELETE") {
    s.libraries = s.libraries.filter((library) => library.id !== id);
    s.scans = s.scans.filter((scan) => scan.library_id !== id);
    for (const user of s.users) {
      user.library_ids = user.library_ids.filter((library) => library !== id);
    }
    return { status: 204 };
  }
  if (r.method !== (current ? "PATCH" : "POST")) return undefined;

  const body = json(r.body);
  const name = body.name ?? current?.name;
  if (!validName(name)) return problem(400, "invalid_input");
  if (s.libraries.some((library) => library.id !== id && library.name === name)) {
    return problem(409, "already_exists");
  }
  if (current) {
    const { scheduled, enrich, metadata_refresh_days: days } = body;
    if (
      Object.keys(body).some((key) =>
        !["name", "scheduled", "enrich", "watch", "metadata_refresh_days"].includes(key)
      ) ||
      (days != null && days !== 0 && days !== 30 && days !== 60 && days !== 90) ||
      (scheduled != null && typeof scheduled !== "boolean") ||
      (enrich != null && typeof enrich !== "boolean")
    ) return problem(400, "invalid_input");
    if (body.watch === true && s.refusesWatch) return problem(409, "network_watch_unsupported");
    current.name = name;
    for (const scan of s.scans) if (scan.library_id === id) scan.library = name;
    if (typeof scheduled === "boolean") current.scheduled = scheduled;
    if (typeof enrich === "boolean") current.enrich = enrich;
    if (typeof body.watch === "boolean") {
      current.watch = body.watch;
      current.watch_status = { state: body.watch ? "watching" : "off" };
    }
    if (days === 0 || days === 30 || days === 60 || days === 90) {
      current.metadata_refresh_days = days;
    }
    return { status: 204 };
  }
  const kind = kinds.find((kind) => kind === body.kind);
  if (
    !kind || !Array.isArray(body.paths) || !body.paths.length ||
    Object.keys(body).some((key) => !["name", "kind", "paths"].includes(key))
  ) {
    return problem(400, "invalid_input");
  }
  const roots: LibraryPath[] = [];
  for (const input of body.paths) {
    const row = pathRow(s, input);
    if (failed(row)) return row;
    if (roots.some((path) => sameLocation(path, row))) return problem(409, "library_path_exists");
    roots.push(row);
  }
  const created = fixtureId(s.nextId++);
  s.libraries.push({
    id: created,
    name,
    kind,
    paths: roots,
    scheduled: false,
    enrich: false,
    detect_markers: false,
    use_local_data: true,
    auto_collections: true,
    on_screen: true,
    save_pictures: false,
    save_nfo: false,
    metadata_refresh_days: 0,
    metadata_language: "en-US",
    watch: false,
    watch_status: { state: "off" },
    shares_folders_with: [],
  });
  return { status: 201, body: { id: created } };
}

/** The settings and upkeep actions of the engine, scans, jobs, database and own account. */
function upkeep(
  s: ServerState,
  r: Request,
  path: string,
  q: URLSearchParams,
): Response | undefined {
  const body = json(r.body);
  const route = r.method + " " + path.replace(/^\/v1\//, "");
  const e = s.engine;
  const removed = { removed_files: 1802, removed_bytes: 3_050_000_000, kept_files: 38 };
  const commanded = /^POST admin\/playback\/([^/]+)\/commands$/.exec(route);
  if (commanded) {
    const stream = s.playback.find((p) => p.id === commanded[1]);
    if (!stream?.player) return problem(409, "player_unreachable");
    if (body.command !== "message") {
      stream.paused = stream.player.paused = body.command === "pause";
    }
    return { status: 202 };
  }
  const paused = /^PUT admin\/queues\/([^/]+)$/.exec(route);
  if (paused) {
    const queue = s.queues.find((item) => item.name === paused[1]);
    if (!queue) return problem(404, "not_found");
    queue.paused = body.paused === true;
    return { status: 204 };
  }
  const cast = /^(PUT|DELETE) admin\/devices\/([^/]+)$/.exec(route);
  if (cast) {
    const [, method, id] = cast;
    e.castDevices = method === "DELETE"
      ? e.castDevices.filter((d) => d.id !== id)
      : e.castDevices.map((d) => (d.id === id ? { ...d, ...body } as typeof d : d));
    return { status: 204 };
  }
  const analyzed = /^POST admin\/libraries\/([^/]+)\/sonic$/.exec(route);
  if (analyzed) {
    const library = s.sonic.find((item) => item.library_id === analyzed[1]);
    if (!library) return problem(404, "not_found");
    if (typeof body.scheduled === "boolean") library.scheduled = body.scheduled;
    return { body: { queued: 1 } };
  }
  const planned = /^PUT admin\/schedules\/([^/]+)$/.exec(route);
  if (planned) {
    const schedule = s.schedules.find((item) => item.name === planned[1]);
    if (!schedule) return problem(404, "not_found");
    if (typeof body.enabled === "boolean") schedule.enabled = body.enabled;
    if (typeof body.expression === "string") schedule.expression = body.expression;
    return { body: schedule };
  }
  switch (route) {
    case "GET admin/conversions":
      return { body: e.conversions };
    case "PATCH admin/conversions":
      Object.assign(e.conversions, body);
      return { body: e.conversions };
    case "GET admin/video-cache":
      return { body: e.cache };
    case "PUT admin/video-cache":
      e.cache.limit_bytes = Number(body.limit_bytes ?? 5_368_709_120);
      e.cache.limit_source = body.limit_bytes == null ? "default" : "setting";
      return {
        body: { cache: e.cache, removed: { removed_files: 0, removed_bytes: 0, kept_files: 0 } },
      };
    case "DELETE admin/video-cache":
      e.cache.files = removed.kept_files;
      e.cache.size_bytes -= removed.removed_bytes;
      return { body: removed };
    case "GET admin/previews":
      return { body: e.previews };
    case "PUT admin/previews":
      e.previews.generation = body.generation as Schema["Generation"];
      return { status: 204 };
    case "GET admin/markers":
      return { body: e.markers };
    case "PUT admin/markers":
      e.markers.online_markers = body.online_markers === true;
      return { status: 204 };
    case "GET admin/music-analysis":
      return { body: e.analysis };
    case "PUT admin/music-analysis":
      Object.assign(e.analysis, body);
      return { status: 204 };
    case "POST admin/music-analysis/models":
      return { status: 202, body: { missing: 1, job_id: 1201 } };
    case "GET admin/database":
      return { body: e.database };
    case "POST admin/database/vacuum":
      e.database.vacuum = { job_id: 1202, queued_at: "2026-12-19T21:52:00Z", state: "running" };
      return { status: 202, body: { job_id: 1202 } };
    case "GET admin/database/indexes":
      return { body: e.indexes };
    case "POST admin/database/reindex":
      e.indexes.reindex = {
        job_id: 1203,
        index: String(body.index),
        queued_at: "2026-12-19T21:52:00Z",
        state: "running",
      };
      return { status: 202, body: { job_id: 1203 } };
    case "POST admin/database/statements/reset":
      return { status: 204 };
    case "GET admin/apps/jellyfin":
      return { body: s.jellyfin };
    case "PUT admin/apps/jellyfin":
      s.jellyfin.enabled = body.enabled === true;
      return { status: 204 };
    case "GET admin/apps/subsonic":
      return { body: s.subsonic };
    case "PUT admin/apps/subsonic":
      s.subsonic.enabled = body.enabled === true;
      return { body: s.subsonic };
    case "POST account/app-passwords": {
      if (!s.subsonic.enabled) return problem(409, "not_ready");
      if (s.sessions.some((x) => x.app === "subsonic" && x.client_name === body.name)) {
        return problem(409, "name_taken");
      }
      const made = {
        id: "b0000000-0000-4000-8000-0000000000a" + s.sessions.length,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 90 * 86_400_000).toISOString(),
      };
      const { user_id, username } = s.sessions[0];
      s.sessions.push({
        ...made,
        user_id,
        username,
        client_name: String(body.name),
        app: "subsonic",
        current: false,
        api_token: false,
        valid_tickets: 0,
        abilities: {},
      });
      const answer = { ...made, name: String(body.name), username, password: "sample".repeat(3) };
      return { status: 201, body: answer satisfies Schema["CreatedAppPassword"] };
    }
    case "GET admin/discovery":
      return { body: e.discovery };
    case "GET admin/network":
      return { body: e.network };
    case "PUT admin/network": {
      if (body.revision !== e.network.revision) {
        return { status: 409, body: { code: "changed_meanwhile" } };
      }
      const { home, proxies } = body as unknown as Schema["SetNetwork"];
      const value = [...home, ...proxies].find((entry) => !/^[0-9a-f.:]+(\/\d+)?$/i.test(entry));
      if (value) return { status: 400, body: { code: "invalid_network", value } };
      const whole = (entry: string) => entry.includes("/") ? entry : entry + "/32";
      e.network = {
        ...e.network,
        home: home.map(whole),
        proxies: proxies.map(whole),
        revision: e.network.revision + 1,
      };
      return { body: e.network };
    }
    case "GET admin/network/casting":
      return { body: { address: e.casting } };
    case "PUT admin/network/casting":
      e.casting = body.address as string | null;
      return { status: 204 };
    case "GET admin/devices":
      return { body: e.castDevices };
    case "POST admin/devices": {
      const address = String(body.address);
      if (!/^[\d.]+$/.test(address)) return problem(400, "invalid_input");
      if (!address.startsWith("192.168.")) return problem(400, "not_a_private_address");
      if (address.endsWith(".99")) return problem(409, "device_unreachable");
      const device = {
        ...e.castDevices[0],
        id: "ca000000-0000-4000-8000-000000000002",
        name: "Kitchen",
        model: "Google Cast Group",
        video: false,
        by_hand: true,
        address,
        port: Number(body.port ?? 8009),
      };
      e.castDevices = [...e.castDevices, device];
      return { status: 201, body: device };
    }
    case "GET admin/network/addresses":
      return { body: e.addresses };
    case "PUT admin/network/addresses": {
      const { own, revision } = body as unknown as Schema["SetServerAddresses"];
      if (revision !== e.addresses.revision) return problem(409, "changed_meanwhile");
      const value = own.find((a) => !/^https?:\/\/[^/\s]+\/?$/.test(a.url))?.url;
      if (value) return { status: 400, body: { code: "invalid_address", value } };
      e.addresses = {
        ...e.addresses,
        own: own.map((a) => ({ ...a, url: new URL(a.url).origin })),
        revision: revision + 1,
      };
      return { body: e.addresses };
    }
    case "GET admin/stream-limits":
      return e.limits ? { body: e.limits } : problem(404, "not_found");
    case "PUT admin/stream-limits":
      e.limits = body as unknown as StreamLimits;
      return { body: e.limits };
    case "GET admin/network/router":
      return e.router ? { body: e.router } : problem(404, "not_found");
    case "PUT admin/network/router":
      if (body.enabled && e.router!.missing.length) return problem(409, "not_ready");
      e.router = {
        ...e.router!,
        ...body as unknown as SetRouterPort,
        open: undefined,
        problem: undefined,
      };
      return { body: e.router };
    case "GET admin/network/secure":
      return e.secure ? { body: e.secure } : problem(404, "not_found");
    case "PUT admin/network/secure":
      if (body.secure === "required" && !e.secure!.possible) return problem(409, "https_missing");
      if (body.secure === "required" && !e.secure!.you) return problem(409, "you_use_http");
      e.secure = { ...e.secure!, secure: body.secure as SecureConnections["secure"] };
      return { body: e.secure };
    case "GET admin/network/domain":
      return e.domain ? { body: e.domain } : problem(404, "not_found");
    case "PUT admin/network/domain":
      if (!String(body.name).includes(".")) return problem(400, "invalid_domain");
      e.domain = {
        left: [],
        ...e.domain,
        domain: { name: String(body.name), ready: false, next_at: "2030-01-01T00:00:00Z" },
      };
      return { body: e.domain };
    case "PUT admin/network/domain/cloudflare": {
      const sent = body as unknown as SetCloudflare;
      if (sent.token === "wide") return problem(400, "token_too_wide");
      if (e.records && !sent.take_over) {
        return { status: 409, body: { code: "name_taken", value: e.records } };
      }
      e.domain = {
        left: [],
        ...e.domain,
        cloudflare: {
          zone: "example.com",
          address: "203.0.113.7",
          home_name: sent.home_address ? "home.heya.example.com" : null,
          home_address: sent.home_address,
          proxied: !!sent.proxied,
          records: [],
          next_at: "2030-01-01T00:00:00Z",
        },
      };
      return { body: e.domain };
    }
    case "DELETE admin/network/domain/cloudflare":
      e.domain = { ...e.domain, cloudflare: null, left: ["home.heya.example.com"] };
      return { body: e.domain };
    case "DELETE admin/network/domain":
      e.domain = { domain: null, left: [] };
      return { body: e.domain };
    case "GET admin/network/certificate":
      return e.certificate ? { body: e.certificate } : problem(404, "not_found");
    case "PUT admin/network/certificate":
      if (e.certificateRefusal) return problem(400, e.certificateRefusal);
      e.certificate = { certificate: ownCertificate(), problem: null };
      return { body: e.certificate };
    case "DELETE admin/network/certificate":
      e.certificate = { certificate: null, problem: null };
      return { body: e.certificate };
    case "POST admin/network/reach":
      return Array.isArray(e.reach) ? problem(...e.reach) : { body: e.reach };
    case "GET admin/clean-up":
      return { body: e.cleanUp };
    case "GET admin/clean-up/questions":
      return { body: e.questions };
    case "PATCH admin/clean-up":
      e.cleanUp.missing_days = Number(body.missing_days);
      return { status: 204 };
    case "POST admin/clean-up": {
      if (e.cleanUpRefusal) return problem(409, e.cleanUpRefusal);
      const last_run_at = new Date().toISOString();
      if (body.part === "all") e.cleanUp.running = true;
      if (body.part === "missing_files") {
        const part = e.cleanUp.parts.find((x) => x.id === "missing_files")!;
        const { titles, files } = part;
        const last_result = { titles, files, bytes_freed: null, failed: false };
        Object.assign(part, { titles: 0, files: 0, last_run_at, last_result });
      }
      if (body.part === "unused_data") {
        const part = e.cleanUp.parts.find((x) => x.id === "unused_data")!;
        const { files, bytes } = part;
        const last_result = { titles: null, files, bytes_freed: bytes, failed: false };
        const kinds = part.kinds.filter((x) => x.kind === "beside_media");
        Object.assign(part, { files: 0, bytes: 0, kinds, last_run_at, last_result });
      }
      return { status: 202, body: { job_id: 1204 } };
    }
    case "PUT admin/discovery":
      e.discovery.enabled = e.discovery.announcing = body.enabled === true;
      e.discovery.state = body.enabled ? "on" : "off";
      return { status: 204 };
    case "GET admin/age-ratings":
      return { body: e.ageRatings };
    case "PUT admin/age-ratings":
      e.ageRatings.country = String(body.country);
      return { status: 204 };
    case "GET admin/workers":
      return { body: e.workers };
    case "PATCH admin/workers":
      for (const [queue, number] of Object.entries((body as Schema["SetWorkers"]).queues)) {
        const held = e.workers.find((x) => x.queue === queue);
        if (held) held.workers = number ?? held.default;
      }
      return { body: e.workers };
    case "POST admin/scans":
      return { status: 202, body: { job_ids: s.libraries.map((_, n) => 1300 + n) } };
    case "DELETE admin/scans":
      return { body: { cancelled: 1, stopping: 1 } };
    case "POST admin/jobs/retries":
    case "DELETE admin/jobs": {
      const retry = r.method === "POST";
      const queue = retry ? body.queue : q.get("queue");
      const held = s.queues.filter((x) => !queue || x.name === queue);
      const n = held.reduce(
        (sum, x) => sum + x.discarded + (retry ? 0 : x.completed + x.cancelled),
        0,
      );
      for (const x of held) {
        x.discarded = 0;
        if (!retry) x.completed = x.cancelled = 0;
      }
      return { body: retry ? { retried: n, skipped: 0 } : { removed: n } };
    }
    case "GET account/two-step":
      return { body: s.twoStep };
    case "POST account/two-step":
      if (body.password !== s.password) return problem(403, "wrong_password");
      return {
        body: {
          secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
          uri: "otpauth://totp/Heya:owner?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Heya",
        },
      };
    case "POST account/two-step/confirm":
    case "POST account/two-step/recovery-codes": {
      const first = route.endsWith("confirm");
      if (!first && body.password !== s.password) return problem(403, "wrong_password");
      if (body.code !== "123456") return problem(first ? 422 : 403, "two_step_code_wrong");
      s.twoStep = { enabled: true, since: "2026-12-20T12:00:00Z", recovery_codes_left: 10 };
      return {
        body: {
          recovery_codes: Array.from({ length: 10 }, (_, n) => `SAMPLE-CODE-${n}ABC-DEFG`),
        },
      };
    }
    case "POST account/two-step/off":
      if (body.password !== s.password) return problem(403, "wrong_password");
      if (body.code !== "123456") return problem(403, "two_step_code_wrong");
      s.twoStep = { enabled: false, since: null, recovery_codes_left: 0 };
      return { status: 204 };
    case "PUT account/username":
      if (body.password !== s.password) return problem(403, "wrong_password");
      if (s.users.some((u) => u.username === body.username)) return problem(409, "username_taken");
      s.users[0].username = String(body.username);
      return { status: 204 };
    case "PUT account/password":
      if (body.current_password !== s.password) return problem(403, "wrong_password");
      s.password = String(body.password);
      if (body.revoke_api_tokens) s.tokens = [];
      return { status: 204 };
    case "GET sessions":
      return {
        body: s.sessions.filter((x) => x.user_id === s.sessions[0]?.user_id && !x.api_token)
          .map(({ user_id: _user, username: _name, api_token: _token, ...row }) => row),
      };
    case "GET admin/lastfm":
      return { body: { configured: s.scrobbling.lastfm_available } };
    case "PUT admin/lastfm":
      s.scrobbling.lastfm_available = true;
      return { body: { configured: true } };
    case "PUT admin/queues": {
      const { queues, paused, all, confirm_resume } = body as unknown as Schema["QueueChanges"];
      if (!paused && !confirm_resume) return problem(400, "invalid_input");
      const changed = s.queues.filter((x) => queues.includes(x.name) && x.paused !== paused);
      for (const queue of changed) {
        queue.paused = paused;
        queue.paused_with_all = paused && !!all;
        queue.paused_by = paused ? "owner" : null;
        queue.paused_since = paused ? new Date().toISOString() : null;
      }
      return { body: { queues: changed.map((x) => x.name) } };
    }
    case "GET admin/work":
      return { body: work(s) };
    case "GET admin/disks":
      return { body: s.silentDisks };
    case "GET admin/metadata/providers":
      return { body: s.stoppedProviders };
    case "GET account/scrobbling":
      return { body: s.scrobbling };
    case "PUT account/scrobbling/listenbrainz":
      if (body.token !== "listen token") return problem(400, "token_refused");
      s.scrobbling = {
        lastfm: null,
        lastfm_available: false,
        listenbrainz: {
          user_name: "owner_lb",
          since: "2026-12-19T21:50:00Z",
          last_sent_at: null,
          waiting: 0,
          refused: false,
          loves: true,
        },
      };
      return { body: s.scrobbling };
    case "DELETE account/scrobbling/listenbrainz":
      s.scrobbling = { listenbrainz: null, lastfm: null, lastfm_available: false };
      return { status: 204 };
    case "GET admin/apps/mcp":
      return { body: s.mcp };
    case "PUT admin/apps/mcp":
      s.mcp.enabled = body.enabled === true;
      return { body: s.mcp };
    case "GET account/mcp":
      return { body: { enabled: s.mcp.enabled, ...s.myMcp, path: "/mcp" } };
    case "PUT account/mcp":
      s.myMcp.on = body.on === true;
      return { body: { enabled: s.mcp.enabled, ...s.myMcp, path: "/mcp" } };
    case "GET account/tokens":
      return { body: s.tokens };
    case "POST account/tokens": {
      const made = {
        id: "token-" + (s.tokens.length + 1),
        name: String(body.name),
        created_at: new Date().toISOString(),
        read_only: body.read_only === true,
        last_used_at: null,
        expires_at: body.days
          ? new Date(Date.now() + Number(body.days) * 86_400_000).toISOString()
          : null,
      };
      s.tokens = [made, ...s.tokens];
      return { status: 201, body: { ...made, token: "5ec7e7".padEnd(64, "0") } };
    }
    case "DELETE sessions/others":
      return { body: { revoked: 2 } };
  }
  const asked = /^POST admin\/clean-up\/questions\/([^/]+)$/.exec(route);
  if (asked) {
    const question = e.questions.find((x) => x.id === asked[1]);
    if (!question) return problem(404, "not_found");
    if (e.cleanUpRefusal) return problem(409, e.cleanUpRefusal);
    if (body.titles !== question.titles) return problem(409, "list_changed");
    if (body.answer === "look_again") {
      return { body: { job_id: 1205, hidden_files: 0, found_files: 0 } };
    }
    e.questions = e.questions.filter((x) => x !== question);
    return { body: { job_id: null, hidden_files: question.files - 1, found_files: 1 } };
  }
  const span = /^(PUT|DELETE) admin\/work-windows\/([^/]+)$/.exec(route);
  if (span) {
    const kind = s.workWindows.kinds.find((k) => k.kind === span[2]);
    if (!kind) return problem(404, "not_found");
    kind.window = span[1] === "PUT" ? body as unknown as Schema["DailyWindow"] : null;
    return { body: s.workWindows };
  }
  const able = /^PUT admin\/sessions\/([^/]+)\/abilities$/.exec(route);
  if (able) {
    const device = s.sessions.find((x) => x.id === able[1]);
    if (!device) return problem(404, "not_found");
    device.abilities = body as Schema["Abilities"];
    return { status: 204 };
  }
  const ended = /^DELETE sessions\/([^/]+)$/.exec(route);
  if (ended && s.sessions.some((x) => x.id === ended[1])) {
    s.sessions = s.sessions.filter((x) => x.id !== ended[1]);
    return { status: 204 };
  }
  const token = /^DELETE account\/tokens\/([^/]+)$/.exec(route);
  if (token) {
    s.tokens = s.tokens.filter((t) => t.id !== token[1]);
    return { status: 204 };
  }
  const library = /^(\w+) admin\/libraries\/([^/]+)\/(unread|previews|markers)$/.exec(route);
  if (!library) return;
  if (library[3] === "markers") return { status: 202, body: { job_id: 902 } };
  if (library[3] === "previews") return { status: 202, body: { queued: 574, already_queued: 0 } };
  const paths = library[2] === films
    ? [
      { path: "/media/films/Alien (1979)", reason: "not_in_library" },
      { path: "/media/films/Broken Arrow (1996)/film.mkv", reason: "unopenable" },
      { path: "/media/films/heat (1995)", reason: "case_collision" },
    ]
    : [];
  return { body: { paths, total: paths.length } satisfies Schema["UnreadPaths"] };
}

function fileIssues(s: ServerState, id: string, q: URLSearchParams): Response {
  const library = s.libraries.find((row) => row.id === id);
  if (!library) return problem(404, "not_found");
  const scope = q.get("scope") ?? "all";
  if (!["all", "missing", "inspection", "unresolved", "sidecars"].includes(scope)) {
    return problem(400, "invalid_input");
  }
  const folder = q.get("library_path_id");
  const paths = new Set(library.paths.map((path) => path.id));
  const term = q.get("q")?.trim().toLowerCase() ?? "";
  const rows = s.issues.filter((issue) => {
    if (
      !paths.has(issue.library_path_id) || (folder && issue.library_path_id !== folder) ||
      !issue.path.toLowerCase().includes(term)
    ) return false;
    if (scope === "missing") return issue.missing;
    if (scope === "inspection") return issue.status === "error" || issue.status === "encrypted";
    if (scope === "unresolved") {
      return issue.status === "ok" && !!issue.issue && issue.class !== "sidecar";
    }
    if (scope === "sidecars") return !issue.missing && issue.class === "sidecar" && !!issue.issue;
    return issue.status !== "ok" || !!issue.issue;
  });
  rows.sort((a, b) =>
    a.library_path_id.localeCompare(b.library_path_id) || a.id.localeCompare(b.id)
  );
  return { body: page(rows, q) };
}

function answer(s: ServerState, r: Request): Response {
  const url = new URL(r.url);
  const path = url.pathname;
  const q = url.searchParams;
  const signed = r.headers.authorization === "Bearer " + testToken ||
    r.headers.Authorization === "Bearer " + testToken;
  if (!signed) return { status: 401, body: { code: "invalid_session" } };
  if (r.method === "GET" && path === "/v1/sessions/current") {
    return { body: { id: owner, username: "owner", admin: true, subsonic: s.subsonic.enabled } };
  }
  if (r.method === "GET" && path === "/v1/libraries") return { body: s.catalog.libraries };
  const browsed = browseAnswer(s.catalog, { ...r, body: r.body ?? null });
  if (browsed) return browsed;
  const missing = { status: 404, body: { code: "not_found" } };
  const written = upkeep(s, r, path, q) ?? changeAccount(s, r, path) ?? write(s, r, path);
  if (written) return written;
  if (r.method !== "GET" || !path.startsWith("/v1/admin/")) return missing;
  const issueRoute = /^\/v1\/admin\/libraries\/([^/]+)\/issues$/.exec(path);
  if (issueRoute) return fileIssues(s, issueRoute[1], q);
  const jobRoute = /^\/v1\/admin\/jobs\/(\d+)$/.exec(path);
  if (jobRoute) {
    const job = s.jobs.find((row) => row.id === Number(jobRoute[1]));
    return job ? { body: job } : missing;
  }

  switch (path.slice("/v1/admin/".length)) {
    case "overview":
      return { body: overview(s) };
    case "activity":
      return { body: page(s.events, q, (e) => e.id) };
    case "roots":
      return { body: s.roots };
    case "libraries":
      return {
        body: s.libraries.map((library) => {
          const scans = s.scans.filter((scan) => scan.library_id === library.id).sort(compareScans);
          return {
            ...library,
            last_scan: scans[0] ?? null,
            scanned_at: scans.find((scan) => scan.outcome === "completed")?.finished_at ?? null,
          };
        }).sort((a, b) => a.name.localeCompare(b.name)),
      };
    case "scans": {
      const before = q.get("before");
      const cursor = s.scans.find((scan) => scan.id === before);
      if (before && Number(q.get("offset") ?? 0) !== 0) return problem(400, "invalid_input");
      if (before && !cursor) return { body: [] };
      const rows = s.scans.filter((scan) =>
        (q.get("active") !== "true" || !scan.finished_at) &&
        (!q.has("library_id") || scan.library_id === q.get("library_id")) &&
        (!cursor || compareScans(scan, cursor) > 0)
      ).sort(compareScans);
      return { body: page(rows, q) };
    }
    case "queues":
      return { body: s.queues };
    case "jobs": {
      const rows = s.jobs.filter((job) =>
        (["queue", "kind", "state"] as const).every((field) =>
          !q.has(field) || job[field] === q.get(field)
        )
      );
      return { body: page(rows, q, (j) => j.id) };
    }
    case "schedules":
      return { body: s.schedules };
    case "runs":
      return { body: page(s.runs, q, (x) => x.job_id) };
    case "metadata": {
      const rows = s.lookups.filter((item) =>
        (!q.has("state") || item.state === q.get("state")) &&
        (!q.has("library_id") || item.library_id === q.get("library_id"))
      );
      const offset = Number(q.get("offset") ?? 0);
      return { body: rows.slice(offset, offset + Number(q.get("limit") ?? 50)) };
    }
    case "load":
      return { body: s.load };
    case "history":
      return { body: loadHistory(q.get("range") ?? "day") };
    case "history/jobs":
      return { body: jobHours(q.get("range") === "week" ? 168 : 24) };
    case "system":
      return {
        body: {
          version: "0.3.0",
          os: "Debian 13",
          architecture: "x86_64",
          processor: "Example Core 8",
          cores: 8,
          threads: 16,
          memory_total_bytes: 64_000_000_000,
          graphics: ["Example Graphics"],
          server_uptime_seconds: 7_200,
          computer_uptime_seconds: 864_000,
        } satisfies Schema["SystemReport"],
      };
    case "storage":
      return { body: s.storage };
    case "library-cards":
      return {
        body: {
          disks: s.storage.disks.map((d) => ({ ...d, network: false })),
          libraries: s.libraries.map((l): Schema["Card"] => ({
            id: l.id,
            name: l.name,
            kind: l.kind,
            files: 0,
            notes: 0,
            bytes: 0,
            items: l.kind === "movies"
              ? { movie: 2140 }
              : l.kind === "music"
              ? { artist: 9000, album: 80000, track: 360000 }
              : { series: 312, season: 900, episode: 14870 },
            pictures: [],
            problems: l.id === films ? 15 : 0,
          })),
        } satisfies Schema["Cards"],
      };
    case "traffic":
      return { body: s.traffic };
    case "logs": {
      const before = Number(q.get("before") ?? Infinity);
      const until = Date.parse(q.get("until") ?? "") || Infinity;
      return {
        body: matchingLines(s.logs, q).filter((line) =>
          line.sequence < before && Date.parse(line.at) <= until
        ).slice(0, Number(q.get("limit") ?? 50)),
      };
    }
    case "logs/summary":
      return { body: logSummary(s.logs, q) };
    case "resources":
      return { body: s.resources };
    case "diagnostics":
      return { body: s.report };
    case "hardware":
      return { body: s.hardware };
    case "playback":
      return { body: s.playback };
    case "sonic":
      return { body: s.sonic };
    case "users":
      return { body: s.users };
    case "sessions":
      return { body: s.sessions };
    default:
      return missing;
  }
}

/** `open()`'s `network` option for a stand-in server at `origin`. */
export function network(s: ServerState) {
  const route = (r: Request) => answer(s, r);
  return Object.fromEntries(
    ["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => [m + " " + origin + "/*", route]),
  );
}
/** `open()`'s `storage` option for an app already signed in to the stand-in server. */
export const signedInStorage = {
  "heya.server": origin,
  "heya.token": testToken,
  "heya.username": "owner",
  // The tests press the links of Music's Library, which starts closed.
  "heya.sidebar.closed": '{"Library":false}',
};
