// The video playback intent (backend docs/client.md, "Video playback intent").
// The server picks the file, the tracks, the start and what plays next; the
// player renders its answer. This module keeps the contract's shapes and the
// client's reading of them (errors, track names, languages) in one place.
import { Video } from "heya-native";
import { untracked } from "nsh";
import { describe, failure, request, type Schema, sessionVersion } from "./client";
import { type ServerItem, serverItem } from "./itemRecords";
import type { PlayProfile } from "./files";
import type { PlaybackPlan, PlaybackQuality, PlaybackSession } from "./types";

/** A fragmented MP4 restarts at an offset: the player's time 0 is this file time, in seconds. */
export const streamStart = (plan: PlaybackPlan & { stream_start_ms?: number | null }) =>
  plan.action !== "direct" && plan.output?.container === "fmp4"
    ? (plan.stream_start_ms ?? 0) / 1000
    : 0;
/** Whether the stream is a restartable fragmented MP4, which seeks outside what it delivered by renewing. */
export const restartable = (plan: PlaybackPlan) =>
  plan.action !== "direct" && plan.output?.container === "fmp4";

export type PlayIntent = Schema["VideoIntent"];
/** A season context stops at the season's end; a series context continues across seasons. */
export type PlayContext = Schema["PlaybackContext"];
export interface PlayRequest {
  item: string;
  intent: PlayIntent;
  context?: PlayContext;
  /** An explicit version. */
  file_id?: string;
  /** FFprobe stream indices. A subtitle of -1 turns subtitles off. Omitted: the account's preferences. */
  audio_track?: number;
  subtitle_track?: number;
}
/** An audio or subtitle track. `id` is the source's FFprobe stream index. */
export interface PlayTrack {
  id: number;
  language?: string | null;
  label?: string | null;
  codec?: string | null;
  default?: boolean;
  forced?: boolean;
  external?: boolean;
  commentary?: boolean;
  /** Sound: how many channels, when the file names it. */
  channels?: number | null;
  selected?: boolean;
  /** Set on a subtitle that was downloaded for this file. */
  downloaded?: Schema["DownloadedSubtitle"] | null;
}
export type PlayPart = Schema["VideoPart"] & { start_ms: number };
export interface PlayVersion {
  file_id: string;
  part_index: number;
  selected: boolean;
  size_bytes?: number | null;
  width?: number | null;
  height?: number | null;
  hdr?: boolean;
  cut?: string | null;
}
/** An ISO 639-2 code, or `original`, `off` or `forced`, with its label. */
export type Language = Schema["PlaybackLanguage"];
export type Languages = Schema["PlaybackLanguages"];
/** Display text, shown as is. */
export type PlaySummary = Schema["PlaybackSummary"];
export interface UpNext {
  action: "next_part" | "next_episode" | "none";
  item?: ServerItem | null;
  /** Relative to the playing file. */
  show_at_ms?: number | null;
  autoplay: boolean;
  countdown_seconds?: number | null;
  consecutive?: number | null;
  still_watching_after?: number | null;
  requires_confirmation?: boolean;
}
export interface PlayResponse extends
  Omit<
    Schema["VideoPlayback"],
    | "item"
    | "playback"
    | "duration_ms"
    | "parts"
    | "versions"
    | "audio_tracks"
    | "subtitle_tracks"
    | "up_next"
    | "previous"
  > {
  item: ServerItem;
  playback: PlaybackSession;
  duration_ms: number | null;
  parts: PlayPart[];
  versions: PlayVersion[];
  audio_tracks: PlayTrack[];
  subtitle_tracks: PlayTrack[];
  up_next: UpNext;
  /** The episode before this one in the sequence, shuffled or not. */
  previous?: ServerItem | null;
}
export interface TrackChange extends Omit<Schema["Switched"], "replacement"> {
  /** Keep the playing URL; otherwise open `replacement`. */
  replacement?: PlayResponse | null;
}

