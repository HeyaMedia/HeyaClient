import { expect, test } from "nsh/test";
import { household, openAlbum as toAlbum, openMusic, tracks } from "../tests/support/music";

const wide = { file: "../App.tsx", width: 1440, height: 900 };
const first = "id:track-" + tracks[0]!.row;
const third = "id:track-" + tracks[2]!.row;

async function openAlbum() {
  const app = await openMusic(wide);
  await toAlbum(app);
  await app.waitFor(first);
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
  const loved = () =>
    app.requests().filter((r) => r.method === "POST" && r.url.endsWith("/v1/profile/loved/ops"))
      .map((r) => r.body ?? "").join();
  await app.waitUntil(() => [tracks[0]!, tracks[2]!].every((t) => loved().includes(t.id)));
  await app.press("id:selection-add-to-playlist");
  await app.waitFor("id:action-New playlist");
  await app.keyboard.press("escape");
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

test("an artist's menu offers actions for the whole collection", async () => {
  const app = await openMusic(wide);
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Artists");
  await app.press("id:side-Artists");
  await app.waitFor("id:artist-a1");
  await app.rightClick("id:artist-a1");
  await app.waitFor("id:action-Add to playlist");
  expect(app.shows("id:action-Love artist")).toBe(true);
  await app.press("id:action-Love artist");
  await app.waitUntil(() =>
    app.requests().some((r) => r.method !== "GET" && !!r.body?.includes('"a1"'))
  );
});

test("a movie preview reveals actions after hovering without resizing the poster", async () => {
  const app = await openMusic({ ...wide, reducedMotion: true }, household());
  await app.press("id:tab-Movies");
  await app.waitFor("id:side-Library");
  await app.press("id:side-Library");
  const poster = "id:result-f3";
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
