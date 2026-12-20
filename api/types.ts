// Response and request shapes of the Heya server, from its OpenAPI document
// (GET /openapi.json). The server returns RFC 3339 timestamps in UTC.

export interface Problem {
  code: string;
}
export interface Login {
  token: string;
}
export interface Profile {
  id: string;
  username: string;
  admin: boolean;
}
/** A library the signed-in account can read (GET /v1/libraries). */
export interface Library {
  id: string;
  name: string;
  kind: string;
  roots: number;
}

export interface Traffic {
  requests: number;
  client_errors: number;
  server_errors: number;
  active_transfers: number;
  transfers: number;
  /** File bytes read into HTTP responses since this process started. */
  media_bytes_read: number;
}
export interface Process {
  id: string;
  version: string;
  http: boolean;
  worker: boolean;
  cron: boolean;
  metadata_configured: boolean;
  started_at: string;
  last_seen_seconds: number;
  online: boolean;
}
export interface Database {
  postgres_version: string;
  size_bytes: number;
  migration: number;
  connections: number;
  idle: number;
}
export interface Counts {
  users: number;
  sessions: number;
  running_scans: number;
  failed_scans_24h: number;
}
export interface QueueStatus {
  name: string;
  paused: boolean;
  registered: boolean;
  waiting: number;
  running: number;
  completed: number;
  discarded: number;
  cancelled: number;
  oldest_wait_seconds?: number | null;
}
export interface Schedule {
  enabled: boolean;
  name: string;
  /** Five-field cron expression in UTC. */
  expression: string;
  /** Next automatic dispatch in UTC. Null when paused. */
  next_run?: string | null;
  last_run?: string | null;
  state?: string | null;
  affected?: number | null;
}
export interface LibraryStats {
  libraries: number;
  files: number;
  identified: number;
  needs_review: number;
  invalid_media: number;
  invalid_sidecars: number;
}
export interface Stats {
  service: string;
  version: string;
  queue: { waiting: number; running: number; discarded: number };
  library: LibraryStats;
  schedules: Schedule[];
}
export interface Synchronization {
  connected_before: boolean;
  completed_cursor: number;
  catalog_cursor: number;
  next_poll: string;
  last_sync_at?: string | null;
  last_activity_at?: string | null;
  last_error_at?: string | null;
  last_activity?: { busy: boolean; submitted: number; completed: number; changes: number; reads: number } | null;
  pending_snapshots: number;
  failed_snapshots: number;
  /** Lookup counts by state. */
  lookup_counts: Record<string, number>;
}
export interface Event {
  id: number;
  occurred_at: string;
  actor_id?: string | null;
  username?: string | null;
  action: string;
  subject: string;
  subject_name?: string | null;
}
export interface Overview {
  observed_at: string;
  traffic: Traffic;
  stats: Stats;
  processes: Process[];
  database: Database;
  counts: Counts;
  queues: QueueStatus[];
  metadata: Synchronization;
  activity: Event[];
}

export const kinds = ["movies", "tv", "anime", "music", "books", "audiobooks"] as const;
export type Kind = (typeof kinds)[number];

/** The scan report a library keeps from its last successful scan. */
export interface Report {
  library?: string;
  classes?: Record<string, number>;
  probes?: number;
  decode_checks?: number;
  restored?: number;
  moved?: number;
  replaced?: number;
  files?: number;
  identified?: number;
  needs_review?: number;
  invalid_media?: number;
  invalid_sidecars?: number;
  added?: number;
  updated?: number;
  unchanged?: number;
  missing?: number;
}
export interface AdminLibrary {
  id: string;
  name: string;
  kind: string;
  root_path: string;
  watch: boolean;
  scheduled: boolean;
  enrich: boolean;
  refresh_metadata?: boolean;
  upstream: boolean;
  indexed: boolean;
  scanned_at?: string | null;
  last_report?: Report | null;
  last_attempt_id?: number | null;
  last_stage?: string | null;
  last_error_code?: string | null;
  items: number;
  missing: number;
  indexed_bytes: number;
}
export interface NewLibrary {
  name: string;
  kind: Kind;
  root_path: string;
}
export interface LibrarySettings {
  root_path?: string;
  name?: string;
  watch?: boolean;
  scheduled?: boolean;
  enrich?: boolean;
  refresh_metadata?: boolean;
  upstream?: boolean;
}
export interface ScanOptions {
  reprobe?: boolean;
  verify?: boolean;
}
export interface Issue {
  id: string;
  path: string;
  class: string;
  issue?: string | null;
  probe_error?: string | null;
  missing: boolean;
}
/** walking, inspecting, publishing, completed, failed, cancelled or interrupted. */
export interface Attempt {
  id: number;
  library_id: string;
  library: string;
  job_id?: number | null;
  stage: string;
  started_at: string;
  finished_at?: string | null;
  total?: number | null;
  processed: number;
  progress_unit?: "entries" | "files";
  error_code?: string | null;
  report?: Report | null;
}

