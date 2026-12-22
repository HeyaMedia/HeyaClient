import { expect, open, test } from "./fixtures/launch";

test("queue edits, reactions, and the sleep timer", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.press("id:thumb-up");
  expect(app.accessibility("id:thumb-up")?.selected).toBe(true);
  await app.press("id:thumb-down");
  expect(app.accessibility("id:thumb-up")?.selected).toBe(false);
  expect(app.accessibility("id:thumb-down")?.selected).toBe(true);
  await app.press("id:open-queue");
  expect(app.texts()).toContain("UP NEXT · 15");
  await app.press("id:queue-remove-0");
  await app.waitFor("UP NEXT · 14");
  await app.press("id:queue-next-3");
  await app.press("id:next-item");
  expect(app.texts()).toContain("Kura Kura");
  await app.press("id:close-queue");
  await app.press("id:play-pause");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
});

test("loving a song adds it to Loved songs", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:love-ado/ado-zanmu/ado-zanmu-03");
  await app.press("id:side-Loved songs");
  expect(app.texts()).toContain("DIGNITY");
  expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe("3");
});

test("song headers reverse order and remember each list's sort", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Music");
  await app.press("id:side-Songs");
  await app.waitUntil(() => app.accessibility("id:track-sort-title")?.selected === true);

  const album = "id:track-sort-album";
  expect(app.accessibility(album)?.label).toBe("Sort by album");
  await app.press(album);
  await app.waitFor("id:track-the-beatles/the-beatles-abbey-road/the-beatles-abbey-road-01");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.storage()["heya.music.songSort.all"] === "album:desc");
  await app.waitFor("id:track-ado/ado-zanmu/ado-zanmu-16");
  expect(app.accessibility(album)?.selected).toBe(true);

  await app.press("id:side-Loved songs");
  await app.waitUntil(() => app.accessibility("id:track-sort-title")?.selected === true);
  await app.press("id:track-sort-duration");
  await app.waitUntil(() => app.storage()["heya.music.songSort.loved"] === "duration:asc");
  await app.press("id:side-Songs");
  await app.waitUntil(() => app.accessibility(album)?.selected === true);
  await app.waitFor("id:track-ado/ado-zanmu/ado-zanmu-16");

  await app.press("id:side-Genres");
  await app.waitFor("id:music-genre-J-Pop");
  await app.press("id:music-genre-J-Pop");
  await app.press("Browse songs");
  await app.waitFor("J-Pop songs");
  await app.waitUntil(() => app.accessibility("id:track-sort-title")?.selected === true);
  await app.press("id:track-sort-artist");
  await app.waitUntil(() => app.storage()["heya.music.songSort.genre"] === "artist:asc");
  expect(app.shows("id:track-the-beatles/the-beatles-abbey-road/the-beatles-abbey-road-01")).toBe(
    false,
  );
}, 60000);

test("equalizer presets and the now playing view", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.press("id:equalizer");
  await app.press("id:preset-Bass boost");
  expect(app.accessibility("id:equalizer-power")?.selected).toBe(true);
  expect(app.texts()).toContain("+6 dB");
  await app.press("id:equalizer");
  await app.press("id:open-now-playing");
  expect(app.texts()).toContain("NOW PLAYING");
  await app.keyboard.press("escape");
  expect(app.shows("id:close-now-playing")).toBe(false);
});

test("narrower windows fold the bar's extras into the More menu", async () => {
  const app = await open("./App.tsx", { platform: "macos" });
  await app.setViewport(1180, 800);
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  expect(app.shows("id:thumb-up")).toBe(false);
  await app.press("id:more");
  await app.waitUntil(() => app.menu() != null);
  expect(app.menu()?.map((e) => e.label)).toContain("Sleep timer > End of track");
  await app.chooseMenuItem("More like this");
  // AppKit can dismiss the menu before it delivers the selection.
  await app.wait(1000);
  await app.press("id:more");
  expect(app.menu()?.find((e) => e.label === "More like this")?.checked).toBe(true);
  await app.chooseMenuItem("Equalizer…");
  await app.waitFor("id:close-equalizer");
});
