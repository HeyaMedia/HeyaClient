import { expect, open, test } from "../fixtures/launch";
import type { AccessibilityNode } from "nsh/test";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import type { VideoTrack } from "heya-native";
import { fixtureRows, nativeRows } from "./Stats";
import { trackNote as serverTrackNote } from "../api/play";
import { trackName, trackNote } from "./NativeVideo";
import { nativePlaybackProfile, playbackUrls, webPlaybackProfile } from "../api/files";
import type { PlayResponse } from "../api/play";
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

test("statistics, mute, seek keys and full screen in the video player", async () => {
  const app = await open("../App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-blade-runner-2049");
  await app.press("id:hero-play");
  await app.waitFor("id:play-pause");
  if (app.texts().includes("SAMPLE VIDEO")) {
    await app.press("id:stats");
    await app.waitFor("text:VIDEO BITRATE");
    expect(app.texts()).toContain("RENDERER");
    await app.press("id:video-speed");
    await app.press("id:video-speed-1.5");
    await app.waitUntil(() => app.texts().filter((text) => text === "1.5×").length === 2);
    await app.press("id:play-pause");
    await app.waitUntil(() => app.accessibility("id:play-pause")?.name === "Play");
    await app.keyboard.press("home");
    await app.keyboard.press("l");
    await app.waitFor("text:0:10");
    await app.press("id:play-pause");
    await app.keyboard.press("escape");
    expect(app.shows("id:play-pause")).toBe(false);
    return;
  }
  await app.press("id:play-pause");
  expect(app.texts()).toContain("PREVIEW");

  await app.keyboard.press("i");
  expect(app.texts()).toContain("STATS FOR NERDS");
  expect(app.texts()).toContain("Fixture: no media is decoded");
  expect(app.texts()).toContain("HEVC Main 10  ·  4K  ·  HDR10");
  expect(app.texts()).toContain("TrueHD Atmos  ·  7.1  ·  English");
  await app.press("id:close-stats");
  expect(app.texts()).not.toContain("STATS FOR NERDS");
  await app.press("id:stats");
  expect(app.accessibility("id:stats")?.selected).toBe(true);
  await app.keyboard.press("i");
  expect(app.texts()).not.toContain("STATS FOR NERDS");

  await app.keyboard.press("home");
  await app.keyboard.press("l");
  await app.keyboard.press("l");
  expect(app.texts()).toContain("0:20");
  await app.keyboard.press("j");
  expect(app.texts()).toContain("0:10");

  await app.keyboard.press("m");
  expect(app.accessibility("id:video-mute")?.name).toBe("Unmute");
  await app.press("id:video-mute");
  expect(app.accessibility("id:video-mute")?.name).toBe("Mute");

  if (app.shows("id:fullscreen")) {
    await app.keyboard.press("f");
    expect(app.accessibility("id:fullscreen")?.name).toBe("Exit full screen");
    // Escape leaves full screen first, then closes the player.
    await app.keyboard.press("escape");
    expect(app.accessibility("id:fullscreen")?.name).toBe("Full screen");
    expect(app.shows("id:play-pause")).toBe(true);
  }
  await app.keyboard.press("escape");
  expect(app.shows("id:play-pause")).toBe(false);
  expect(app.texts()).toContain("Resume at 0:10");
});

test("video controls hide after three seconds and return on pointer and key input", async () => {
  const app = await open("../App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-blade-runner-2049");
  await app.press("id:hero-play");
  const controls = () => (app.viewStyle("id:play-pause")?.effectiveOpacity ?? 0) > 0;
  const hasControl = (node: AccessibilityNode | null, name: string): boolean =>
    !!node && (node.name === name || node.children.some((child) => hasControl(child, name)));
  await app.wait(2800);
  expect(controls()).toBe(true);
  await app.waitUntil(() => !controls(), { timeout: 1000 });
  const tree = app.accessibility();
  for (const name of ["Pause", "Subtitles", "Close player"]) {
    expect(hasControl(tree, name)).toBe(true);
  }

  await app.hover("id:video-player");
  expect(controls()).toBe(true);
  await app.hover("id:video-speed");
  await app.press("id:video-speed", { position: { x: 8, y: 12 } });
  await app.waitFor("id:video-speed-1");
  await app.wait(3500);
  expect(app.shows("id:video-speed-1")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("id:video-speed-1")).toBe(false);
  expect(controls()).toBe(true);

  await app.press("id:captions");
  await app.waitFor("id:subtitle-Off");
  await app.keyboard.press("escape");
  await app.wait(3500);
  expect(controls()).toBe(true);
  // A click on the picture pauses, which keeps the controls. The next one plays.
  await app.press("id:video-player");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  await app.wait(3500);
  expect(controls()).toBe(true);
  await app.press("id:video-player");
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
  await app.wait(3500);
  expect(controls()).toBe(false);
  await app.keyboard.press("x");
  expect(controls()).toBe(true);
  await app.press("id:play-pause");
  await app.wait(3500);
  expect(controls()).toBe(true);

  if (app.texts().includes("PREVIEW")) {
    await app.press("id:captions");
    await app.press("id:subtitle-Danish");
    const raised = app.layout("id:subtitle-text")?.y ?? 0;
    await app.press("id:play-pause");
    await app.wait(3500);
    expect(app.layout("id:subtitle-text")?.y).toBeGreaterThan(raised);
  }
}, 60000);

