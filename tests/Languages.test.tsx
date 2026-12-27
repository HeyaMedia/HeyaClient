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
  expect(label("language-audio-a")).toBe("Audio: Japanese");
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
});
