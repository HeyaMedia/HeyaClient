import { expect, open, test } from "./fixtures/launch";

// The video and music players on the host that runs them. With
// `--target macos`, HEYA_NATIVE_VIDEO_TESTS=1 plays the fixture film from
// fixtures/media/heya-sample.mkv through libmpv (scripts/sample-video.sh),
// and HEYA_NATIVE_AUDIO_TESTS=1 plays music from the sample recordings
// (scripts/sample-audio.sh). Headless runs use the fixture clock, and the
// same steps hold. tests/native_music.py checks crossfade against a server.
type App = Awaited<ReturnType<typeof open>>;
const wide = { width: 1360, height: 890, platform: "macos" as const };
const seconds = (app: App, id: string) => {
  const node = app.accessibility("id:" + id);
  return Number(node?.value ?? node?.children[0]?.value ?? NaN);
};
const dialogs = (app: App) =>
  (app.accessibility()?.children ?? []).filter((n) => n.role === "dialog").map((n) => n.label);
const subtitleOverlays = (app: App) =>
  (app.accessibility()?.children ?? []).filter((n) =>
    n.role !== "button" && n.label === "Subtitles"
  );
const fullScreen = (app: App) => app.window("main").state()?.mode === "fullScreen";

test("a button's hint shows on hover and stays away from the menu it opened", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-blade-runner-2049");
  await app.press("id:hero-play");
  await app.waitFor("id:play-pause", { timeout: 15000 });
  const named = () => app.texts().filter((line) => line === "Subtitles").length;
  const rest = async () => {
    await app.hover("id:video-player");
    await app.hover("id:captions");
    await app.wait(900);
  };
  await rest();
  expect(named()).toBe(1);
  await app.press("id:captions");
  await app.waitFor("id:subtitle-Off");
  await app.wait(900);
  // Only the title of the menu.
  expect(named()).toBe(1);
  await app.keyboard.press("escape");
  await rest();
  expect(named()).toBe(1);
});

test("video: play, seek, the subtitle menu, Escape order and full screen", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-blade-runner-2049");
  await app.press("id:hero-play");
  await app.waitFor("id:play-pause", { timeout: 15000 });
  await app.waitUntil(() => seconds(app, "timeline") >= 2, { timeout: 15000 });
  const before = seconds(app, "timeline");
  await app.keyboard.press("right");
  await app.waitUntil(() => seconds(app, "timeline") >= before + 9, { timeout: 10000 });

  // The menu is a labeled overlay. Choosing a track closes it and returns the
  // focus to the Subtitles button, so Return opens it again.
  await app.hover("id:video-player");
  await app.press("id:captions");
  await app.waitFor("id:subtitle-Off");
  expect(subtitleOverlays(app).length).toBe(1);
  await app.press("id:subtitle-English");
  expect(subtitleOverlays(app).length).toBe(0);
  expect(app.shows("id:subtitle-Off")).toBe(false);
  await app.waitUntil(() => app.accessibility("id:captions")?.selected === true, { timeout: 5000 });
  await app.keyboard.press("enter");
  expect(app.shows("id:subtitle-Off")).toBe(true);
  // Escape closes the menu before the player, and the focus returns again.
  await app.keyboard.press("escape");
  expect(app.shows("id:subtitle-Off")).toBe(false);
  expect(app.shows("id:close-player")).toBe(true);
  // The button does not announce itself again: its hint would cover the time.
  await app.wait(100);
  expect(app.texts().filter((line) => line === "Subtitles").length).toBe(0);
  await app.keyboard.press("enter");
  expect(app.shows("id:subtitle-Off")).toBe(true);
  await app.press("id:subtitle-Off");
  await app.waitUntil(() => app.accessibility("id:captions")?.selected === false, {
    timeout: 5000,
  });

  // Full screen toggles from its button and from F; Escape leaves it before
  // it closes the player. The controls hide while the window animates on
  // macOS, so the later toggles use the key.
  await app.press("id:fullscreen");
  await app.waitUntil(() => fullScreen(app), { timeout: 5000 });
  expect(app.accessibility("id:fullscreen")?.name).toBe("Exit full screen");
  await app.keyboard.press("f");
  await app.waitUntil(() => !fullScreen(app), { timeout: 5000 });
  await app.keyboard.press("f");
  await app.waitUntil(() => fullScreen(app), { timeout: 5000 });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !fullScreen(app), { timeout: 5000 });
  expect(app.shows("id:close-player")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("id:close-player")).toBe(false);
  expect(app.shows("id:hero-play")).toBe(true);
}, 60000);

test("music: play, now playing, and Escape without navigating", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.waitUntil(() => seconds(app, "waveform-timeline") >= 1, { timeout: 15000 });

  await app.press("id:open-now-playing");
  const heading = app.texts().indexOf("NOW PLAYING");
  expect(app.texts().slice(heading + 1, heading + 4)).toContain("Nukegara");
  expect(dialogs(app)).toEqual([]);
  await app.keyboard.press("escape");
  expect(app.shows("id:close-now-playing")).toBe(false);
  expect(app.shows("id:album-play")).toBe(true);
  expect(app.accessibility("id:tab-Music")?.selected).toBe(true);
  // A second Escape has no overlay left to close and goes back.
  await app.keyboard.press("escape");
  expect(app.shows("id:album-play")).toBe(false);
  await app.waitUntil(() => seconds(app, "waveform-timeline") >= 2, { timeout: 15000 });
}, 60000);
