import { expect, open, test } from "nsh/test";
import { videoAnswer } from "../testing/video";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import type { VideoTrack } from "heya-native";
import { fixtureRows, nativeRows } from "./Stats";
import { trackNote as serverTrackNote } from "../api/play";
import { trackName, trackNote } from "./NativeVideo";
import { nativePlaybackProfile, playbackUrls, webPlaybackProfile } from "../api/files";
import type { PlaybackSession } from "../api/types";
import type { ServerItem } from "../api/library";

// Headless runs have no libmpv: the player keeps its still image and
// fixture clock, and these check what the native path adds around it.

test("the native playback preset accepts limits and keeps each signed path in its session", () => {
  // The server picks tracks from the account's preferences; the profile says what libmpv renders itself.
  expect(nativePlaybackProfile({ max_height: 720 })).toEqual({
    preset: "native",
    adaptive: true,
    hdr: false,
    hls: true,
    max_channels: 8,
    passthrough: [],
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
    max_height: 720,
  });
  const origin = "http://127.0.0.1:1234";
  const ticket = "a".repeat(64);
  const playlist = "/v1/playback/test/index.m3u8?ticket=" + ticket;
  const subtitle = "/v1/playback/test/subtitles.vtt?ticket=" + ticket;
  const session: PlaybackSession = {
    id: "test",
    markers: [],
    url: playlist,
    subtitle_url: subtitle,
    expires_in_seconds: 14400,
    plan: {
      action: "transcode",
      container: "mkv",
      duration_ms: 10_000,
      subtitle: 3,
      video_codec: "hevc",
      audio_codec: "aac",
      channels: 2,
      copy_audio: false,
      height: 720,
      kbps: 3500,
      tone_map: true,
      deinterlace: false,
      reasons: ["hdr"],
      workload: "test",
      renditions: [{ width: 1280, height: 720, kbps: 3500 }, {
        width: 854,
        height: 480,
        kbps: 1800,
      }],
    },
  };
  const urls = playbackUrls(origin, "file", session, true);
  expect(urls?.renditions.map((r) => r.url)).toEqual([
    origin + playlist + "&rendition=0",
    origin + playlist + "&rendition=1",
  ]);
  expect(urls?.subtitleUrl).toBe(origin + subtitle);
  expect(playbackUrls(origin, "file", session, false)).toBeUndefined();
  for (
    const invalid of [
      "https://example.test" + subtitle,
      subtitle.replace("test/", "other/"),
      subtitle + "b",
    ]
  ) {
    expect(playbackUrls(origin, "file", { ...session, subtitle_url: invalid }, true))
      .toBeUndefined();
  }
});

test("the browser asks the server to play a title and mounts video for its signed URL", async () => {
  const movie: ServerItem = {
    id: "web-movie",
    kind: "movie",
    title: "Short film",
    library_id: "movies",
    children: 0,
    duration_ms: 12_000,
    runtime_minutes: 1,
    playable: true,
    resume_position: 0,
  };
  const answer = videoAnswer(movie, 12_000);
  let request: Record<string, unknown> | undefined;
  const app = await open("../App.tsx", {
    width: 1360,
    height: 890,
    platform: "web",
    storage: signedInStorage,
    network: browseNetwork({
      libraries: [{ id: "movies", name: "Cinema", kind: "movies", roots: 1 }],
      items: [movie],
    }, (r) => {
      const path = new URL(r.url).pathname;
      if (path === "/v1/play") {
        request = JSON.parse(r.body ?? "{}");
        return { status: 201, body: answer };
      }
      if (path.startsWith("/v1/playback/")) return { status: 204 };
    }),
  });
  let desktop = false;
  try {
    desktop = !!app.window("main").state();
  } catch {
    // The browser and its headless simulation do not expose a desktop window.
  }
  if (desktop) {
    console.log("Skipping browser playback: the selected target runs a desktop window.");
    return;
  }
  await app.press("id:tab-Movies");
  await app.waitFor("id:recent-web-movie");
  await app.press("id:recent-web-movie");
  await app.waitFor("id:hero-play");
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  expect(request).toEqual({ item: "web-movie", intent: "resume", profile: webPlaybackProfile() });
  await app.press("id:stats");
  expect(app.texts()).toContain("Browser video");
  expect(app.texts()).toContain("Direct play");
  await app.press("id:close-player");
  expect(app.shows("id:web-video")).toBe(false);
});

