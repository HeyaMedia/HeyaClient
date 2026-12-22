// Response and request shapes of the Heya server, from its OpenAPI document
// (GET /openapi.json). The server returns RFC 3339 timestamps in UTC.
import type { Schema } from "./client";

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

export type Traffic = Schema["Traffic"];
export type Process = Schema["Process"];
export type Database = Schema["Database"];
export type Counts = Schema["Counts"];
export type QueueStatus = Schema["QueueStatus"];
export type Schedule = Schema["Schedule"];
export type LibraryStats = Schema["LibraryStats"];
export type Stats = Schema["Stats"];
export type Synchronization = Schema["Synchronization"];
export type Event = Schema["Event"];
export type Overview = Schema["Overview"];

export const kinds = ["movies", "tv", "anime", "music", "books", "audiobooks"] as const;
export type Kind = (typeof kinds)[number];

export type AdminLibrary = Schema["AdminLibrary"];
export type LibraryPath = Schema["LibraryPath"];
export type NewLibrary = Schema["NewLibrary"];
export type LibrarySettings = Schema["LibrarySettings"];
export type ScanOptions = Schema["ScanOptions"];
export type Issue = Schema["Issue"];
export type Attempt = Schema["Attempt"];

export type Job = Schema["Job"];
export type Delivery = Schema["Delivery"];
export type Run = Schema["Run"];
export type Hit = Schema["Hit"];
export type Lookup = Schema["Lookup"];
export type User = Schema["User"];
export type AccountChanges = Schema["AccountChanges"];
export type SignIn = Schema["SignIn"];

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
export type PlaybackQuality =
  | "auto"
  | "original"
  | "2160p"
  | "1440p"
  | "1080p"
  | "720p"
  | "480p"
  | "360p"
  | "240p";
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
  source_dynamic_range?: PlaybackDynamicRange | null;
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
  kind: "intro" | "recap" | "credits" | "preview";
  start_ms: number;
  end_ms: number;
  origin: "chapter" | "chromaprint" | "online";
}
export interface PlaybackSession {
  markers: SkipMarker[];
  id: string;
  plan: PlaybackPlan;
  /** Relative; resolve against the server origin. Treat it as a secret. */
  url: string;
  subtitle_url?: string | null;
  /** The selected subtitle as ASS in file time, and the fonts attached to the file. */
  styled_subtitle_url?: string | null;
  subtitle_fonts_url?: string | null;
  expires_in_seconds: number;
}
// Sample playback sessions use the player model for the plan.
export type Playback = Omit<Schema["Playback"], "plan"> & { plan: PlaybackPlan };
export type Engine = Schema["Engine"];
export type Device = Schema["Device"];
export type Measurement = Schema["Measurement"];
export type Diagnostics = Schema["Diagnostics"];

export type SonicLibrary = Schema["SonicLibrary"];
export type SonicOptions = Schema["SonicOptions"];

export type ResourceSample = Schema["ResourceSample"];
export type ServiceHealth = Schema["ServiceHealth"];
export type SupportReport = Schema["SupportReport"];
