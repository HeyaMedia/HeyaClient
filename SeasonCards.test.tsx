// Season cards on a show's page: the buttons over the poster and the menu.
import { expect, open, test } from "nsh/test";

test("a season card plays and marks its season from the poster and the menu", async () => {
  const app = await open("./App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    clock: {},
    storage: { "heya.mode": "fixtures" },
  });
  await app.press("id:tab-TV");
  await app.press("id:side-Library");
  await app.waitFor("id:result-breaking-bad");
  await app.press("id:result-breaking-bad");
  await app.waitFor("id:season-2");
  await app.scroll("id:page", 500);
  await app.hover("id:season-2");
  await app.clock!.runFor(500);
  await app.press("id:season-2-preview-watched");
  expect(app.texts()).toContain("Marked Season 2 as watched");
  expect(app.accessibility("id:season-2-preview-watched")?.name).toBe("Mark as unwatched");

  await app.rightClick("id:season-2");
  for (const label of ["Play", "Play from start", "Open", "Mark as unwatched"]) {
    expect(app.shows("id:action-" + label)).toBe(true);
  }
  // The show's own page has no link to itself.
  expect(app.shows("id:action-Go to series")).toBe(false);
  await app.press("id:action-Mark as unwatched");
  expect(app.texts()).toContain("Marked Season 2 as unwatched");

  await app.hover("id:season-2");
  await app.clock!.runFor(500);
  await app.press("id:season-2-preview-play");
  await app.waitFor("id:close-player");
});
