import { expect, open, test } from "nsh/test";

type App = Awaited<ReturnType<typeof open>>;
const wide = { width: 1360, height: 890, platform: "macos" as const };
async function settings(app: App, page: string) {
  await app.press("id:settings");
  await app.press("id:side-" + page);
}

test("administration shows without a session and leads to the server settings", async () => {
  const app = await open("./App.tsx", { ...wide, network: {} });
  await settings(app, "Dashboard");
  expect(app.texts()).toContain("Connect to a server");
  await app.press("id:open-server");
  await app.waitFor("id:server-address");
  expect(app.requests()).toEqual([]);
});

test("settings: Home rows hide and move, and settings last across launches", async () => {
  const app = await open("./App.tsx", { ...wide, storage: { "heya.mode": "fixtures" } });
  await settings(app, "Home");
  await app.press("id:home-show-movies");
  await app.press("id:home-up-books");
  await app.press("id:side-Playback");
  await app.press("id:subtitle-size-Large");
  await app.press("id:Loudness normalization");
  await app.press("id:side-Reading");
  await app.press("id:paper-Sepia");
  await app.press("id:reading-larger");
  await app.press("id:tab-Home");
  expect(app.shows("id:movies")).toBe(false);
  const books = app.layout("id:books")!.y;
  const anime = app.layout("id:anime")!.y;
  expect(books).toBeLessThan(anime);
  // Wait for the debounced write of the last change, not the first snapshot.
  await app.waitUntil(() => JSON.parse(app.storage()["heya.settings"] ?? "{}").textSize === 20);
  const saved = JSON.parse(app.storage()["heya.settings"]);
  expect(saved.subtitleSize).toBe("Large");
  expect(saved.normalize).toBe(false);
  expect(saved.paperName).toBe("sepia");
  expect(saved.textSize).toBe(20);
  const again = await open("./App.tsx", { ...wide, storage: { "heya.mode": "fixtures", "heya.settings": app.storage()["heya.settings"] } });
  await again.waitUntil(() => !again.shows("id:movies"));
  await settings(again, "Reading");
  expect(again.texts()).toContain("20 pt");
  expect(again.accessibility("id:paper-Sepia")?.selected).toBe(true);
  expect(again.requests()).toEqual([]);
});

test("settings: the keyboard reference and this device", async () => {
  const app = await open("./App.tsx", wide);
  await settings(app, "Keyboard");
  // Shortcuts show as keycaps; each row names its keys for assistive technology.
  expect(app.accessibility("id:shortcut-Search")?.name).toBe("Search: ⌘ K");
  expect(app.texts()).toContain("⌘");
  expect(app.texts()).toContain("Statistics for nerds");
  await app.press("id:side-This device");
  await app.waitFor("id:reset-settings");
  expect(app.texts()).toContain("No connection");
  await app.press("id:reset-settings");
  await app.press("id:reset-settings-confirm");
  expect(app.shows("id:reset-settings")).toBe(true);
});
