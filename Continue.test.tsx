// Continue on Home with the sample library: movies, episodes, books and
// audiobooks in progress. "Remove from Continue" hides a title and keeps its
// progress; Undo shows it again. A focused card opens its menu from the
// keyboard. Continue.server.test.tsx covers a real server's shelf.
import { expect, open, test } from "./fixtures/launch";

const wide = { width: 1360, height: 890, platform: "macos" } as const;
type App = Awaited<ReturnType<typeof open>>;

async function revealMovieRail(app: App) {
  // AppKit only delivers presses to cards inside the scroll viewport.
  await app.scroll("id:page", 480);
  await app.scroll("id:movies", 10_000);
}

test("Continue lists books and audiobooks beside movies and episodes", async () => {
  const app = await open("./App.tsx", wide);
  expect(app.texts()).toContain("CONTINUE");
  expect(app.texts()).not.toContain("CONTINUE WATCHING");
  for (
    const id of [
      "breaking-bad",
      "inception",
      "book-weather-archive",
      "audiobook-alice-in-wonderland",
    ]
  ) {
    expect(app.shows("id:resume-" + id)).toBe(true);
  }
  expect(app.accessibility("id:resume-book-weather-archive")?.name).toMatch(
    /^The Weather Archive, .+, Page 54 of 272$/,
  );
  expect(app.accessibility("id:resume-audiobook-alice-in-wonderland")?.name).toBe(
    "Alice's Adventures in Wonderland, Lewis Carroll, Chapter 3 of 12",
  );

  // The book's button opens the reader at its place; the card opens the book.
  await app.hover("id:resume-book-weather-archive");
  await app.press("id:resume-play-book-weather-archive");
  expect(app.texts()).toContain("EXCERPT");
  await app.press("id:back");
  await app.press("id:resume-book-weather-archive", { position: { x: 12, y: 12 } });
  expect(app.shows("id:read")).toBe(true);
  await app.press("id:back");

  // The audiobook's button plays on from its chapter; the card opens the audiobook.
  await app.hover("id:resume-audiobook-alice-in-wonderland");
  expect(app.accessibility("id:resume-play-audiobook-alice-in-wonderland")?.name).toBe(
    "Resume Alice's Adventures in Wonderland, chapter 3 at 4:14",
  );
  await app.press("id:resume-play-audiobook-alice-in-wonderland");
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
  await app.press("id:resume-audiobook-alice-in-wonderland", { position: { x: 12, y: 12 } });
  expect(app.shows("id:audiobook-play")).toBe(true);
});

test("Remove from Continue keeps the progress, and Undo shows the title again", async () => {
  const app = await open("./App.tsx", wide);
  const drawn = await app.screenshot().then(() => true, () => false);
  const before = app.accessibility("id:resume-inception")?.name;
  await app.rightClick("id:resume-inception");
  for (const label of ["Mark as watched", "Remove from Continue", "Clear progress"]) {
    expect(app.shows("id:action-" + label)).toBe(true);
  }
  await app.press("id:action-Remove from Continue");
  expect(app.shows("id:resume-inception")).toBe(false);
  expect(app.texts()).toContain("Removed Inception from Continue");
  // The poster keeps its place even while Continue hides it.
  expect(app.accessibility("id:movies-inception")?.name).toMatch(/^Inception, \d+ min left$/);
  async function checkResumeMenu() {
    await app.rightClick("id:movies-inception");
    expect(app.shows("id:action-Resume")).toBe(true);
    await app.keyboard.press("escape");
  }
  if (!drawn) await checkResumeMenu();
  await app.press("label:Undo");
  expect(app.accessibility("id:resume-inception")?.name).toBe(before);
  if (drawn) {
    // Restore the card before AppKit's scroll and menu steps consume the toast's four seconds.
    await revealMovieRail(app);
    await checkResumeMenu();
    await app.scroll("id:page", -480);
  }

  // A book and an audiobook leave and come back the same way.
  for (
    const [id, title] of [
      ["book-weather-archive", "The Weather Archive"],
      ["audiobook-alice-in-wonderland", "Alice's Adventures in Wonderland"],
    ]
  ) {
    await app.rightClick("id:resume-" + id);
    await app.press("id:action-Remove from Continue");
    expect(app.shows("id:resume-" + id)).toBe(false);
    expect(app.texts()).toContain("Removed " + title + " from Continue");
    await app.press("label:Undo");
    expect(app.shows("id:resume-" + id)).toBe(true);
  }
});

test("a movie poster shows how far through the movie the viewer is", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.waitFor("id:result-inception");
  expect(app.accessibility("id:result-inception")?.name).toMatch(/^Inception, \d+ min left$/);
  // A movie not started has no bar.
  expect(app.accessibility("id:result-dune-2")?.name).toBe("Dune: Part Two");
});

for (
  const [platform, keys] of [
    ["macos", ["shift+f10", "ctrl+enter"]],
    ["windows", ["shift+f10"]],
    ["linux", ["shift+f10"]],
  ] as const
) {
  test("on " + platform + ", " + keys.join(" and ") + " open a focused card's menu", async () => {
    const app = await open("./App.tsx", { ...wide, platform });
    const drawn = await app.screenshot().then(() => true, () => false);
    if (drawn && (platform !== "macos" || await app.forward().then(() => true, () => false))) {
      console.log(
        "Skipping " + platform +
          " card shortcuts because the drawn host runs a different desktop platform.",
      );
      return;
    }
    if (drawn) await revealMovieRail(app);
    for (const key of keys) {
      // Focus returns to the card after its page closes.
      await app.press("id:movies-inception");
      await app.press("id:back");
      expect(app.shows("id:action-Open")).toBe(false);
      await app.keyboard.press(key);
      expect(app.shows("id:action-Open")).toBe(true);
      await app.keyboard.press("escape");
      expect(app.shows("id:action-Open")).toBe(false);
      await app.keyboard.press(key);
      expect(app.shows("id:action-Open")).toBe(true);
      await app.keyboard.press("escape");
    }
    // A Continue card's menu opens the same way. Escape gives the focus
    // back to the card, so the key opens the menu again.
    if (drawn) await app.scroll("id:page", -480);
    await app.press("id:resume-breaking-bad");
    await app.press("id:back");
    for (let i = 0; i < 2; i++) {
      await app.keyboard.press("shift+f10");
      expect(app.shows("id:action-Remove from Continue")).toBe(true);
      await app.keyboard.press("escape");
      expect(app.shows("id:action-Remove from Continue")).toBe(false);
    }
  });
}
