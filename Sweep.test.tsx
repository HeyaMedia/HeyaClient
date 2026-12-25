import { expect, open, test } from "./fixtures/launch";
import { open as openRaw } from "nsh/test";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { signedInStorage } from "./fixtures/server";

const wide = { width: 1440, height: 900, platform: "macos" } as const;

test("delayed skeleton appears after 150 ms and is replaced by results", async () => {
  const catalog: Catalog = {
    libraries: [{ id: "movies", name: "Cinema", kind: "movies", roots: 2 }],
    items: [
      { id: "m1", library_id: "movies", kind: "movie", title: "Arrival", year: 2016, children: 0 },
      { id: "m2", library_id: "movies", kind: "movie", title: "Contact", year: 1997, children: 0 },
    ],
  };
  const app = await openRaw("./App.tsx", {
    ...wide,
    clock: {},
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  await app.waitFor("id:movies-m1");
  await app.press("id:tab-Movies");
  catalog.delay = 1500;
  const clock = app.clock!;
  let paused = false;
  try {
    app.workCounts();
    clock.pause();
    paused = true;
  } catch (error) {
    if ((error as { code?: string })?.code !== "ERR_NSH_TEST_UNSUPPORTED") throw error;
  }
  await app.press("id:side-Library");
  if (paused) {
    await clock.runFor(50);
    expect(app.shows("id:skeleton-grid")).toBe(false);
    await clock.runFor(150);
    expect(app.shows("id:skeleton-grid")).toBe(true);
    clock.resume();
  } else {
    await app.waitFor("id:skeleton-grid");
  }
  expect(app.accessibility("id:skeleton-grid")?.busy).toBe(true);
  expect(app.texts()).not.toContain("Loading…");
  await app.waitFor("id:result-m1");
  expect(app.shows("id:skeleton-grid")).toBe(false);
});

test("empty My list shows its next step", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:profile");
  await app.press("id:my-list");
  await app.rightClick("id:result-interstellar");
  await app.press("id:action-Remove from my list");
  await app.rightClick("id:result-frieren");
  await app.press("id:action-Remove from my list");
  expect(app.texts()).toContain("Your list is empty");
  expect(app.shows("text:Browse movies")).toBe(true);
  await app.press("text:Browse movies");
  expect(app.accessibility("id:tab-Movies")?.selected).toBe(true);
});

test("episode row menu marks an episode watched, advances Up next, and supports Undo", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:search");
  await app.type("id:query", "Breaking");
  await app.press("id:result-breaking-bad");
  await app.press("id:season-1");
  await app.waitFor("id:episode-breaking-bad-s1-e2");
  expect(app.shows("id:up-next-breaking-bad-s1-e2")).toBe(true);
  await app.rightClick("id:episode-breaking-bad-s1-e2");
  for (const label of ["Resume", "Play from start", "Open", "Mark as watched"]) {
    expect(app.shows("id:action-" + label)).toBe(true);
  }
  await app.press("id:action-Mark as watched");
  expect(app.shows("id:watched-tick-breaking-bad-s1-e2")).toBe(true);
  expect(app.shows("id:up-next-breaking-bad-s1-e1")).toBe(true);

  await app.press("id:episode-more-breaking-bad-s1-e1");
  await app.press("id:action-Mark as watched");
  expect(app.shows("id:watched-tick-breaking-bad-s1-e1")).toBe(true);
  await app.press("label:Undo");
  expect(app.shows("id:watched-tick-breaking-bad-s1-e1")).toBe(false);
  expect(app.shows("id:up-next-breaking-bad-s1-e1")).toBe(true);

  // Episode page provides a visible, keyboard-reachable link back to its series.
  await app.press("id:episode-breaking-bad-s1-e1");
  await app.waitFor("id:go-to-series");
  await app.press("id:go-to-series");
  await app.waitFor("id:season-1");
  expect(app.texts()).toContain("SEASONS");
});