export interface Job {
  marker_processed?: number | null;
  marker_reused?: number | null;
  marker_failed?: number | null;
  marker_detected?: number | null;
  id: number;
  queue: string;
  kind: string;
  state: string;
  attempt: number;
  max_attempts: number;
  created_at: string;
  scheduled_at: string;
  attempted_at?: string | null;
  finalized_at?: string | null;
  task?: string | null;
  library_id?: string | null;
  error_code?: string | null;
}
export interface Delivery {
  job_id: number;
  state: string;
}
export interface Run {
  job_id: number;
  name: string;
  queued_at: string;
  started_at?: string | null;
  finished_at?: string | null;
  state: string;
  affected?: number | null;
}
export interface Hit {
  /** Installation-private token for a provider hit. Select within 15 minutes. */
  candidate?: string | null;
  date?: string | null;
  id?: string | null;
  kind: string;
  musicbrainz?: string | null;
  title: string;
}
export interface Lookup {
  id: string;
  library_id: string;
  kind: string;
  title: string;
  enabled: boolean;
  state: string;
  attempts: number;
  request_id?: string | null;
  entity_id?: string | null;
  error_code?: string | null;
  due?: string | null;
  refresh_pending: boolean;
  checked_at?: string | null;
  refresh_error?: string | null;
  candidates: Hit[];
}

export interface User {
  id: string;
  username: string;
  admin: boolean;
  enabled: boolean;
  library_ids: string[];
  sessions: number;
}
export interface AccountChanges {
  admin?: boolean;
  enabled?: boolean;
  /** Replaces the complete set of library grants. */
  library_ids?: string[];
  /** Resetting the password revokes all current sessions. */
  password?: string;
}
export interface SignIn {
  client_name?: string | null;
  id: string;
  user_id: string;
  username: string;
  current: boolean;
  created_at: string;
  expires_at: string;
  valid_tickets: number;
}

// Playback (docs/playback.md). A player sends its profile; the server plans
// direct play, remux, audio conversion or a transcode.
export type PlaybackAction = "direct" | "remux" | "convert_audio" | "transcode";
export interface PlaybackProfile {
  quality?: PlaybackQuality;
  preset?: "native" | "portable";
  adaptive?: boolean;
  containers?: string[];
  video_codecs?: string[];
  audio_codecs?: string[];
  max_channels?: number;
  max_width?: number | null;
  max_height?: number | null;
  max_kbps?: number | null;
  hdr?: boolean;
  dolby_vision?: boolean;
  ten_bit?: boolean;
  hls?: boolean;
  /** Absolute FFprobe stream indices. Omit audio to use the default track. */
  audio_stream?: number | null;
  subtitle_stream?: number | null;
  forced_subtitles?: boolean;
}
export type PlaybackQuality = "auto" | "original" | "2160p" | "1440p" | "1080p" | "720p" | "480p" | "360p" | "240p";
export type PlaybackDynamicRange = "sdr" | "hdr10" | "hlg" | "dolby_vision" | "unknown";

export interface PlaybackQualityOption {
  id: PlaybackQuality;
  label: string;
  max_kbps?: number | null;
  output: PlaybackOutput;
}

