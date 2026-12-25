import { expect, test } from "nsh/test";
import { open } from "./fixtures/launch";
import { openArea } from "./testing/settings";
import { choose } from "./testing/menu";

const start = async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-TV");
  await app.press("id:side-Library");
  await app.press("id:result-breaking-bad");
  await app.press("id:season-1");
  await app.waitFor("id:season-play");
  return app;
};

test("a season is chosen beside its name, from the path of an episode and by resting on it", async () => {
  const app = await start();
  await app.press("id:season-list");
  await choose(app, "Season 2");
  await app.waitFor("id:episode-breaking-bad-s2-e1");
  await app.press("id:episode-breaking-bad-s2-e1");
  await app.waitFor("id:hero-play");
  // A plain press opens the season itself.
  await app.press("id:go-to-season");
  await app.waitFor("id:episode-breaking-bad-s2-e1");
  await app.press("id:back");
  await app.waitFor("id:hero-play");
  await app.hover("id:go-to-season");
  await app.waitFor("text:Season 1");
  await app.press("text:Season 1");
  await app.waitFor("id:episode-breaking-bad-s1-e1");
  await app.press("id:go-to-series");
  await app.waitFor("id:season-1");
});

test("the path and the page's actions stay under the top bar after scrolling", async () => {
  const app = await start();
  expect(app.shows("id:bar-go-to-series")).toBe(false);
  await app.scroll("id:page", 700);
  await app.waitFor("id:bar-go-to-series");
  await app.press("id:bar-season-watched");
  await app.waitUntil(() => app.accessibility("id:season-watched")?.selected === true);
  await app.press("id:bar-go-to-tv");
  await app.waitFor("id:tab-TV");
});

test("Settings and lists have a path too, and it leads back", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890 });
  await app.press("id:tab-Movies");
  await app.press("text:My list");
  await app.press("id:go-to-movies");
  await app.waitUntil(() => !app.shows("id:go-to-movies"));

  await app.press("id:settings");
  await openArea(app, "Keyboard");
  // The page that holds this one as a tab stands before it.
  expect(app.accessibility("id:settings-under")?.name).toBe("Go to This device");
  await app.press("id:settings-under");
  await app.waitUntil(() => !app.shows("id:settings-under"));
  await app.scroll("id:page", 600);
  await app.waitFor("id:bar-settings-index");
});
