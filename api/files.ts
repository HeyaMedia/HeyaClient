// Playback of one file (docs/playback.md): the player sends its profile and
// gets a plan, or a session with a URL to open. Resolve URLs against the
// server origin and keep them out of logs: they carry a ticket.
import { Video } from "heya-native";
import { request } from "./client";
import type { PlaybackPlan, PlaybackProfile, PlaybackRendition, PlaybackSession } from "./types";

const id = (value: string) => encodeURIComponent(value);
export const plan = (file: string, profile: PlaybackProfile) =>
  request("POST", "/v1/files/{id}/plan", { path: { id: file }, body: profile });
export const startPlayback = (file: string, profile: PlaybackProfile) =>
  request("POST", "/v1/files/{id}/playback", { path: { id: file }, body: profile });
export const checkPlayback = (session: string) =>
  request("GET", "/v1/playback/{id}", { path: { id: session }, timeout: 5000 });
export const endPlayback = (session: string) =>
  request("DELETE", "/v1/playback/{id}", { path: { id: session } });

/** A playback profile plus what the player renders or passes on itself (POST /v1/play). FFmpeg codec names. */
export type PlayProfile = PlaybackProfile & {
  passthrough?: string[];
  subtitle_codecs?: string[];
  subtitle_delivery?: PlaybackPlan["subtitle_delivery"];
  /** The native renderer converts supported HDR originals for an SDR display. */
  client_tone_mapping?: boolean;
  /** Accepts a restartable fragmented MP4 stream instead of HLS. */
  fragmented_mp4?: boolean;
  direct_formats?: string[];
  /** Highest level and bit depth per codec, in FFprobe's level units. */
  video_limits?: { codec: string; max_level: number; bit_depth: number }[];
  /** A restarted MP4 stream may begin at the keyframe before the position. */
  keyframe_start?: boolean;
};

/** Native output uses HDR when available and can otherwise tone-map compatible originals. */
export function nativePlaybackProfile(overrides: PlayProfile = {}): PlayProfile {
  return {
    preset: "native",
    adaptive: true,
    hdr: (Video as typeof Video & { hdrOutput?: () => boolean }).hdrOutput?.() ?? false,
    hls: true,
    max_channels: 8,
    // The desktop app decodes every audio track itself.
    passthrough: [],
    // libmpv draws text and bitmap subtitles over the video.
    subtitle_codecs: [
      "ass",
      "ssa",
      "subrip",
      "webvtt",
      "mov_text",
      "hdmv_pgs_subtitle",
      "dvd_subtitle",
      "dvb_subtitle",
    ],
    ...overrides,
  };
}

// Codec strings per bit depth and level, highest level first. The level numbers
// are the ones FFprobe reports. Stop at 5.1 (4K at 60 frames): browsers check
// levels loosely, so a higher claim is not reliable.
const hevcLevels = [153, 150, 123, 120, 93];
const vp9Levels = [51, 50, 41, 40, 31];
const decoderProbes: {
  codec: string;
  bit_depth: number;
  levels: number[];
  name: (level: number) => string;
}[] = [
  { codec: "hevc", bit_depth: 8, levels: hevcLevels, name: (l) => "hvc1.1.6.L" + l + ".B0" },
  { codec: "hevc", bit_depth: 10, levels: hevcLevels, name: (l) => "hvc1.2.4.L" + l + ".B0" },
  ...[8, 10].map((depth) => ({
    codec: "av1",
    bit_depth: depth,
    levels: [13, 12, 9, 8, 5],
    name: (l: number) =>
      "av01.0." + String(l).padStart(2, "0") + "M." + String(depth).padStart(2, "0"),
  })),
  { codec: "vp9", bit_depth: 8, levels: vp9Levels, name: (l) => "vp09.00." + l + ".08" },
  { codec: "vp9", bit_depth: 10, levels: vp9Levels, name: (l) => "vp09.02." + l + ".10" },
];

