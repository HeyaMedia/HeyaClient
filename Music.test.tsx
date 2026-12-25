import { expect, test } from "nsh/test";
import { openMusic, playAlbum } from "./testing/music";
import { choose, isOn } from "./testing/menu";

test("queue edits, reactions, and the sleep timer", async () => {
  const app = await openMusic({ clock: {} });
  await playAlbum(app);
  await app.press("id:thumb-up");
  expect(app.accessibility("id:thumb-up")?.selected).toBe(true);
  await app.press("id:thumb-down");
  expect(app.accessibility("id:thumb-up")?.selected).toBe(false);
  expect(app.accessibility("id:thumb-down")?.selected).toBe(true);
  await app.press("id:open-queue");
  expect(app.texts()).toContain("UP NEXT · 15");
  await app.press("id:queue-remove-0");
  await app.waitFor("UP NEXT · 14");
  await app.press("id:queue-next-3");
  await app.press("id:next-item");
  expect(app.texts()).toContain("Slow Tide");
  await app.press("id:close-queue");
  await app.press("id:play-pause");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
});

test("equalizer presets and the now playing view", async () => {
  const app = await openMusic({ width: 1700 });
  await playAlbum(app);
  await app.press("id:equalizer");
  await app.press("id:preset-Bass boost");
  expect(app.accessibility("id:equalizer-power")?.selected).toBe(true);
  expect(app.texts()).toContain("+6 dB");
  await app.press("id:equalizer");
  await app.press("id:open-now-playing");
  expect(app.texts()).toContain("NOW PLAYING");
  await app.keyboard.press("escape");
  expect(app.shows("id:close-now-playing")).toBe(false);
});

test("narrower windows fold the bar's extras into the More menu", async () => {
  const app = await openMusic();
  await app.setViewport(1180, 800);
  await playAlbum(app);
  expect(app.shows("id:thumb-up")).toBe(false);
  await app.press("id:more");
  await app.press("id:choice-Sleep timer");
  await app.waitFor("id:choice-End of song");
  await choose(app, "More like this");
  await app.press("id:more");
  await app.waitFor("id:choice-More like this");
  expect(isOn(app, "More like this")).toBe(true);
  await choose(app, "Equalizer and sound…");
  await app.waitFor("id:close-equalizer");
});