function playResponse(value: Schema["VideoPlayback"]): PlayResponse {
  const next = value.up_next.item;
  return {
    ...value,
    item: serverItem(value.item),
    duration_ms: value.duration_ms ?? null,
    parts: value.parts.map((part) => ({ ...part, start_ms: part.start_ms ?? 0 })),
    previous: value.previous == null ? undefined : serverItem(value.previous),
    up_next: { ...value.up_next, item: next == null ? next : serverItem(next) },
  };
}

export const play = (body: PlayRequest, profile: PlayProfile) => {
  const toneMap = profile.preset === "native" && !profile.hdr && Video.clientToneMapping();
  return request("POST", "/v1/play", {
    body: { ...body, profile: { ...profile, client_tone_mapping: toneMap ? true : undefined } },
  }).then(playResponse);
};
export const changeQuality = (
  playback: string,
  quality: PlaybackQuality,
  part_position_ms: number,
) =>
  request("POST", "/v1/play/{id}/quality", {
    path: { id: playback },
    body: { quality, part_position_ms },
  }).then(playResponse);

// Only the mounted video owns a preparation. Never block a switch on a
// speculative request. Older servers continue to receive an ordinary /next.
let serial = 0;
let upcoming: {
  playback: string;
  version: number;
  preparation: number;
  position: number;
  ready: boolean;
} | undefined;

function release(entry: NonNullable<typeof upcoming>) {
  if (entry.version !== untracked(sessionVersion)) return;
  void request("DELETE", "/v1/play/{id}/prepare", {
    path: { id: entry.playback },
    query: { preparation: entry.preparation },
  }).catch(() => {});
}

export function discardNext(playback: string) {
  if (upcoming?.playback !== playback) return;
  const entry = upcoming;
  upcoming = undefined;
  release(entry);
}

export function prepareNext(playback: string, position: number, preferred_height?: number) {
  if (upcoming?.playback === playback) {
    upcoming.position = position;
    return;
  }
  if (upcoming) discardNext(upcoming.playback);
  const entry = {
    playback,
    position,
    preparation: ++serial,
    version: untracked(sessionVersion),
    ready: false,
  };
  upcoming = entry;
  void request("POST", "/v1/play/{id}/prepare", {
    path: { id: playback },
    body: { preparation: entry.preparation, part_position_ms: position, preferred_height },
  }).then(() => {
    if (upcoming === entry) entry.ready = true;
    else release(entry);
  }).catch(() => {
    // Keep the failed attempt until the next seek or file change.
    // Progress events must not start a storm of preparation requests.
    if (upcoming === entry) release(entry);
  });
}

export function reachedEnd(playback: string, duration: number) {
  if (upcoming?.playback === playback) upcoming.position = Math.round(duration * 1000);
}

/** Set `automatic` only when the player moves on by itself. */
export function playNext(playback: string, automatic: boolean) {
  const prepared = upcoming?.playback === playback ? upcoming : undefined;
  const use = automatic && prepared?.ready && prepared.version === untracked(sessionVersion);
  if (use) upcoming = undefined;
  else discardNext(playback);
  return request("POST", "/v1/play/{id}/next", {
    path: { id: playback },
    body: {
      automatic,
      ...(use && prepared
        ? { preparation: prepared.preparation, part_position_ms: prepared.position }
        : {}),
    },
  }).then(playResponse);
}

/** Goes back one episode in the session's sequence. */
export function playPrevious(playback: string) {
  discardNext(playback);
  return request("POST", "/v1/play/{id}/previous", { path: { id: playback } }).then(playResponse);
}

let fallback: string | undefined;
export function requestCompatibleStream(playback: string) {
  fallback = playback;
}
export function renewPlay(playback: string, part_position_ms: number) {
  discardNext(playback);
  const convert = fallback === playback;
  if (convert) fallback = undefined;
  return request("POST", "/v1/play/{id}/renew", {
    path: { id: playback },
    body: { part_position_ms, ...(convert ? { decoder_failed: true } : {}) },
  }).then(playResponse);
}
export async function changeTracks(
  playback: string,
  audio_track: number | null,
  subtitle_track: number,
  part_position_ms: number,
): Promise<TrackChange> {
  const change = await request("POST", "/v1/play/{id}/tracks", {
    path: { id: playback },
    body: {
      ...(audio_track == null ? {} : { audio_track }),
      subtitle_track,
      part_position_ms,
    },
  });
  const replacement = change.replacement;
  return { ...change, replacement: replacement == null ? replacement : playResponse(replacement) };
}
/** The language choices for the playback preferences. */
export const languageChoices = () => request("GET", "/v1/languages");

