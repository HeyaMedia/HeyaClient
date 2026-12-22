import { expect, open, test } from "nsh/test";

const viewport = { width: 1440, height: 900, platform: "macos" as const };

test("Music search keeps its query and offers recent searches and genres", async () => {
  const app = await open("../../App.tsx", viewport);
  await app.press("Use fixtures");
  await app.press("id:tab-Music");
  await app.press("id:side-Search");
  await app.waitFor("id:music-genre-J-Pop");
  await app.type("id:music-query", "Ado");
  await app.waitFor("id:music-top-result");
  expect(app.accessibility("id:music-top-result")?.label).toBe("Open Ado");
  await app.press("id:music-search-more-songs");
  await app.waitFor("id:music-search-list");
  await app.press("All results");
  await app.waitFor("id:music-top-result");
  expect(app.value("id:music-query")).toBe("Ado");
  await app.press("Clear music search");
  await app.press("id:music-recent-Ado");
  await app.waitFor("id:music-top-result");
  await app.press("Clear music search");
  await app.press("id:music-genre-J-Pop");
  await app.waitFor("id:genre-albums");
  expect(app.shows("id:genre-artists")).toBe(true);
}, 60000);

test("Music searches named playlists and keeps album order across navigation", async () => {
  const app = await open("../../App.tsx", viewport);
  await app.press("Use fixtures");
  await app.press("id:tab-Music");
  await app.press("id:side-Search");
  await app.type("id:music-query", "Late drive");
  await app.waitFor("id:music-playlist-result-late-drive");
  await app.press("id:music-search-more-playlists");
  await app.press("id:music-playlist-result-late-drive");
  await app.waitFor("id:playlist-actions");
  await app.press("id:side-Artists");
  await app.waitFor("id:letter-T");
  expect(app.shows("id:letter-Z")).toBe(false);
  await app.press("id:letter-T");
  await app.press("id:side-Albums");
  await app.press("id:sort");
  await app.press("id:sort-artist");
  await app.waitFor("Sort by Artist");
  await app.press("id:side-Artists");
  await app.press("id:side-Albums");
  await app.waitFor("Sort by Artist");
}, 60000);
