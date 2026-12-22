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

/** The browser plays compatible files or fragmented MP4 with stereo audio and renders text cues. */
export function webPlaybackProfile(): PlayProfile {
  const document = (globalThis as {
    document?: {
      createElement(tag: "video"): { canPlayType(type: string): string };
    };
  }).document;
  const probe = document?.createElement("video");
  const formats: string[] = [];
  const codec = new Map([
    ["h264", "avc1.640028"],
    ["vp9", "vp09.00.41.08"],
    ["av1", "av01.0.08M.08"],
    ["aac", "mp4a.40.2"],
    ["mp3", "mp3"],
    ["opus", "opus"],
  ]);
  if (probe?.canPlayType) {
    for (const container of ["mp4", "webm"]) {
      for (const video of ["h264", "vp9", "av1"]) {
        for (const audio of ["", "aac", "mp3", "opus"]) {
          const names = [codec.get(video), codec.get(audio)].filter(Boolean).join(", ");
          if (probe.canPlayType("video/" + container + '; codecs="' + names + '"') === "probably") {
            formats.push([container, video, audio].join("/"));
          }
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
    hdr: false,
    hls: false,
    fragmented_mp4: true,
    containers: measured ? ["mp4", "webm"].filter((c) => supports(0, c)) : ["mp4", "webm"],
    video_codecs: measured ? ["h264", "vp9", "av1"].filter((c) => supports(1, c)) : ["h264", "vp9"],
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
  const expected = direct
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
  return { url, renditions, subtitleUrl: subtitle == null ? undefined : origin + subtitle };
}
