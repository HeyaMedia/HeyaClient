// The path over a page: it leads up, and chooses a season beside its name.
import { expect } from "nsh/test";
import { choose } from "../support/menu";
import { device } from "../support/progress";
import { seededItem, serverApp, serverTest } from "../support/server";
import { openArea } from "../support/settings";

const slow = { timeout: 15000 };
const first = () => "id:episode-" + seededItem("breaking-bad-s1e1");

async function season() {
  await (await device()).watched(seededItem("breaking-bad"), false);
  const app = await serverApp("./App.tsx", { width: 1360, height: 890 });
  await app.waitFor("id:tab-TV", slow);
  await app.press("id:tab-TV");
  await app.waitFor("id:side-Library", slow);
  await app.press("id:side-Library");
  await app.waitFor("id:result-" + seededItem("breaking-bad"), slow);
  await app.press("id:result-" + seededItem("breaking-bad"));
  await app.waitFor("id:season-" + seededItem("breaking-bad-s1"), slow);
  await app.press("id:season-" + seededItem("breaking-bad-s1"));
  await app.waitFor(first(), slow);
  return app;
}

serverTest(
  "a season is chosen beside its name, from the path of an episode and by resting on it",
  async () => {
    const app = await season();
    // The page names its show once, in the path.
    expect(app.texts().filter((text) => text === "Breaking Bad")).toHaveLength(1);
    await app.waitFor("id:season-list", slow);
    await app.press("id:season-list");
    await choose(app, "Season 2");
    await app.waitFor(first(), { state: "gone", ...slow });
    await app.waitFor("id:season-list", slow);
    await app.press("id:season-list");
    await choose(app, "Season 1");
    await app.waitFor(first(), slow);
    await app.press(first());
    await app.waitFor("id:hero-play", slow);
    // A plain press opens the season itself.
    await app.press("id:go-to-season");
    await app.waitFor(first(), slow);
    await app.press("id:back");
    await app.waitFor("id:hero-play", slow);
    await app.hover("id:go-to-season");
    await app.waitFor("text:Season 2", slow);
    await app.press("text:Season 2");
    await app.waitFor("id:season-play", slow);
    expect(app.shows(first())).toBe(false);
    await app.press("id:go-to-series");
    await app.waitFor("id:season-" + seededItem("breaking-bad-s1"), slow);
  },
  60000,
);

serverTest("the path and the page's actions stay under the top bar after scrolling", async () => {
  const app = await season();
  expect(app.shows("id:bar-go-to-series")).toBe(false);
  await app.scroll("id:page", 700);
  await app.waitFor("id:bar-go-to-series", slow);
  await app.press("id:bar-season-watched");
  await app.waitUntil(() => app.accessibility("id:season-watched")?.selected === true, slow);
  await app.press("id:bar-go-to-tv");
  await app.waitFor("id:bar-go-to-series", { state: "gone", ...slow });
  expect(app.accessibility("id:tab-TV")?.selected).toBe(true);
}, 60000);

serverTest("Settings and lists have a path too, and it leads back", async () => {
  const app = await serverApp("./App.tsx", { width: 1360, height: 890 });
  await app.waitFor("id:tab-Movies", slow);
  await app.press("id:tab-Movies");
  await app.waitFor("id:side-list-saved", slow);
  await app.press("id:side-list-saved");
  await app.waitFor("id:go-to-movies", slow);
  await app.press("id:go-to-movies");
  await app.waitUntil(() => !app.shows("id:go-to-movies"), slow);

  await app.press("id:settings");
  await openArea(app, "Keyboard");
  // The page that holds this one as a tab stands before it.
  expect(app.accessibility("id:settings-under")?.name).toBe("Go to This device");
  await app.press("id:settings-under");
  await app.waitUntil(() => !app.shows("id:settings-under"), slow);
  await app.scroll("id:page", 600);
  await app.waitFor("id:bar-settings-index", slow);
}, 60000);