test("a click that reaches the picture instead of the top bar goes back or does nothing", async () => {
  const app = await open("../App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-blade-runner-2049");
  await app.press("id:hero-play");
  const playing = () => app.accessibility("id:play-pause")?.name === "Pause";
  await app.hover("id:video-player");
  await app.waitUntil(() => !!app.layout("id:close-player"));
  expect(playing()).toBe(true);
  // The title bar beside the buttons.
  await app.press("id:video-player", { position: { x: 600, y: 20 } });
  expect(playing()).toBe(true);
  const back = app.layout("id:close-player")!;
  await app.press("id:video-player", {
    position: { x: back.x + back.width / 2, y: back.y + back.height / 2 },
  });
  await app.waitFor("id:video-player", { state: "gone" });
});

test("speed menu offers all rates and resets on the next title", async () => {
  const app = await open("../App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-TV");
  await app.press("id:side-Series");
  await app.press("id:result-breaking-bad");
  await app.press("id:season-1");
  await app.press("id:play-breaking-bad-s1-e1");
  await app.hover("id:video-player");
  await app.press("id:play-pause");
  await app.waitUntil(() => app.accessibility("id:play-pause")?.name === "Play");
  await app.hover("id:video-speed");
  await app.press("id:video-speed", { position: { x: 8, y: 12 } });
  await app.waitFor("id:video-speed-1");
  for (const speed of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) {
    expect(app.shows("id:video-speed-" + speed)).toBe(true);
  }
  expect(app.accessibility("id:video-speed-1")?.checked).toBe("true");
  await app.press("id:video-speed-1.75");
  await app.press("id:stats");
  expect(app.texts()).toContain("1.75×");
  await app.press("id:close-stats");
  await app.press("id:next-item");
  await app.waitUntil(() => app.texts().some((text) => text.includes("S1 E2")));
  await app.waitUntil(() => app.texts().includes("1×"));
  expect(app.texts()).not.toContain("1.75×");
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
  const answer: PlayResponse = {
    item: movie,
    file_id: "web-file",
    playback: {
      id: "web-session",
      url: "/v1/files/web-file/content?ticket=" + "a".repeat(64),
      subtitle_url: null,
      markers: [],
      expires_in_seconds: 60,
      plan: {
        action: "direct",
        container: "mp4",
        duration_ms: 12_000,
        video_codec: "h264",
        audio_codec: "aac",
        channels: 2,
        copy_audio: true,
        height: 1080,
        kbps: 5000,
        tone_map: false,
        deinterlace: false,
        reasons: [],
        workload: "direct",
      },
    },
    position_ms: 0,
    duration_ms: 12_000,
    part_index: 0,
    part_position_ms: 0,
    parts: [{ index: 0, file_id: "web-file", start_ms: 0, duration_ms: 12_000 }],
    versions: [{ file_id: "web-file", part_index: 0, selected: true, height: 1080 }],
    audio_tracks: [],
    subtitle_tracks: [],
    languages: { audio: [], subtitles: [] },
    summary: { video: "1080p · H.264", audio: "AAC · Stereo" },
    up_next: { action: "none", autoplay: false },
  };
  let request: Record<string, unknown> | undefined;
  const app = await open("../App.tsx", {
    width: 1360,
    height: 890,
    platform: "web",
    storage: { ...signedInStorage, "heya.mode": "server" },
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
  expect(rows["Video bitrate"]).toBe("4.25 Mb/s");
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
    .toBe("4.00 Mb/s (file average)");
  expect(
    Object.fromEntries(
      nativeRows({ videoBitrate: 5_000_000, fileSize: 50_000_000, duration: 100 }),
    )["Video bitrate"],
  )
    .toBe("5.00 Mb/s");
  expect(Object.fromEntries(nativeRows({ fileSize: 50_000_000, duration: 0 }))["Video bitrate"])
    .toBe("");
});
