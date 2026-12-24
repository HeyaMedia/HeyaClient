import { expect, test } from "nsh/test";
import { open } from "./fixtures/launch";

test("an episode's bar chooses sound and subtitles for the whole show", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  const name = (id: string) => app.accessibility("id:" + id)?.name;
  await app.press("id:tab-TV");
  await app.press("id:side-Library");
  await app.press("id:result-frieren");
  await app.press("id:episode-frieren-s1-e1");
  await app.waitUntil(() => name("bar-audio") === "Audio: Japanese, FLAC · 2.0");
  await app.press("id:bar-audio");
  await app.chooseMenuItem("English");
  await app.waitUntil(() => name("bar-audio") === "Audio: English, AC3 · 5.1");
  await app.press("id:bar-subtitles");
  await app.chooseMenuItem("Off");
  await app.waitUntil(() => name("bar-subtitles") === "Subtitles: Off");
  // Season opens another episode, and the choices stay with the show.
  await app.press("id:bar-episodes");
  const second = app.menu()!.find((i) => i.label.startsWith("E02"))!.label;
  await app.chooseMenuItem(second);
  await app.waitUntil(() => !!name("bar-episodes")?.includes("Episode 2 of"));
  await app.waitUntil(() => name("bar-audio") === "Audio: English, AC3 · 5.1");
  await app.waitUntil(() => name("bar-subtitles") === "Subtitles: Off");
  await app.press("id:bar-audio");
  await app.chooseMenuItem("As in Settings");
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
