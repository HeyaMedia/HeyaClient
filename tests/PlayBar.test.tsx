import { expect, open, test } from "nsh/test";
import { choose } from "./support/menu";

test("an open menu stays open while the facts of the bar arrive anew", async () => {
  const app = await open("./support/PlayBarApp.tsx", { width: 900, height: 600 });
  await app.press("id:bar-audio");
  await app.waitFor("id:choice-English");
  // The tracks arrive while it is open.
  await app.waitFor("id:choice-Danish");
  await choose(app, "English");
  await app.waitUntil(() => app.accessibility("id:bar-audio")?.name === "Audio: English, FLAC");
});

test("a movie from a list says None for its subtitles only once the server did", async () => {
  const app = await open("./support/LeanFileApp.tsx", { width: 900, height: 600 });
  await app.waitFor("text:SUBTITLES");
  expect(app.shows("text:None")).toBe(false);
  await app.press("id:arrive");
  await app.waitFor("text:None");
});

test("Play stands in the middle of the bar at every width", async () => {
  const app = await open("./support/BarApp.tsx", { width: 1900, height: 260 });
  for (const width of [1900, 1500, 1300, 1000, 800, 700, 620]) {
    await app.setViewport(width, 260);
    const play = app.layout("id:play-pause")!;
    expect(Math.abs(play.x + play.width / 2 - width / 2)).toBeLessThan(1);
    // The words end before the buttons in the middle begin.
    const title = app.layout("id:bar-title")!;
    expect(title.x + title.width).toBeLessThan(play.x);
  }
});

test("an English name follows the title in the bar, and title, artist and album open their pages", async () => {
  const app = await open("./support/BarApp.tsx", { width: 1500, height: 260 });
  await app.waitFor("text:City of Light");
  const at = (id: string) => app.layout("id:" + id)!;
  expect(at("bar-known-as").x).toBeGreaterThan(at("bar-title").x);
  expect(at("bar-known-as").y).toBeLessThan(at("bar-artist").y);
  expect(at("bar-album").y).toBe(at("bar-artist").y);
  for (const [link, page] of [["title", "album"], ["artist", "detail"], ["album", "album"]]) {
    await app.press("id:bar-" + link);
    await app.waitFor("text:Page " + page);
    await app.press("id:back");
    await app.waitFor("text:Page section");
  }
});
