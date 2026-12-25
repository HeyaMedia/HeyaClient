import { expect, open, test } from "nsh/test";
import { choose } from "./testing/menu";

test("an open menu stays open while the facts of the bar arrive anew", async () => {
  const app = await open("./testing/PlayBarApp.tsx", { width: 900, height: 600 });
  await app.press("id:bar-audio");
  await app.waitFor("id:choice-English");
  // The tracks arrive while it is open.
  await app.waitFor("id:choice-Danish");
  await choose(app, "English");
  await app.waitUntil(() => app.accessibility("id:bar-audio")?.name === "Audio: English, FLAC");
});

test("a movie from a list says None for its subtitles only once the server did", async () => {
  const app = await open("./testing/LeanFileApp.tsx", { width: 900, height: 600 });
  await app.waitFor("text:SUBTITLES");
  expect(app.shows("text:None")).toBe(false);
  await app.press("id:arrive");
  await app.waitFor("text:None");
});
