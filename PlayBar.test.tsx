import { expect, test } from "nsh/test";
import { open } from "./fixtures/launch";
import { choose } from "./testing/menu";

test("an episode's bar chooses sound and subtitles for the whole show", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  const name = (id: string) => app.accessibility("id:" + id)?.name;
  await app.press("id:tab-TV");
  await app.press("id:side-Library");
  await app.press("id:result-frieren");
  await app.press("id:episode-frieren-s1-e1");
  await app.waitUntil(() => name("bar-audio") === "Audio: Japanese, FLAC · 2.0");
  await app.press("id:bar-audio");
  await choose(app, "English");
  await app.waitUntil(() => name("bar-audio") === "Audio: English, AC3 · 5.1");
  await app.press("id:bar-subtitles");
  await choose(app, "Off");
  await app.waitUntil(() => name("bar-subtitles") === "Subtitles: Off");
  // Season opens another episode, and the choices stay with the show.
  await app.press("id:bar-episodes");
  await choose(app, "It Didn't Have to Be Magic...");
  await app.waitUntil(() => !!name("bar-episodes")?.includes("Episode 2 of"));
  await app.waitUntil(() => name("bar-audio") === "Audio: English, AC3 · 5.1");
  await app.waitUntil(() => name("bar-subtitles") === "Subtitles: Off");
  await app.press("id:bar-audio");
  await choose(app, "As in Settings");
  await app.waitUntil(() => name("bar-audio") === "Audio: Japanese, FLAC · 2.0");
});

test("a part of a movie's bar without a choice is text", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-blade-runner-2049");
  expect(app.shows("id:bar-subtitles")).toBe(true);
  // Its second sound track is a commentary, which is no language to choose.
  expect(app.shows("id:bar-audio")).toBe(false);
  expect(app.shows("id:video-versions")).toBe(false);
});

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
