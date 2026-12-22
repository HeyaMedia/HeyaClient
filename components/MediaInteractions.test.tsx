import { expect, open, test } from "../fixtures/launch";

const wide = { width: 1440, height: 900, platform: "macos" } as const;
const first = "id:track-ado/ado-zanmu/ado-zanmu-01";
const third = "id:track-ado/ado-zanmu/ado-zanmu-03";

async function openAlbum() {
  const app = await open("../App.tsx", wide);
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado >> nth=0");
  await app.press("id:album-ado-zanmu >> nth=0");
  return app;
}

test("track selection can love a group without playing it", async () => {
  const app = await openAlbum();
  await app.press("id:select-tracks");
  await app.press(first);
  await app.press(third);
  await app.waitFor("text:2 selected");
  expect(app.accessibility(first)?.selected).toBe(true);
  expect(app.accessibility(third)?.selected).toBe(true);
  expect(app.texts()).toContain("Nothing playing");
  await app.press("id:selection-love");
  await app.waitUntil(() =>
    app.accessibility("id:love-ado/ado-zanmu/ado-zanmu-01")?.selected === true &&
    app.accessibility("id:love-ado/ado-zanmu/ado-zanmu-03")?.selected === true
  );
  await app.press("id:selection-add-to-playlist");
  await app.waitFor("id:action-New playlist");
  await app.press("id:action-New playlist");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("Added to New playlist")));
  await app.press("id:selection-clear");
  expect(app.shows("id:track-selection")).toBe(false);
});

test("select all and Escape stay in the focused album list", async () => {
  const app = await openAlbum();
  await app.press("id:select-tracks");
  await app.press(first);
  await app.keyboard.press("mod+a");
  await app.waitFor("text:16 selected");
  await app.keyboard.press("escape");
  await app.waitFor("id:select-tracks");
  expect(app.shows("id:album-play")).toBe(true);
  expect(app.accessibility(first)?.selected).toBe(false);
});

test("artist and playlist menus expose collection actions", async () => {
  const app = await open("../App.tsx", wide);
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.rightClick("id:artist-ado >> nth=0");
  await app.waitFor("id:action-Add to playlist");
  expect(app.shows("id:action-Love artist")).toBe(true);
  expect(app.shows("id:action-Go to album")).toBe(true);
  await app.press("id:action-Love artist");
  await app.press("id:side-Playlists");
  await app.rightClick("id:playlist-Loved songs");
  await app.waitFor("id:action-Add to playlist");
  for (const action of ["Play", "Play next", "Add to queue", "Go to album", "Go to artist"]) {
    expect(app.shows("id:action-" + action)).toBe(true);
  }
});

test("a movie preview reveals actions after hovering without resizing the poster", async () => {
  const app = await open("../App.tsx", { ...wide, reducedMotion: true });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  const poster = "id:result-inception";
  await app.waitFor(poster);
  const width = app.layout(poster)?.width;
  const height = app.layout(poster)?.height;
  await app.hover(poster);
  expect(app.shows(poster + "-preview")).toBe(false);
  await app.waitFor(poster + "-preview");
  expect(app.layout(poster)?.width).toBe(width);
  expect(app.layout(poster)?.height).toBe(height);
  await app.press(poster + "-preview-list");
  await app.waitFor("id:action-Add to my list");
  await app.press("id:action-Add to my list");
  await app.hover("id:tab-Movies");
  await app.waitUntil(() => !app.shows(poster + "-preview"));
});
