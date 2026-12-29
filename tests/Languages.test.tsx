// The languages of a library or a series, in Settings and on the series page.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";
import { choose } from "./support/menu";

test("a library and a series keep their own languages", async () => {
  const catalog: Catalog = {
    libraries: [{ id: "tv", name: "Series", kind: "tv", roots: 1 }, {
      id: "songs",
      name: "Songs",
      kind: "music",
      roots: 1,
    }],
    items: [{
      id: "a",
      title: "Harbour Lights",
      kind: "tv",
      library_id: "tv",
      children: 1,
      playable: true,
    }],
    languageRules: [{
      id: "a",
      kind: "series",
      title: "Harbour Lights",
      audio: "jpn",
      subtitles: null,
    }, {
      id: "b",
      kind: "movie",
      title: "The Boat",
      audio: null,
      subtitles: "eng",
    }],
  };
  const app = await open("../App.tsx", {
    width: 1360,
    height: 2200,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  await app.press("id:settings");
  await app.press("id:side-Playback");
  await app.waitFor("id:language-audio-tv");
  expect(app.shows("id:language-audio-songs")).toBe(false);
  const label = (id: string) => app.accessibility("id:" + id)?.name;
  expect(app.shows("id:language-audio-a")).toBe(false);
  expect(label("title-languages")).toBe("2 titles");
  await app.press("id:language-subtitles-tv");
  await choose(app, "English");
  await app.waitUntil(() => label("language-subtitles-tv") === "Subtitles: English");
  const sent = app.requests().find((r) => r.method === "PUT");
  expect(sent?.url).toBe(origin + "/v1/languages/rules/tv");
  // The server replaces the whole rule, so the parts that stay are sent as well.
  expect(JSON.parse(sent?.body ?? "{}")).toEqual({
    audio: null,
    subtitles: "eng",
    subtitles_foreign_only: null,
    commentary: null,
  });
  await app.press("id:title-languages");
  await app.waitFor("id:language-audio-a");
  expect(label("language-audio-a")).toBe("Audio: Japanese");
  expect(label("language-subtitles-b")).toBe("Subtitles: English");
  await app.press("id:title-reset-a");
  await app.waitUntil(() => !app.shows("id:language-audio-a"));
  expect(app.shows("id:language-subtitles-b")).toBe(true);
  await app.press("id:title-reset-all");
  await app.press("id:confirm-action");
  await app.waitUntil(() => !app.shows("id:title-reset-all"));
  await app.press("id:title-languages-close");
  expect(label("title-languages")).toBe("0 titles");
  expect(label("language-subtitles-tv")).toBe("Subtitles: English");
  for (const id of ["a", "b"]) {
    const reset = app.requests().find((r) =>
      r.method === "PUT" && r.url === origin + "/v1/languages/rules/" + id
    );
    expect(JSON.parse(reset?.body ?? "{}")).toEqual({
      audio: null,
      subtitles: null,
      subtitles_foreign_only: null,
      commentary: null,
    });
  }
});
