// The viewer's lists and the collections in the sidebar of Movies and TV.
import { expect, open, test } from "nsh/test";

test("Movies and TV show every list at once and lead to all lists and collections", async () => {
  const app = await open("./App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    storage: { "heya.mode": "fixtures" },
  });
  await app.press("id:tab-Movies");
  expect(app.shows("id:side-list-saved")).toBe(true);
  await app.press("id:side-all-lists");
  await app.waitFor("id:lists-hint");
  await app.press("id:back");

  await app.press("id:side-new-list");
  await app.type("id:list-name-input", "Friday picks");
  await app.press("id:list-form-save");
  await app.waitFor("id:side-list-list-friday-picks");
  // A list can mix movies and shows, so TV shows it too.
  await app.press("id:tab-TV");
  await app.press("id:side-list-list-friday-picks");
  expect(app.texts()).toContain("Friday picks");
  expect(app.shows("id:all-lists")).toBe(true);
  // The list stays in the section it was opened from, beside the sidebar.
  expect(app.accessibility("id:tab-TV")?.selected).toBe(true);
  expect(app.accessibility("id:side-list-list-friday-picks")?.selected).toBe(true);
  await app.press("id:side-all-lists");
  expect(app.accessibility("id:side-all-lists")?.selected).toBe(true);
  await app.press("id:side-Browse");
  expect(app.accessibility("id:side-Browse")?.selected).toBe(true);

  await app.press("id:tab-Movies");
  await app.press("id:side-Collections");
  expect(app.accessibility("id:side-Collections")?.selected).toBe(true);
});
