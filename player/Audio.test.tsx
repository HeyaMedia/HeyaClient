import { expect, open, test } from "../fixtures/launch";
import { albumQueue, albums } from "../library";
import {
  audioRate,
  length,
  native,
  paused,
  playing,
  position,
  rate,
  seek,
  start,
  stop,
  tick,
  togglePause,
} from "../store";

// Headless runs have no audio device: the fixture clock plays music, and
// these check what the native engine's wiring adds around it.

function skipUnsupported(error: unknown, feature: string) {
  if ((error as { code?: string })?.code !== "ERR_NSH_TEST_UNSUPPORTED") throw error;
  console.log("Skipping audio check: " + feature + " requires the headless harness.");
  return undefined;
}

test("without native audio, music keeps the fixture clock", async () => {
  const app = await open("../App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  const available = await app.fake("heya-native/audio", "available")
    .catch((error) => skipUnsupported(error, "app.fake()"));
  if (available === undefined) return;
  expect(available).toBe(false);
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.wait(3000);
  expect(app.texts()).toContain("0:03");
  expect(app.texts()).toContain("3:08");
});

test("while the engine owns the item, it keeps time, seeks and reports the length", () => {
  const { artist, album } = albums[0];
  const items = albumQueue(artist, album);
  start(items, 0, true);
  const seeks: number[] = [];
  native.set({ id: items[0].id, length: 0, seek: (s) => seeks.push(s) });
  // Until the engine reports its file's length, the item's stands.
  expect(length()).toBe(items[0].duration);
  native.set({ ...native()!, length: 400 });
  expect(length()).toBe(400);
  tick();
  tick();
  expect(position()).toBe(0);
  seek(390);
  expect(position()).toBe(390);
  expect(seeks).toEqual([390]);
  // After the end, play starts over from 0.
  position.set(400);
  paused.set(true);
  togglePause();
  expect(position()).toBe(0);
  expect(paused()).toBe(false);
  // Another item is the fixture clock's again.
  start(items, 1, true);
  expect(playing().id).toBe(items[1].id);
  expect(length()).toBe(items[1].duration);
  tick();
  expect(position()).toBe(1);
  native.set(null);
  stop();
});

test("native music sends the music rate when it starts", async () => {
  const rates: number[] = [];
  const app = await open("../App.tsx", {
    width: 1360,
    height: 890,
    platform: "macos",
    modules: {
      "heya-native": {
        "Audio.available": true,
        "Audio.samplePaths": ["sample.wav"],
        "Audio.setRate": (value: number) => {
          rates.push(value);
        },
      },
    },
  }).catch((error) => skipUnsupported(error, "mocking native modules"));
  if (!app) return;
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  expect(rates).toEqual([]);
  await app.press("id:album-play");
  expect(rates).toEqual([1]);
});

test("music and spoken audio have independent rate settings", () => {
  const music = audioRate();
  const spoken = rate();
  try {
    audioRate.set(2);
    rate.set(0.75);
    expect(audioRate()).toBe(2);
    expect(rate()).toBe(0.75);
  } finally {
    audioRate.set(music);
    rate.set(spoken);
  }
});

test("the music bar opens track info and makes the visualizer available at narrow widths", async () => {
  const app = await open("../App.tsx", { width: 1700, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  expect(app.accessibility("id:track-info")?.name).toBe("Track info, FLAC 24/96");
  expect(app.shows("id:waveform-timeline")).toBe(true);
  expect(app.shows("id:playing-source")).toBe(true);
  // Track information pops up over the format chip instead of opening a dialog.
  await app.press("FLAC 24/96");
  expect(app.shows("id:track-info-panel")).toBe(true);
  await app.press("id:track-info-close");
  expect(app.shows("id:track-info-panel")).toBe(false);

  // The visualizer takes the whole window: one set of controls, no app player bar.
  await app.press("id:bar-visualizer");
  expect(app.shows("id:close-visualizer")).toBe(true);
  expect(app.shows("id:track-info")).toBe(false);
  expect(app.shows("id:tab-Music")).toBe(false);
  await app.press("id:close-visualizer");
  expect(app.shows("id:close-now-playing")).toBe(false);

  await app.setViewport(700, 890);
  expect(app.shows("id:bar-visualizer")).toBe(false);
  expect(app.shows("id:track-info")).toBe(true);
  expect(app.shows("id:waveform-timeline")).toBe(true);
  await app.press("id:more");
  await app.chooseMenuItem("Visualizer");
  expect(app.shows("id:close-visualizer")).toBe(true);
  await app.press("id:close-visualizer");
});

test("the visualizer opens from now playing, switches modes and closes", async () => {
  const app = await open("../App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.press("id:open-now-playing");
  await app.press("id:open-visualizer");
  expect(app.shows("id:visualizer")).toBe(true);
  expect(app.shows("id:visualizer-play-pause")).toBe(true);
  expect(app.shows("label:Spectrum visualizer")).toBe(true);
  expect(app.shows("id:waveform-timeline")).toBe(true);
  await app.press("id:visualizer-scope");
  expect(app.shows("label:Oscilloscope visualizer")).toBe(true);
  expect(app.accessibility("id:visualizer-scope")?.selected).toBe(true);
  await app.press("id:visualizer-mirror");
  expect(app.shows("label:Spectrum visualizer")).toBe(true);
  await app.press("id:close-visualizer");
  expect(app.shows("id:close-visualizer")).toBe(false);
  expect(app.texts()).toContain("NOW PLAYING");
  await app.press("id:open-visualizer");
  await app.keyboard.press("escape");
  expect(app.shows("id:close-visualizer")).toBe(false);
  // Escape closes the visualizer, not the now playing view under it.
  expect(app.shows("id:close-now-playing")).toBe(true);
});

test("crossfade is a playback setting", async () => {
  const app = await open("../App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:settings");
  await app.press("id:side-Playback");
  expect(app.texts()).toContain("Crossfade");
  await app.press("id:settings-crossfade-4");
  expect(app.accessibility("id:settings-crossfade-4")?.selected).toBe(true);
});