/** The browser plays compatible files or fragmented MP4 with stereo audio and renders text cues. */
export function webPlaybackProfile(): PlayProfile {
  const host = globalThis as {
    document?: {
      createElement(tag: "video"): { canPlayType(type: string): string };
    };
    matchMedia?: (query: string) => { matches: boolean };
  };
  const probe = host.document?.createElement("video");
  const plays = (type: string) => probe?.canPlayType?.(type) === "probably";

  // A codec gets an entry only for levels and depths the browser confirms.
  const limits: NonNullable<PlayProfile["video_limits"]> = [];
  const sample = new Map([["h264", "avc1.640028"]]);
  for (const { codec, bit_depth, levels, name } of decoderProbes) {
    const level = levels.find((l) => plays('video/mp4; codecs="' + name(l) + '"'));
    if (level === undefined) continue;
    const limit = limits.find((l) => l.codec === codec);
    // One level applies to both depths, so keep the lower of the two.
    if (limit) {
      limit.bit_depth = bit_depth;
      limit.max_level = Math.min(limit.max_level, level);
    } else {
      limits.push({ codec, max_level: level, bit_depth });
      sample.set(codec, name(level));
    }
  }
  // HDR needs a display that shows it now and a 10-bit decoder.
  const hdr = !!host.matchMedia?.("(dynamic-range: high)").matches &&
    limits.some((l) => l.bit_depth >= 10);

  const formats: string[] = [];
  const audioNames = new Map([
    ["aac", "mp4a.40.2"],
    ["mp3", "mp3"],
    ["opus", "opus"],
  ]);
  for (const container of ["mp4", "webm"]) {
    for (const video of ["h264", "hevc", "vp9", "av1"]) {
      const videoName = sample.get(video);
      if (!videoName || (video === "hevc" && container === "webm")) continue;
      for (const audio of ["", "aac", "mp3", "opus"]) {
        const names = [videoName, audioNames.get(audio)].filter(Boolean).join(", ");
        if (plays("video/" + container + '; codecs="' + names + '"')) {
          formats.push([container, video, audio].join("/"));
        }
      }
    }
  }
  const supports = (part: number, name: string) =>
    formats.some((value) => value.split("/")[part] === name);
  const measured = typeof probe?.canPlayType === "function";
  return {
    preset: "portable",
    adaptive: false,
    hdr,
    video_limits: limits,
    hls: false,
    fragmented_mp4: true,
    keyframe_start: true,
    containers: measured ? ["mp4", "webm"].filter((c) => supports(0, c)) : ["mp4", "webm"],
    video_codecs: measured
      ? ["h264", "hevc", "vp9", "av1"].filter((c) => supports(1, c))
      : ["h264", "vp9"],
    audio_codecs: measured
      ? ["aac", "mp3", "opus"].filter((c) => supports(2, c))
      : ["aac", "mp3", "opus"],
    direct_formats: measured ? formats : undefined,
    max_channels: 2,
    subtitle_codecs: [],
    subtitle_delivery: "cues",
  };
}

export interface TicketedRendition extends PlaybackRendition {
  url: string;
}

/** An embedded stream index or an external file selected by the server. */
export function hasSelectedSubtitle(plan: PlaybackPlan) {
  const external = plan.external_subtitle;
  return plan.subtitle != null || (
    typeof external?.file_id === "string" && !!external.file_id &&
    typeof external.revision === "string" && !!external.revision
  );
}

/** Resolve only the expected same-session routes. Keep all URLs in memory. */
export function playbackUrls(origin: string, file: string, session: PlaybackSession, hls: boolean) {
  const direct = session.plan.action === "direct";
  // A converted stream is HLS, or a fragmented MP4 that restarts at an offset.
  const fragmented = !direct && session.plan.output?.container === "fmp4";
  const playback = "/v1/playback/" + id(session.id);
  // A smaller copy of a song is a direct session with its own path.
  const encoded = direct && session.url?.startsWith(playback + "/audio.m4a?");
  const expected = encoded
    ? playback + "/audio.m4a"
    : direct
    ? "/v1/files/" + id(file) + "/content"
    : fragmented
    ? playback + "/stream.mp4"
    : playback + "/index.m3u8";
  const [path, ticket, extra] = typeof session.url === "string" ? session.url.split("?") : [];
  if (
    (!hls && !direct && !fragmented) || path !== expected ||
    !/^ticket=[a-f0-9]{64}$/.test(ticket) || extra != null
  ) {
    return undefined;
  }
  if (fragmented && session.plan.renditions?.length) return undefined;
  // Both subtitle formats use the same session and ticket as the video.
  const subtitle = session.subtitle_url;
  const delivery = session.plan.subtitle_delivery ?? "webvtt";
  const extension = delivery === "cues" ? "json" : delivery === "webvtt" ? "vtt" : undefined;
  if (
    subtitle != null && (
      session.plan.burn_subtitle || !hasSelectedSubtitle(session.plan) ||
      !extension || subtitle !== playback + "/subtitles." + extension + "?" + ticket
    )
  ) {
    return undefined;
  }
  const variants = session.plan.renditions ?? [];
  if (
    !Array.isArray(variants) || (variants.length && (
      session.plan.action !== "transcode" || variants.length < 2 || variants.length > 3 ||
      variants.some((r, i) =>
        !r || ![r.width, r.height, r.kbps].every((n) => Number.isSafeInteger(n) && n > 0) ||
        (i > 0 && (r.kbps >= variants[i - 1].kbps || r.height >= variants[i - 1].height))
      )
    ))
  ) {
    return undefined;
  }
  const url = origin + session.url;
  // The backend's media playlists use the master path with a zero-based rendition index.
  const renditions: TicketedRendition[] = variants.map((r, i) => ({
    ...r,
    url: url + "&rendition=" + i,
  }));
  // Styled subtitles are extra: an unexpected URL only leaves the plain text ones.
  const ass = session.styled_subtitle_url;
  const fonts = session.subtitle_fonts_url;
  const styled = subtitle != null && ass === playback + "/subtitles.ass?" + ticket &&
      fonts === playback + "/fonts.json?" + ticket
    ? { url: origin + ass, fontsUrl: origin + fonts }
    : undefined;
  return { url, renditions, subtitleUrl: subtitle == null ? undefined : origin + subtitle, styled };
}
