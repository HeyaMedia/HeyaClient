import { expect, open, test } from "./fixtures/launch";

// Jumps in a film larger than 1080p that the computer decodes without hardware.
// scripts/sample-large-video.sh makes the film, with a key frame every 8 seconds:
//   HEYA_NATIVE_VIDEO_TESTS=1 HEYA_SAMPLE_VIDEO=$PWD/fixtures/media/heya-large.mkv \
//     scripts/nsh test LargeVideo.test.tsx --target macos --headless
// Any other run has another film, and the test has nothing to check there.
type App = Awaited<ReturnType<typeof open>>;
const shownTime = (app: App) => {
  const node = app.accessibility("id:timeline");
  return Number(node?.value ?? node?.children[0]?.value ?? NaN);
};
const steady = async (app: App) => {
  const seen: number[] = [];
  for (let i = 0; i < 25; i++) {
    await app.wait(100);
    seen.push(shownTime(app));
  }
  return seen;
};
/** The controls hide during playback, so each look moves the pointer. */
const controls = (app: App) => app.hover("id:video-player");

test("a jump on the timeline of a large film lands on a key frame and stays there", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-blade-runner-2049");
  await app.press("id:hero-play");
  await app.waitFor("id:play-pause", { timeout: 15000 });
  await app.waitUntil(() => shownTime(app) >= 1, { timeout: 15000 });
  await controls(app);
  if (!app.texts().includes("2:00")) {
    console.log("Skipped: HEYA_SAMPLE_VIDEO does not name the large film.");
    return;
  }

  // Paused, so the time stands still where the jump lands.
  await app.press("id:play-pause");
  const bar = app.layout("id:timeline")!;
  // From the middle of the bar to about 92 s, between the key frames at 88 and 96 s.
  await app.drag("id:timeline", { x: Math.floor(bar.width * 0.27) });
  const jump = await steady(app);
  const landed = jump.at(-1)!;
  console.log("timeline", jump.join(" "));
  expect(Math.abs(landed - 88)).toBeLessThan(0.15);
  // The time changes once, from the place that was asked for to the one shown.
  const first = jump.indexOf(landed);
  expect(jump.slice(first).every((t) => t === landed)).toBe(true);
  expect(new Set(jump).size).toBeLessThanOrEqual(2);

  // The 10 second step is exact: its end is between two key frames.
  await app.keyboard.press("left");
  const step = await steady(app);
  console.log("step", step.join(" "));
  expect(Math.abs(step.at(-1)! - (landed - 10))).toBeLessThan(0.15);

  // Resuming starts at the key frame before the place, without a long wait.
  const place = step.at(-1)!;
  await app.keyboard.press("escape");
  await app.press("id:hero-play");
  await app.waitUntil(() => app.shows("id:timeline") && shownTime(app) > 1, { timeout: 15000 });
  const resumed = await steady(app);
  console.log("resumed", resumed.join(" "));
  const key = Math.floor(place / 8) * 8;
  expect(Math.min(...resumed)).toBeGreaterThan(key - 0.2);
  expect(resumed[0]).toBeLessThan(key + 3);
}, 60000);
