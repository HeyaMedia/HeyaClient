import { expect, open, test } from "nsh/test";

test("song lists show the columns that fit the window", async () => {
  const app = await open("../App.tsx", { width: 1440, height: 900, platform: "macos" });
  if (app.shows("Use fixtures")) await app.press("Use fixtures");
  await app.press("id:tab-Music");
  await app.press("id:side-Songs");
  await app.waitFor("DATE ADDED");
  expect(app.texts()).toContain("RATING");
  expect(app.shows("id:columns")).toBe(true);
  await app.setViewport(900, 900);
  expect(app.texts()).toContain("ALBUM");
  expect(app.texts()).not.toContain("RATING");
  await app.setViewport(400, 900);
  expect(app.shows("id:columns")).toBe(false);
});
