import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { household, openMusic } from "./support/music";

const wide = { width: 1440, height: 900, platform: "macos" } as const;

test("delayed skeleton appears after 150 ms and is replaced by results", async () => {
  const catalog: Catalog = {
    libraries: [{ id: "movies", name: "Cinema", kind: "movies", roots: 2 }],
    items: [
      { id: "m1", library_id: "movies", kind: "movie", title: "Arrival", year: 2016, children: 0 },
      { id: "m2", library_id: "movies", kind: "movie", title: "Contact", year: 1997, children: 0 },
    ],
  };
  const app = await open("../App.tsx", {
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

test("a title without a picture shows its name in a narrow window with larger text", async () => {
  const app = await open("../App.tsx", {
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
  await app.waitFor("id:movies-no-art");
  expect(app.texts()).toContain("Untitled Without Art");
});

test("the side buttons of a mouse go back and forward", async () => {
  const app = await openMusic(wide, household());
  const selected = (id: string) => !!app.accessibility("id:" + id)?.selected;
  const step = async (button: "back" | "forward") => {
    try {
      await app.press("id:tab-Home", { button });
    } catch (error) {
      // NSH only synthesizes side buttons headless and on Windows.
      if (!String(error).includes("press with a `button` is unsupported")) throw error;
      await app.press("id:" + button);
    }
  };
  await app.press("id:tab-Movies");
  await app.waitFor("id:side-Library");
  await app.press("id:side-Library");
  await app.waitFor("id:result-f1");
  await step("back");
  expect(app.shows("id:result-f1")).toBe(false);
  await step("forward");
  await app.waitFor("id:result-f1");

  await app.press("id:settings");
  await app.press("id:side-Playback");
  await app.press("id:side-This device");
  // Pressing the open page again adds no step.
  await app.press("id:side-This device");
  await step("back");
  expect(selected("side-Playback")).toBe(true);
  await step("back");
  expect(selected("side-Appearance")).toBe(true);
  await step("back");
  await app.waitFor("id:result-f1");
  for (let i = 0; i < 3; i++) await step("forward");
  expect(selected("side-This device")).toBe(true);
});
