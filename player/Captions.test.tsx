import { expect, test } from "nsh/test";
import { playbackUrls, webPlaybackProfile } from "../api/files";
import { streamStart } from "../api/play";
import type { PlaybackPlan, PlaybackSession } from "../api/types";
import { captionText } from "./Captions";

const renewed: PlaybackPlan & { stream_start_ms: number } = {
  action: "transcode",
  container: "mkv",
  output: { container: "fmp4" },
  stream_start_ms: 20_000,
  duration_ms: 30_000,
  subtitle: 3,
  video_codec: "h264",
  audio_codec: "aac",
  copy_audio: false,
  channels: 2,
  height: 360,
  kbps: 1800,
  tone_map: false,
  deinterlace: false,
  reasons: [],
  workload: "test",
};

test("captions include their start, stack overlaps in cue order, and exclude their end", () => {
  const cues = [
    { start_ms: 1000, end_ms: 2000, text: "First line\nSecond line" },
    { start_ms: 1500, end_ms: 2500, text: "Overlapping cue" },
    { start_ms: 2000, end_ms: 2400, text: "Next cue" },
  ];
  expect(captionText(cues, 999)).toBe("");
  expect(captionText(cues, 1000)).toBe("First line\nSecond line");
  expect(captionText(cues, 1500)).toBe("First line\nSecond line\nOverlapping cue");
  expect(captionText(cues, 2000)).toBe("Overlapping cue\nNext cue");
  expect(captionText(cues, 2500)).toBe("");
});

test("a renewed browser stream uses the file clock for captions", () => {
  const cues = [{ start_ms: 20_250, end_ms: 20_750, text: "After the seek" }];
  const at = (seconds: number) => captionText(cues, (streamStart(renewed) + seconds) * 1000);
  expect(at(0)).toBe("");
  expect(at(0.25)).toBe("After the seek");
  expect(at(0.75)).toBe("");
});

test("the web profile requests cues and subtitle URLs match the plan, session and ticket", () => {
  const origin = "http://127.0.0.1:1234";
  const ticket = "a".repeat(64);
  expect(webPlaybackProfile().subtitle_delivery).toBe("cues");
  for (
    const [delivery, extension, otherFormat] of [["cues", "json", "vtt"], [
      "webvtt",
      "vtt",
      "json",
    ]] as const
  ) {
    const path = "/v1/playback/test/subtitles." + extension + "?ticket=";
    const subtitle = path + ticket;
    const plan = { ...renewed, subtitle_delivery: delivery };
    const session: PlaybackSession = {
      id: "test",
      plan,
      url: "/v1/playback/test/stream.mp4?ticket=" + ticket,
      markers: [],
      expires_in_seconds: 3600,
      subtitle_url: subtitle,
    };
    const resolve = (response: PlaybackSession) => playbackUrls(origin, "file", response, false);
    expect(resolve(session)?.subtitleUrl).toBe(origin + subtitle);
    const sidecar = {
      ...plan,
      subtitle: null,
      external_subtitle: {
        file_id: "8c60e3b2-cba8-4af0-994f-08cf2bf444a1",
        revision: "1".repeat(64),
      },
    };
    expect(resolve({ ...session, plan: sidecar })?.subtitleUrl).toBe(origin + subtitle);
    expect(resolve({ ...session, plan: { ...plan, subtitle: null } })).toBeUndefined();
    expect(resolve({ ...session, plan: { ...sidecar, burn_subtitle: true } })).toBeUndefined();
    expect(resolve({ ...session, url: session.url + "g", subtitle_url: subtitle + "g" }))
      .toBeUndefined();
    for (
      const invalid of [
        origin + subtitle,
        subtitle.replace("test/", "other/"),
        subtitle.replace(extension + "?", otherFormat + "?"),
        path + "b".repeat(64),
        subtitle + "&x=1",
      ]
    ) {
      expect(resolve({ ...session, plan: sidecar, subtitle_url: invalid })).toBeUndefined();
    }
  }
});