test("recent searches show, re-run, persist, and clear; results group by type", async () => {
  const app = await open("./App.tsx", wide);
  await app.keyboard.press("/");
  await app.type("id:query", "Dune");
  await app.press("id:result-dune-2");
  await app.press("id:back");
  await app.waitFor("id:query");
  expect(app.value("id:query")).toBe("Dune");
  await app.press("label:Clear search");
  await app.waitFor("id:recent-searches");
  // What a search led to takes the place of its words.
  expect(app.accessibility("id:recent-dune-2")?.name).toBe("Dune: Part Two, Movie");
  expect(app.shows("id:recent-search-0")).toBe(false);
  expect(app.storage()["heya.recentSearches"]).toContain("Dune");
  await app.press("id:recent-dune-2");
  await app.waitFor("id:hero-play");
  await app.press("id:back");
  await app.waitFor("id:recent-searches");
  await app.press("id:clear-recent-searches");
  expect(app.shows("id:recent-searches")).toBe(false);
  expect(app.storage()["heya.recentSearches"]).toBeUndefined();
  await app.type("id:query", "the");
  expect(app.texts()).toContain("MOVIES");
  expect(app.texts()).toContain("MUSIC");
});

test("keyboard search, below-the-fold result, playback, and return keep state and focus", async () => {
  const app = await open("./App.tsx", { ...wide, height: 640, reducedMotion: true });
  await app.keyboard.press("/");
  await app.type("id:query", "e");
  await app.press("id:filter-Movies");
  await app.scroll("id:results", 100);
  const candidates = [
    "result-alien",
    "result-blade-runner-2049",
    "result-inception",
    "result-interstellar",
    "result-the-matrix-revolutions",
  ];
  const picked = candidates.find((id) => {
    const box = app.layout("id:" + id);
    return box && !box.clipped && box.y > 240;
  }) ?? "result-alien";
  const before = app.layout("id:" + picked);
  await app.press("id:" + picked);
  await app.waitFor("id:hero-play");
  await app.press("id:hero-play");
  await app.waitFor("id:close-player");
  await app.hover("id:video-player");
  await app.press("id:close-player");
  await app.waitFor("id:back");
  await app.press("id:back");
  await app.waitFor("id:query");
  expect(app.value("id:query")).toBe("e");
  expect(app.accessibility("id:filter-Movies")?.selected).toBe(true);
  await app.wait(120);
  const after = app.layout("id:" + picked);
  if (before && after) {
    expect(after.clipped).toBe(before.clipped);
    expect(Math.abs(after.y - before.y)).toBeLessThan(10);
  }
  await app.keyboard.press("enter");
  expect(app.shows("id:hero-play")).toBe(true);
  await app.press("id:back");
  await app.waitFor("id:query");
  // Pressing / or Mod+F while Search is already open focuses the query input.
  await app.keyboard.press("/");
  await app.keyboard.press("x");
  expect(app.value("id:query")).toBe("ex");
  await app.press("id:filter-Movies");
  await app.keyboard.press("mod+f");
  await app.keyboard.press("y");
  expect(app.value("id:query")).toBe("exy");
});

test("narrow 400 layout with 115% text, reduced motion, 44px targets, and missing art", async () => {
  const app = await open("./App.tsx", {
    width: 400,
    height: 844,
    fontScale: 1.15,
    reducedMotion: true,
  });
  await app.setViewport(400, 844);
  expect(app.shows("id:hero-info")).toBe(true);
  await app.press("id:search");
  await app.type("id:query", "Breaking");
  await app.press("id:result-breaking-bad");
  await app.press("id:season-1");
  await app.waitFor("id:play-breaking-bad-s1-e1");
  const playBox = app.layout("id:play-breaking-bad-s1-e1");
  const moreBox = app.layout("id:episode-more-breaking-bad-s1-e1");
  expect(playBox && playBox.width >= 44 && playBox.height >= 44).toBe(true);
  expect(moreBox && moreBox.width >= 44 && moreBox.height >= 44).toBe(true);
  expect(moreBox && moreBox.x + moreBox.width <= 401).toBe(true);

  const serverApp = await openRaw("./App.tsx", {
    width: 400,
    height: 844,
    fontScale: 1.15,
    reducedMotion: true,
    storage: signedInStorage,
    network: browseNetwork({
      libraries: [{ id: "movies", name: "Cinema", kind: "movies", roots: 1 }],
      items: [{
        id: "no-art",
        library_id: "movies",
        kind: "movie",
        title: "Untitled Without Art",
        year: 2024,
        children: 0,
      }],
    }),
  });
  await serverApp.waitFor("id:movies-no-art");
  expect(serverApp.texts()).toContain("Untitled Without Art");
});
