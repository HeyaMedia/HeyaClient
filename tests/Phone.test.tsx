import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { type App, household, openMusic, playAlbum } from "./support/music";
import { videoAnswer } from "./support/video";

// The layout of a phone: the menu from the left, and the player that is pulled up.
const phone = {
  width: 390,
  height: 844,
  platform: "ios",
  safeArea: { top: 47, bottom: 34 },
  reducedMotion: true,
  clock: {},
} as const;
const selected = (app: App, id: string) => !!app.accessibility("id:" + id)?.selected;

test("the menu of a phone leads everywhere, and its button is always there", async () => {
  const app = await openMusic(phone, household());
  expect(app.shows("id:tab-bar")).toBe(false);
  for (const id of ["open-menu", "phone-search"]) {
    const box = app.layout("id:" + id)!;
    expect(box.width >= 44 && box.height >= 44).toBe(true);
  }
  await app.press("id:open-menu");
  await app.waitFor("id:phone-menu");
  // Home offers the pages of Music too.
  for (const id of ["menu-side-Artists", "menu-side-Albums", "menu-side-Stations"]) {
    expect(app.count("id:" + id)).toBe(1);
  }
  for (const place of ["Home", "Movies", "TV", "Music", "Books", "Podcasts", "Radio", "Search"]) {
    expect(app.count("id:menu-" + place)).toBe(1);
  }
  await app.press("id:menu-Music");
  await app.waitUntil(() => !app.shows("id:phone-menu"));
  // Music has no row of pages at the top, for the menu has them.
  expect(app.shows("id:filter-Albums")).toBe(false);
  await app.press("id:open-menu");
  await app.waitFor("id:phone-menu");
  expect(selected(app, "menu-Music")).toBe(true);
  // Escape closes the menu before it goes back.
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:phone-menu"));
  await app.press("id:phone-search");
  expect(selected(app, "phone-search")).toBe(true);
  expect(app.shows("id:open-menu")).toBe(true);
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
  expect(selected(app, "phone-search")).toBe(false);
  await app.press("id:phone-search");
  expect(selected(app, "phone-search")).toBe(true);
});

test("the small player opens the full screen, with the queue as a sheet", async () => {
  const app = await openMusic(phone);
  await playAlbum(app);
  await app.waitFor("id:mini-player");
  expect(app.shows("id:phone-player")).toBe(false);
  // The play bar goes from edge to edge, down to the bottom of the phone.
  const bar = app.layout("id:mini-player")!;
  expect([bar.x, bar.width, Math.round(bar.y + bar.height)]).toEqual([0, 390, 844]);
  await app.press("id:open-now-playing");
  await app.waitFor("id:phone-player");
  for (const id of ["shuffle", "previous-item", "next-item-large", "repeat", "open-lyrics"]) {
    const box = app.layout("id:" + id)!;
    expect(box.width >= 44 && box.height >= 44).toBe(true);
    expect(box.x >= 0 && box.x + box.width <= 390).toBe(true);
  }
  await app.press("id:open-queue");
  await app.waitFor("id:close-queue-dialog");
  await app.waitFor("id:queue-row-0");
  for (const id of ["queue-next-1", "queue-remove-1"]) {
    const button = app.layout("id:" + id)!;
    expect(button.width >= 44 && button.height >= 44).toBe(true);
    expect(button.x + button.width <= phone.width).toBe(true);
  }
  const next = app.accessibility("id:queue-remove-1")?.name;
  expect(!!next).toBe(true);
  await app.press("id:queue-next-1");
  await app.waitUntil(() => app.accessibility("id:queue-remove-0")?.name === next);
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
    artwork: { clearart: "/v1/items/film/clearart" },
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
  await app.waitFor("id:open-menu");
  await app.press("id:open-menu");
  await app.waitFor("id:phone-menu");
  await app.press("id:menu-Movies");
  await app.waitUntil(() => !app.shows("id:phone-menu"));
  await app.waitFor("id:recent-film");
  await app.press("id:recent-film");
  await app.waitFor("id:hero-play");
  expect(app.layout("id:hero-illustration")!.width <= phone.width).toBe(true);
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

test("tablet movie pages leave room for wide artwork and playback in both orientations", async () => {
  const catalog = household();
  const film = catalog.items.find((item) => item.id === "f2")!;
  film.artwork = { banner: "/v1/items/f2/banner" };
  const app = await openMusic(
    { platform: "web", width: 820, height: 1180, reducedMotion: true },
    catalog,
  );
  await app.press("id:tab-Movies");
  await app.waitFor("id:recent-f2");
  await app.press("id:recent-f2");
  await app.waitFor("id:hero-illustration");
  for (const [width, height] of [[820, 1180], [1180, 820]]) {
    await app.setViewport(width, height);
    const art = app.layout("id:hero-illustration")!;
    const play = app.layout("id:hero-play")!;
    expect(art.x >= 0 && art.x + art.width <= width).toBe(true);
    expect(art.y + art.height <= play.y).toBe(true);
    expect(play.y + play.height <= height).toBe(true);
  }
});
