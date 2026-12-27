// Season cards on a show's page: the buttons over the poster and the menu.
import { expect } from "nsh/test";
import { device, eventually, shown } from "../support/progress";
import { seededItem, serverApp, serverTest } from "../support/server";

const slow = { timeout: 15000 };

serverTest("a season card plays and marks its season from the poster and the menu", async () => {
  const show = seededItem("breaking-bad");
  const season = "id:season-" + seededItem("breaking-bad-s1");
  const phone = await device();
  await phone.watched(show, false);
  const watched = async () => (await phone.item(show)).watched_count ?? 0;

  const app = await serverApp("./App.tsx", { height: 1000, platform: "web" });
  await app.waitFor("id:tab-TV", slow);
  await app.press("id:tab-TV");
  await app.waitFor("id:side-Library", slow);
  await app.press("id:side-Library");
  await app.waitFor("id:result-" + show, slow);
  await app.press("id:result-" + show);
  await app.waitFor(season, slow);
  await app.scroll("id:page", 500);
  await app.hover(season);
  await app.waitFor(season + "-preview-watched", slow);
  await app.press(season + "-preview-watched");
  expect(shown(app, "Marked Season 1 as watched")).toBe(true);
  await app.waitUntil(
    () => app.accessibility(season + "-preview-watched")?.name === "Mark as unwatched",
    slow,
  );
  await eventually(async () => await watched() === 7);
  // The answer changes the card and does not build it again under the pointer.
  await app.wait(700);
  expect(app.shows(season + "-preview-watched")).toBe(true);

  await app.rightClick(season);
  for (const label of ["Play", "Play from start", "Open", "Mark as unwatched"]) {
    await app.waitFor("id:action-" + label, slow);
  }
  // The show's own page has no link to itself.
  expect(app.shows("id:action-Go to series")).toBe(false);
  await app.press("id:action-Mark as unwatched");
  expect(shown(app, "Marked Season 1 as unwatched")).toBe(true);
  await eventually(async () => await watched() === 0);

  await app.waitFor("id:action-Open", { state: "gone" });
  await app.hover(season);
  await app.waitFor(season + "-preview-play", slow);
  await app.press(season + "-preview-play");
  await app.waitFor("id:close-player", slow);
}, 60000);
