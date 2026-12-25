// What changes the sound of music: one set of controls in the player and in Settings.
import { expect, open, test } from "nsh/test";

const lit = (app: Awaited<ReturnType<typeof open>>, id: string) =>
  app.accessibility("id:" + id)?.selected;

test("headphones, equalizer and bass show together and switch one by one", async () => {
  const app = await open("./testing/SoundApp.tsx", { width: 720, height: 860, platform: "macos" });
  await app.waitFor("text:Sample HD 1");
  // The correction shapes the sound by itself, before the equalizer is on.
  expect(app.accessibility("id:sound-compare")?.disabled).toBeFalsy();
  expect(app.shows("Together")).toBe(false);
  await app.press("id:preset-Vocal");
  expect(lit(app, "equalizer-power")).toBe(true);
  expect(app.shows("Together")).toBe(true);
  await app.press("id:headphones-power");
  await app.waitFor("text:Sample HD 1 · Off");
  expect(app.shows("Together")).toBe(false);
  await app.press("id:headphones-remove");
  await app.waitFor("text:Choose your headphones…");
  await app.press("id:bass-Strong");
  expect(lit(app, "bass-Strong")).toBe(true);
  await app.press("id:equalizer-power");
  await app.press("id:bass-Off");
  expect(app.accessibility("id:sound-compare")?.disabled).toBe(true);
  await app.press("id:headphones-choose");
  await app.waitFor("id:autoeq-query");
});

test("the player's pane and Settings change the same sound", async () => {
  const app = await open("./App.tsx", {
    width: 1700,
    height: 890,
    platform: "macos",
    storage: { "heya.mode": "fixtures" },
  });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.press("id:equalizer");
  await app.press("id:bass-Medium");
  await app.press("id:crossfade-6");
  await app.press("id:equalizer");
  await app.press("id:settings");
  await app.press("id:side-Playback");
  expect(lit(app, "settings-bass-Medium")).toBe(true);
  expect(lit(app, "settings-crossfade-6")).toBe(true);
  // Nothing of the pane is cut off in a narrow window, where it is a dialog.
  await app.setViewport(900, 640);
  await app.press("id:more");
  await app.press("id:choice-Equalizer and sound…");
  await app.waitFor("id:close-equalizer");
  expect(lit(app, "bass-Medium")).toBe(true);
});