export interface PlaybackOutput {
  /** Dynamic range of the delivered stream, before rendering. */
  dynamic_range?: PlaybackDynamicRange | null;
  container: string;
  video_codec?: string | null;
  audio_codec?: string | null;
  channels?: number | null;
  width?: number | null;
  height?: number | null;
  kbps?: number | null;
}
export interface PlaybackRendition {
  width: number;
  height: number;
  kbps: number;
}
export interface PlaybackPlan {
  quality?: PlaybackQuality;
  quality_options?: PlaybackQualityOption[];
  client_tone_mapping?: boolean;
  output?: PlaybackOutput | null;
  action: PlaybackAction;
  container: string;
  video?: number | null;
  audio?: number | null;
  subtitle?: number | null;
  /** A subtitle stored alongside the video, with the scanned file revision. */
  external_subtitle?: { file_id: string; revision: string } | null;
  subtitle_delivery?: "webvtt" | "cues";
  /** The selected subtitle is part of the encoded picture. */
  burn_subtitle?: boolean;
  /** Highest bitrate first. Single-rendition plans omit this list or return it empty. */
  renditions?: PlaybackRendition[];
  video_codec: string;
  audio_codec: string;
  copy_audio: boolean;
  channels: number;
  height: number;
  kbps: number;
  duration_ms: number;
  tone_map: boolean;
  deinterlace: boolean;
  /** Why the plan is not direct play: "container", "video_codec", "bitrate"… */
  reasons: string[];
  workload: string;
}
export interface SkipMarker {
  kind: "intro" | "recap" | "credits";
  start_ms: number;
  end_ms: number;
  origin: "chapter" | "chromaprint";
}
export interface PlaybackSession {
  markers: SkipMarker[];
  id: string;
  plan: PlaybackPlan;
  /** Relative; resolve against the server origin. Treat it as a secret. */
  url: string;
  subtitle_url?: string | null;
  expires_in_seconds: number;
}
/** An active playback session as administration sees it (GET /v1/admin/playback). */
export interface Playback {
  client_name?: string | null;
  title?: string | null;
  id: string;
  file_id: string;
  username: string;
  created_at: string;
  last_read_at?: string | null;
  expires_at: string;
  plan: PlaybackPlan;
  last_segment?: number | null;
  last_segment_kbps?: number | null;
  seeks: number;
  delivered_bytes: number;
  decoder?: string | null;
  encoder?: string | null;
  error_code?: string | null;
}
export type Engine = "software" | "video_toolbox" | "nvidia" | "vaapi" | "quick_sync" | "amf";
export interface Device {
  id: string;
  index: number;
  name: string;
  engine: Engine;
  decode: boolean;
  encode: boolean;
}
export interface Measurement {
  decoder: string;
  encoder: string;
  elapsed_ms: number;
  usable: boolean;
}
/** FFmpeg devices and measured paths of the serving process (GET /v1/admin/hardware). */
export interface Diagnostics {
  devices: Device[];
  /** Measured paths in probe order. Only successful samples participate in selection. */
  benchmarks: Record<string, Measurement[]>;
  /** Reservations by CPU or physical adapter. Several engines can share a render node. */
  active: Record<string, number>;
  /** Paths in their three-minute cooldown after a failure. */
  cooling_down: number;
}

// Sonic analysis (docs/sonic.md).
export interface SonicLibrary {
  library_id: string;
  name: string;
  scheduled: boolean;
  pending: boolean;
  eligible: number;
  analyzed: number;
  failed: number;
  queued: number;
  mean_ms?: number | null;
  latest_provider?: string | null;
  /** Provider timings of the last worker check, such as {"cpu":{"us":812,"verified":true}}. */
  latest_timings?: Record<string, { us?: number; cosine?: number; verified?: boolean; error?: string }> | null;
}
export interface SonicOptions {
  /** Include the library in scheduled analysis (true) or leave it out (false); omit to keep. */
  scheduled?: boolean;
  /** Also queue cancelled and failed profiles. */
  retry?: boolean;
}

// Diagnostics (docs/admin.md#diagnostics). Not on every server yet.
export interface ResourceSample {
  /** Joins to an overview process ID. */
  instance_id: string;
  sampled_at: string;
  /** 100 is one fully occupied logical CPU; null for a process's first sample. */
  cpu_percent?: number | null;
  /** Memory of the server process. */
  resident_bytes: number;
  /** Memory of its host. */
  total_bytes: number;
  available_bytes: number;
  video_jobs: number;
}
export interface ServiceHealth {
  observed_at: string;
  http_processes: number;
  workers: number;
  schedulers: number;
  database_bytes: number;
  migration: number;
  scan_errors_24h: number;
  playback_errors: number;
  sonic_errors: number;
  sonic_profiles: number;
  pending_snapshots: number;
  failed_snapshots: number;
  peak_cpu_percent?: number | null;
  peak_resident_bytes?: number | null;
}
/** A support report without account names, paths, tokens, titles or raw errors. */
export interface SupportReport {
  version: string;
  os: string;
  architecture: string;
  ffmpeg: boolean;
  ffprobe: boolean;
  model_version: string;
  video_candidates: Engine[];
  services: ServiceHealth;
  library: LibraryStats;
  queue: { waiting: number; running: number; discarded: number };
}