/** Why a play request failed, for the viewer. A 404 never says whether the title exists. */
export function playProblem(e: unknown, web = false): { message: string; retry: boolean } {
  const f = failure(e);
  if (f.status === 404) return { message: "This title is not available.", retry: false };
  if (f.status === 409 && f.code === "no_next") {
    return { message: "Nothing plays next.", retry: false };
  }
  if (f.status === 409 && f.code === "no_previous") {
    return { message: "This is the first episode.", retry: false };
  }
  if (f.status === 409 && f.code === "playback_changed") {
    return { message: "Playback changed. Try again from the current position.", retry: true };
  }
  if (f.status === 409 && f.code === "sequence_changed") {
    return {
      message: "Up Next changed on the server. Reopen this title to get the current episode order.",
      retry: false,
    };
  }
  if (f.status === 410 && f.code === "playback_expired") {
    return {
      message: "The playback session expired. Try again to continue watching.",
      retry: true,
    };
  }
  // Both pass: another device stops, or the server has room again.
  if (f.code === "stream_limit" || f.kind === "busy") return { message: describe(e), retry: true };
  // Of the conflicts left, rescan_required says that the file changed. The others answer /next.
  if (f.status === 409 && f.code !== "confirmation_required" && f.code !== "autoplay_disabled") {
    return {
      message: "The file changed on the server. Try again once the library has been scanned.",
      retry: true,
    };
  }
  if (f.status === 503 && f.code === "transcoder_unavailable") {
    return {
      message: "The server cannot convert this video right now. Try again in a moment.",
      retry: true,
    };
  }
  if (f.status === 422) {
    const why: Record<string, string> = {
      invalid_stream: "The selected track cannot play from this file.",
      encrypted: "This file is encrypted, so it cannot play.",
      not_playable: "No file of this title passed inspection.",
      missing_source: "The file for this title is missing.",
      invalid_track: "That track is not available for this file.",
      quality_unavailable: "That quality is unavailable for this file.",
      dolby_vision_profile_5:
        "Dolby Vision profile 5 needs a Dolby Vision player or a server that can convert it, and neither is available here. Try another version.",
      unsupported_dolby_vision:
        "This Dolby Vision version needs a compatible display. Try another version.",
      unsupported_subtitle: "This subtitle format cannot play here. Choose another subtitle track.",
    };
    if (web && (f.code === "no_compatible_output" || f.code === "invalid_profile")) {
      return {
        message: "This file needs the Heya desktop app: the browser cannot play its format.",
        retry: false,
      };
    }
    return { message: why[f.code] ?? "This title cannot play on this device.", retry: false };
  }
  return { message: describe(e), retry: false };
}

