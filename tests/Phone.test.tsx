import { expect, test } from "nsh/test";
import { type App, household, openMusic, playAlbum } from "./support/music";

// The layout of a phone: the tabs, the menu from the left, and the player that is pulled up.
const phone = {
  width: 390,
  height: 844,
  platform: "ios",
  safeArea: { top: 47, bottom: 34 },
  reducedMotion: true,
  clock: {},
} as const;
const selected = (app: App, id: string) => !!app.accessibility("id:" + id)?.selected;

test("a phone has five places at the bottom and the rest in the menu", async () => {
  const app = await openMusic(phone, household());
  const bar = app.layout("id:tab-bar")!;
  expect(Math.round(bar.y + bar.height)).toBe(844);
  for (const tab of ["Home", "Movies", "TV", "Music", "Search"]) {
    const box = app.layout("id:tab-" + tab)!;
    expect(box.width >= 44 && box.height >= 44).toBe(true);
    expect(box.y + box.height <= 844 - 34).toBe(true);
  }
  expect(app.shows("id:tab-Books")).toBe(false);
  await app.press("id:open-menu");
  await app.waitFor("id:phone-menu");
  await app.press("id:menu-Books");
  await app.waitUntil(() => !app.shows("id:phone-menu"));
  await app.press("id:tab-Music");
  expect(selected(app, "tab-Music")).toBe(true);
  // Escape closes the menu before it goes back.
  await app.press("id:open-menu");
  await app.waitFor("id:phone-menu");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:phone-menu"));
  expect(selected(app, "tab-Music")).toBe(true);
});

test("the small player opens the full screen, with the queue as a sheet", async () => {
  const app = await openMusic(phone);
  await playAlbum(app);
  await app.waitFor("id:mini-player");
  expect(app.shows("id:phone-player")).toBe(false);
  await app.press("id:open-now-playing");
  await app.waitFor("id:phone-player");
  for (const id of ["shuffle", "previous-item", "next-item-large", "repeat", "open-lyrics"]) {
    const box = app.layout("id:" + id)!;
    expect(box.width >= 44 && box.height >= 44).toBe(true);
    expect(box.x >= 0 && box.x + box.width <= 390).toBe(true);
  }
  await app.press("id:open-queue");
  await app.waitFor("id:close-queue-dialog");
  await app.press("id:close-queue-dialog");
  await app.waitUntil(() => !app.shows("id:close-queue-dialog"));
  await app.press("id:close-now-playing");
  await app.waitUntil(() => !app.shows("id:phone-player"));
  expect(app.shows("id:mini-player")).toBe(true);
});