const track = (extra: Partial<VideoTrack>): VideoTrack => ({
  id: 1,
  kind: "audio",
  selected: false,
  default: false,
  forced: false,
  external: false,
  ...extra,
});

test("native track names and notes read libmpv's track list", () => {
  expect(trackName(track({ title: "Danish 5.1", language: "dan" }))).toBe("Danish 5.1");
  expect(trackName(track({ language: "eng" }))).toBe("English");
  expect(trackName(track({ kind: "sub", id: 3 }))).toBe("Subtitles 3");
  expect(trackNote(track({ codec: "ac3", channels: 6 }))).toBe("AC3 · 5.1");
  expect(trackNote(track({ codec: "aac", profile: "LC", channels: 2 }))).toBe("AAC · LC · Stereo");
});

test("a sound track says its codec, channels and commentary once", () => {
  expect(serverTrackNote({ id: 1, codec: "eac3", label: "English", channels: 6 }))
    .toBe("Dolby Digital Plus · 5.1");
  expect(serverTrackNote({ id: 1, codec: "eac3", label: "Surround 5.1", channels: 6 }))
    .toBe("Dolby Digital Plus");
  expect(
    serverTrackNote({ id: 2, codec: "opus", label: "Director", commentary: true, channels: 2 }),
  )
    .toBe("Commentary · Opus · Stereo");
  expect(serverTrackNote({ id: 2, codec: "opus", label: "Commentary", commentary: true }))
    .toBe("Opus");
});

test("statistics rows format libmpv's figures and the fixture's details", () => {
  const rows = Object.fromEntries(
    nativeRows({
      fileFormat: "mkv",
      videoFormat: "hevc",
      width: 1920,
      height: 1080,
      pixelFormat: "videotoolbox",
      hardwarePixelFormat: "p010",
      estimatedFps: 24,
      hwdecCurrent: "videotoolbox",
      gamma: "pq",
      signalPeak: 10,
      avsync: 0.0021,
      videoBitrate: 4_250_000,
      position: 12,
      duration: 60,
      renderer: "libmpv software → wgpu",
      surface: "1280×720",
      renderedFrames: 48,
    }),
  );
  expect(rows["Renderer"]).toBe("libmpv software → wgpu  ·  1280×720  ·  48 frames");
  expect(rows["Resolution"]).toBe("1920×1080  ·  videotoolbox  ·  p010");
  expect(rows["Decoder"]).toBe("videotoolbox (hardware)");
  expect(rows["Range"]).toBe("HDR10 (PQ)");
  expect(rows["A/V sync"]).toBe("2.1 ms");
  expect(rows["Video bitrate"]).toBe("4.3 Mbit/s");
  expect(rows["Position"]).toBe("0:12 / 1:00");
  const fixture = Object.fromEntries(fixtureRows(undefined, 75, 600, 0));
  expect(fixture["Position"]).toBe("1:15 / 10:00");
  expect(fixture["Video"]).toBe("");
});

test("video bitrate falls back to the file average when the packet rate is missing", () => {
  expect(
    Object.fromEntries(
      nativeRows({ videoBitrate: 0, fileSize: 50_000_000, duration: 100 }),
    )["Video bitrate"],
  )
    .toBe("4 Mbit/s (file average)");
  expect(
    Object.fromEntries(
      nativeRows({ videoBitrate: 5_000_000, fileSize: 50_000_000, duration: 100 }),
    )["Video bitrate"],
  )
    .toBe("5 Mbit/s");
  expect(Object.fromEntries(nativeRows({ fileSize: 50_000_000, duration: 0 }))["Video bitrate"])
    .toBe("");
});