const languageNames: Record<string, string> = {
  eng: "English",
  dan: "Danish",
  jpn: "Japanese",
  kor: "Korean",
  fre: "French",
  fra: "French",
  ger: "German",
  deu: "German",
  spa: "Spanish",
  ita: "Italian",
  swe: "Swedish",
  nor: "Norwegian",
  fin: "Finnish",
  chi: "Chinese",
  zho: "Chinese",
  por: "Portuguese",
  dut: "Dutch",
  nld: "Dutch",
  pol: "Polish",
  rus: "Russian",
  ukr: "Ukrainian",
  cze: "Czech",
  ces: "Czech",
  slo: "Slovak",
  slk: "Slovak",
  slv: "Slovenian",
  hrv: "Croatian",
  srp: "Serbian",
  bul: "Bulgarian",
  rum: "Romanian",
  ron: "Romanian",
  hun: "Hungarian",
  gre: "Greek",
  ell: "Greek",
  tur: "Turkish",
  ara: "Arabic",
  heb: "Hebrew",
  hin: "Hindi",
  tam: "Tamil",
  tel: "Telugu",
  tha: "Thai",
  vie: "Vietnamese",
  ind: "Indonesian",
  may: "Malay",
  msa: "Malay",
  ice: "Icelandic",
  isl: "Icelandic",
  est: "Estonian",
  lav: "Latvian",
  lit: "Lithuanian",
  cat: "Catalan",
};
/** A track's name for the menus: its language and what its label adds, else its kind and number. */
export function trackLabel(t: PlayTrack, kind: "audio" | "subtitles") {
  const code = t.language?.toLowerCase() ?? "";
  const language = languageNames[code];
  // A label such as "European" or "Commentary" does not say the language.
  if (t.label) {
    return language && !t.label.toLowerCase().includes(language.toLowerCase())
      ? language + " · " + t.label
      : t.label;
  }
  return language || code.toUpperCase() || (kind === "audio" ? "Audio " : "Subtitles ") + t.id;
}
// FFmpeg names codecs for machines; these are the names players show.
const codecNames: Record<string, string> = {
  h264: "H.264",
  hevc: "HEVC",
  subrip: "SRT",
  hdmv_pgs_subtitle: "PGS",
  dvd_subtitle: "VobSub",
  dvb_subtitle: "DVB",
  mov_text: "MP4 text",
  webvtt: "WebVTT",
  ass: "ASS",
  ssa: "SSA",
  ac3: "Dolby Digital",
  eac3: "Dolby Digital Plus",
  truehd: "TrueHD",
  dts: "DTS",
  aac: "AAC",
  opus: "Opus",
  flac: "FLAC",
  mp3: "MP3",
};
export const codecName = (code?: string) => code ? codecNames[code] ?? code.toUpperCase() : "";
const channelNames: Record<number, string> = { 1: "Mono", 2: "Stereo", 6: "5.1", 8: "7.1" };
/** Sound channels, as people say them ("5.1"). */
export const channelName = (count?: number | null) =>
  count ? channelNames[count] ?? count + " channels" : "";
/**
 * A track's second line: its codec, its channels and the flags that set it apart, unless its
 * label says them.
 */
export function trackNote(t: PlayTrack) {
  const label = t.label ?? "";
  const channels = channelName(t.channels);
  // The provider's release says more about a downloaded subtitle than its codec.
  if (t.downloaded) return t.downloaded.release || "Downloaded";
  return [
    t.commentary && !/comment/i.test(label) ? "Commentary" : "",
    codecName(t.codec ?? undefined),
    label.includes(channels) ? "" : channels,
    t.forced && !label.includes("Forced") ? "Forced" : "",
    t.external && !label.includes("External") ? "External" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
/** A version's name for "Play version": its cut, else its picture. */
export function versionLabel(v: PlayVersion) {
  const picture = [v.height ? v.height + "p" : "", v.hdr ? "HDR" : ""].filter(Boolean).join(" ");
  return v.cut
    ? [v.cut, picture].filter(Boolean).join(" · ")
    : picture || "Version " + (v.part_index + 1);
}

// Earlier clients saved labels; the server reads both. New choices save codes.
const legacy: Record<string, string> = {
  Original: "original",
  Off: "off",
  English: "eng",
  Danish: "dan",
  Japanese: "jpn",
};
/** The code for a saved audio or subtitle preference, which earlier clients saved as a label. */
export const preferenceCode = (value: string) => legacy[value] ?? value;
/** The choices Settings offers before the server's list arrives, and in fixture mode. */
export const fallbackLanguages: Languages = {
  audio: [
    { code: "original", label: "Original" },
    { code: "eng", label: "English" },
    { code: "dan", label: "Danish" },
    { code: "jpn", label: "Japanese" },
  ],
  subtitles: [
    { code: "off", label: "Off" },
    { code: "forced", label: "Forced only" },
    { code: "eng", label: "English" },
    { code: "dan", label: "Danish" },
  ],
};
