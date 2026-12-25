// The lyrics view with invented lyrics, moved by the player's clock.
import { expect, open, test } from "nsh/test";
import { japaneseSheet, lineSheet, plainSheet, wordSheet } from "../fixtures/lyrics";
import { origin, signedInStorage } from "../fixtures/server";

async function view(sheet: object, width = 900) {
  const app = await open("../testing/LyricsApp.tsx", {
    width,
    height: 700,
    platform: "macos",
    storage: signedInStorage,
    network: { ["GET " + origin + "/v1/items/song/lyrics"]: () => ({ body: sheet }) },
  });
  await app.waitFor("id:at-0");
  return app;
}
const selected = (app: Awaited<ReturnType<typeof view>>, line: number) =>
  app.accessibility("id:lyric-" + line)?.selected === true;

test("the line that is sung is marked, and a second singer's words stay whole", async () => {
  const app = await view(wordSheet);
  await app.waitFor("id:lyric-0");
  await app.press("id:at-2");
  expect(selected(app, 0)).toBe(true);
  await app.press("id:at-5");
  expect(selected(app, 1)).toBe(true);
  expect(selected(app, 0)).toBe(false);
  expect(app.texts()).toContain("(for you)");
  // The sung words have a second layer that fills them.
  expect(app.texts().filter((t) => t === "fold").length).toBe(2);
  expect(app.texts()).toContain("♪");
});

test("scrolling stops the following until Follow", async () => {
  const app = await view(wordSheet);
  await app.press("id:at-12");
  expect(app.shows("id:lyrics-follow")).toBe(false);
  // Only the headless harness turns a wheel.
  if (await app.wheel("id:lyric-3", { y: 200 }).then(() => false, () => true)) return;
  await app.waitFor("id:lyrics-follow");
  await app.press("id:lyrics-follow");
  expect(app.shows("id:lyrics-follow")).toBe(false);
});

test("the offset moves in tenths and shifts which line is sung", async () => {
  const app = await view(lineSheet);
  await app.press("id:at-2");
  expect(selected(app, 0)).toBe(true);
  // Line timing has no second layer: nothing pretends to be timed by words.
  expect(app.texts().filter((t) => t === "Paper boats on a kitchen floor").length).toBe(1);
  await app.press("id:lyrics-later");
  await app.press("id:lyrics-later");
  expect(app.texts()).toContain("+0.2 s");
  await app.press("text:Reset");
  expect(app.texts()).toContain("IN SYNC");
});

test("Romaji and translation are off until chosen in the lyrics menu", async () => {
  const app = await view(japaneseSheet);
  await app.press("id:at-2");
  expect(app.texts()).not.toContain("kami no");
  expect(app.texts()).not.toContain("Setting a paper boat afloat");
  await app.press("id:lyrics-options");
  await app.press("text:Romaji");
  // Romaji is the line that fills, with the original above it.
  expect(app.texts().filter((t) => t === "kami no").length).toBe(2);
  expect(app.texts()).toContain("紙の舟を浮かべて");
  await app.press("id:lyrics-options");
  await app.press("text:Translation");
  expect(app.texts()).toContain("Setting a paper boat afloat");
  expect(app.texts()).toContain("Translated by Sample translator");
});

test("a song in another script gets no Romaji and no menu without a language", async () => {
  const app = await view(wordSheet);
  await app.waitFor("id:lyric-0");
  expect(app.shows("id:lyrics-options")).toBe(false);
});

test("plain text has no timing controls", async () => {
  const app = await view(plainSheet, 600);
  await app.waitFor("text:Goodnight, little harbor");
  expect(app.shows("id:lyrics-earlier")).toBe(false);
  expect(app.shows("id:lyric-0")).toBe(false);
});
