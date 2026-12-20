import { expect, open, test } from "./fixtures/launch";

test("marking a title watched clears it from Continue watching", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Movies");
  expect(app.shows("id:resume-inception")).toBe(true);
  await app.press("id:side-Library");
  await app.press("id:result-inception");
  await app.press("id:watched");
  expect(app.accessibility("id:watched")?.selected).toBe(true);
  await app.press("id:back");
  await app.press("id:back");
  expect(app.shows("id:resume-inception")).toBe(false);
});

test("a secondary click on a title card opens its actions", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  // Alien is in the final row of the virtualized, newest-first grid.
  await app.scroll("id:results", 1600);
  await app.waitFor("id:result-alien");
  await app.rightClick("id:result-alien");
  await app.press("Mark as watched");
  await app.press("id:tab-Movies");
  await app.press("id:side-Browse");
  expect(app.shows("id:resume-alien")).toBe(false);
});
