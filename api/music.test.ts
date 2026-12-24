import { expect, test } from "nsh/test";
import { audioContext, audioQuality, ListenedTime } from "./music";

test("the native deck receives the server's album mode and gain", () => {
  const song = { kind: "track", parent_id: "record" };
  expect(audioContext(song, null)).toEqual({
    album: "record",
    albumPlayback: false,
    serverGain: true,
    gainDb: undefined,
  });
  expect(audioContext({ ...song, album_playback: true }, -3)).toEqual({
    album: "record",
    albumPlayback: true,
    serverGain: true,
    gainDb: -3,
  });
});

test("the quality label shows source and delivered formats when they differ", () => {
  const source = {
    codec: "flac",
    sample_rate: 96000,
    bit_depth: 24,
    channels: 2,
    label: "FLAC 24/96",
  };
  const delivered = {
    codec: "aac",
    sample_rate: 48000,
    bit_depth: null,
    channels: 2,
    label: "AAC 256",
  };
  expect(audioQuality({ source, delivered: source, original_audio: true })).toBe("FLAC 24/96");
  expect(audioQuality({ source, delivered, original_audio: false })).toBe("FLAC 24/96 → AAC 256");
});

test("the native clock counts only elapsed audio between consecutive samples on one deck", () => {
  const track = new ListenedTime();
  const preload = new ListenedTime();
  track.sample(11, 1.25);
  track.sample(12.25, 1.25);
  expect(track.ms).toBe(1000);
  track.interrupt(); // Seek
  track.sample(90, 1.25);
  track.sample(91.25, 1.25);
  track.interrupt(); // Pause
  track.sample(91.25, 1);
  track.sample(92.25, 1);
  track.interrupt(); // Stall
  track.sample(92.25, 1);
  expect(track.ms).toBe(3000);
  expect(preload.ms).toBe(0);
  track.sample(170, 1); // A seek that lands late, after an old position
  track.sample(171, 1);
  expect(track.ms).toBe(4000);
});
