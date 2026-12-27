// The signal path names every step that changes the sound, and only those.
import { expect, test } from "nsh/test";
import { type SignalInput, signalSteps, signalVerdict } from "../player/signalSteps";

const flac = { codec: "flac", label: "FLAC", bit_depth: 24, sample_rate: 96_000, channels: 2 };
const plain: SignalInput = {
  quality: { source: flac, delivered: flac, original_audio: true },
  engine:
    "FLAC · 24-bit · 96 kHz · Stereo → 96000 Hz · f32 stereo · gain +0.0 dB → Device · 96000 Hz · f32 · 2 ch",
  device: "Studio Display",
  leveling: false,
  tone: { on: false, preset: "Flat" },
  bass: 0,
  rate: 1,
  volume: 1,
};
const text = (steps: ReturnType<typeof signalSteps>, name: string) =>
  steps.find((s) => s.name === name)?.text;

test("an untouched song says so", () => {
  const steps = signalSteps(plain);
  expect(steps.some((s) => s.changes)).toBe(false);
  expect(text(steps, "Output")).toBe("Studio Display · 96 kHz");
  expect(signalVerdict(steps)).toBe("Nothing changes the sound on the way to the system");
  expect(signalVerdict(signalSteps({ ...plain, volume: 0.8 }))).toBe("Only the volume is changed");
});

test("every change along the way is named", () => {
  const steps = signalSteps({
    ...plain,
    quality: {
      source: flac,
      delivered: { codec: "opus", label: "Opus", sample_rate: 48_000, bit_rate: 192_000 },
      original_audio: false,
    },
    engine:
      "Opus · 48 kHz · 6 channels · stereo downmix → resampled to 44100 Hz · f32 stereo · gain -6.2 dB · crossfading → Device · resampled to 96000 Hz · f32 · 2 ch",
    leveling: true,
    gainMode: "album",
    gainSource: "replay_gain",
    peakLimited: true,
    correction: "HD 600",
    tone: { on: true, preset: "Rock" },
    bass: 0.5,
    rate: 1.25,
  });
  expect(steps.filter((s) => s.changes).map((s) => s.name)).toEqual([
    "Server",
    "Channels",
    "Sample rate",
    "Volume leveling",
    "Headphone correction",
    "Equalizer",
    "Bass",
    "Speed",
    "Crossfade",
    "Output",
  ]);
  expect(text(steps, "Server")).toBe("Converts to OPUS · 48 kHz · 192 kbit/s");
  expect(text(steps, "Volume leveling")).toBe(
    "−6.2 dB · for the album · from ReplayGain tags · held back at the peak",
  );
  expect(text(steps, "Output")).toBe("Studio Display · resampled to 96 kHz");
});

test("without the native engine only the server's part is known", () => {
  expect(signalSteps({ ...plain, engine: null }).map((s) => s.name)).toEqual(["File", "Server"]);
});
