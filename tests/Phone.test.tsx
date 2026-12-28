import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { type App, household, openMusic, playAlbum } from "./support/music";
import { videoAnswer } from "./support/video";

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

test("the menu lets touches through as soon as it is on its way out", async () => {
  const app = await openMusic({ ...phone, reducedMotion: false }, household());
  await app.press("id:open-menu");
  await app.waitFor("id:phone-menu");
  await app.clock!.runFor(2000);
  await app.clock!.pause();
  await app.drag("id:phone-menu", { x: -200 });
  // The clock stands still, so the menu has not reached the end of its way yet.
  expect(app.shows("id:phone-menu")).toBe(true);
  expect(selected(app, "tab-Movies")).toBe(false);
  await app.press("id:tab-Movies");
  expect(selected(app, "tab-Movies")).toBe(true);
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

test("the video player has big buttons, and its menus are sheets", async () => {
  const movie: ServerItem = {
    id: "film",
    kind: "movie",
    title: "Short film",
    library_id: "movies",
    children: 0,
    duration_ms: 120_000,
    runtime_minutes: 2,
    playable: true,
    resume_position: 0,
  };
  const app = await open("../App.tsx", {
    ...phone,
    platform: "web",
    storage: signedInStorage,
    network: browseNetwork({
      libraries: [{ id: "movies", name: "Cinema", kind: "movies", roots: 1 }],
      items: [movie],
    }, (r) => {
      const { pathname } = new URL(r.url);
      if (pathname === "/v1/play") return { status: 201, body: videoAnswer(movie, 120_000) };
      if (pathname.startsWith("/v1/playback/")) return { status: 204 };
    }),
  });
  await app.waitFor("id:tab-Movies");
  await app.press("id:tab-Movies");
  await app.waitFor("id:recent-film");
  await app.press("id:recent-film");
  await app.waitFor("id:hero-play");
  // The main button takes the whole row.
  expect(app.layout("id:hero-play")!.width).toBeGreaterThan(330);
  await app.press("id:hero-play");
  await app.waitFor("id:video-player");
  for (const id of ["video-back", "play-pause", "video-forward"]) {
    const box = app.layout("id:" + id)!;
    expect(box.width >= 56 && box.height >= 56).toBe(true);
  }
  expect(app.count("id:play-pause")).toBe(1);
  // A menu is a sheet at the bottom of the window.
  await app.press("id:video-speed");
  await app.press("id:choice-1.5×");
  await app.waitUntil(() => app.shows("text:1.5×"));
  // Two taps at the right side jump, and a third goes on from there.
  for (let i = 0; i < 2; i++) {
    await app.press("id:video-player", { position: { x: 360, y: 200 } });
  }
  await app.waitFor("text:+10 s");
  await app.press("id:video-player", { position: { x: 360, y: 200 } });
  await app.waitFor("text:+20 s");
  await app.press("id:close-player");
  await app.waitUntil(() => !app.shows("id:video-player"));
});
