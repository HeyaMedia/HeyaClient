// Moving through the app: sections, Back and Forward, the command palette, narrow windows.
import { expect } from "nsh/test";
import { type App, device } from "../support/progress";
import { seededItem, serverApp, serverTest } from "../support/server";

const slow = { timeout: 15000 };
const wide = { width: 1440, height: 900, platform: "macos", reducedMotion: true } as const;
const selected = (app: App, id: string) => !!app.accessibility("id:" + id)?.selected;
const result = (key: string) => "id:result-" + seededItem(key);

async function go(app: App, ...ids: string[]) {
  for (const id of ids) {
    await app.waitFor("id:" + id, slow);
    await app.press("id:" + id);
  }
}
async function find(app: App, words: string) {
  if (!app.shows("id:query")) await go(app, "search");
  await app.waitFor("id:query", slow);
  await app.clear("id:query");
  await app.type("id:query", words);
}

serverTest(
  "Back and Forward keep the query and its filter, and a new page ends the way forward",
  async () => {
    const app = await serverApp("./App.tsx", wide);
    await app.waitFor("id:tab-Movies", slow);
    await app.keyboard.press("/");
    await find(app, "Breaking");
    await go(app, "filter-series");
    await go(app, "result-" + seededItem("breaking-bad"));
    await app.waitFor("id:season-" + seededItem("breaking-bad-s1"), slow);
    await app.keyboard.press("mod+[");
    await app.waitFor("id:query", slow);
    expect(app.value("id:query")).toBe("Breaking");
    expect(selected(app, "filter-series")).toBe(true);
    await app.keyboard.press("mod+]");
    await go(app, "season-" + seededItem("breaking-bad-s1"));
    await app.waitFor("id:season-play", slow);
    await go(app, "back");
    await app.waitFor("id:season-" + seededItem("breaking-bad-s1"), slow);
    await go(app, "back");
    await app.waitFor("id:query", slow);
    await go(app, "back");
    await app.waitUntil(() => selected(app, "filter-all"), slow);
    expect(app.value("id:query")).toBe("Breaking");
    await go(app, "tab-Books");
    expect(app.enabled("id:forward")).toBe(false);
  },
  60000,
);

serverTest("the top bar marks the open section, and Back returns to the one before", async () => {
  const app = await serverApp("./App.tsx", wide);
  await app.waitFor("id:tab-Home", slow);
  expect(selected(app, "tab-Home")).toBe(true);
  await go(app, "tab-Music", "settings");
  expect(selected(app, "tab-Music")).toBe(false);
  expect(selected(app, "settings")).toBe(true);
  await go(app, "side-Playback");
  expect(selected(app, "settings")).toBe(true);
  await go(app, "profile");
  expect(selected(app, "profile")).toBe(true);
  expect(selected(app, "settings")).toBe(false);
  await go(app, "search");
  expect(selected(app, "search")).toBe(true);
  expect(selected(app, "profile")).toBe(false);
  for (let i = 0; i < 4; i++) await go(app, "back");
  await app.waitUntil(() => selected(app, "tab-Music"), slow);

  // Each area of Settings is a step of its own, once.
  await go(app, "settings", "side-Playback", "side-This device", "side-This device", "back");
  await app.waitUntil(() => selected(app, "side-Playback"), slow);
  await go(app, "back", "back");
  await app.waitUntil(() => selected(app, "tab-Music"), slow);
  await go(app, "forward", "forward", "forward");
  await app.waitUntil(() => selected(app, "side-This device"), slow);
});

serverTest("Back returns to a scrolled page, and Return opens the card again", async () => {
  const app = await serverApp("./App.tsx", { ...wide, height: 700 });
  await go(app, "tab-Movies", "side-Library");
  await app.waitFor("id:results", slow);
  const ids = ["zebra", "hdr-crossing", "twin-reel", "two-voices", "long-haul"].map(result);
  const seen = () =>
    ids.find((id) => {
      const box = app.layout(id);
      return box && !box.clipped && box.y > 120;
    });
  for (let i = 0; i < 12 && (!seen() || !i); i++) {
    await app.scroll("id:results", 400);
    await app.wait(250);
  }
  const tile = seen()!;
  expect(tile).toBeDefined();
  const before = app.layout(tile)!;
  await app.press(tile);
  await app.waitFor("id:add-to-list", slow);
  await go(app, "back");
  await app.waitFor(tile, slow);
  await app.wait(200);
  expect(Math.abs(app.layout(tile)!.y - before.y)).toBeLessThan(10);
  await app.keyboard.press("enter");
  await app.waitFor("id:add-to-list", slow);
}, 60000);

serverTest(
  "the command palette finds settings and titles, acts on the open title, and leads to the search page",
  async () => {
    const app = await serverApp("./App.tsx", wide);
    const film = seededItem("blade-runner");
    await app.waitFor("id:tab-Movies", slow);
    const run = async (words: string, row: string) => {
      await app.keyboard.press("mod+k");
      await app.waitFor("id:command-palette", slow);
      await app.type("label:Search Heya", words);
      await app.waitFor("text:" + row, slow);
      await app.press("text:" + row + " >> nth=0");
      await app.waitFor("id:command-palette", { state: "gone", ...slow });
    };
    await app.keyboard.press("mod+k");
    await app.waitFor("id:command-palette", slow);
    await app.type("label:Search Heya", "Settings Playback");
    await app.keyboard.press("enter");
    await app.waitFor("text:Play the next episode", slow);
    await app.keyboard.press("mod+k");
    await app.waitFor("text:Recent", slow);
    expect(app.texts().indexOf("Recent")).toBeLessThan(app.texts().indexOf("Actions"));
    await app.keyboard.press("escape");
    await app.waitFor("id:command-palette", { state: "gone", ...slow });
    expect(app.shows("text:Play the next episode")).toBe(true);

    await run("loved artists", "Loved artists");
    await app.waitUntil(() => selected(app, "side-Loved artists"), slow);
    await run("crossfade", "Crossfade");
    await app.waitFor("id:settings-crossfade-Seconds", slow);
    await run("blade runner", "Blade Runner");
    await app.waitUntil(
      () => app.accessibility("id:add-to-list")?.name === "Add Blade Runner to a list",
      slow,
    );
    await run("add to my", "Add to My list");
    await app.waitUntil(
      () => app.accessibility("id:add-to-list")?.name === "Blade Runner is in My list",
      slow,
    );
    await run("blade", "Search everything for “blade”");
    await app.waitFor("id:query", slow);
    expect(app.value("id:query")).toBe("blade");
    // What the palette opened stands among the recent finds.
    await app.clear("id:query");
    await app.waitFor("id:recent-" + film, slow);
  },
  60000,
);

serverTest("/ and the find keys take the focus to the search field", async () => {
  const app = await serverApp("./App.tsx", wide);
  await app.waitFor("id:tab-Movies", slow);
  await app.keyboard.press("/");
  await app.waitFor("id:query", slow);
  await app.type("id:query", "e");
  await go(app, "filter-movies");
  await app.waitUntil(() => selected(app, "filter-movies"), slow);
  await app.keyboard.press("/");
  await app.keyboard.press("x");
  await app.waitUntil(() => app.value("id:query") === "ex", slow);
  await go(app, "filter-movies");
  await app.keyboard.press("mod+f");
  await app.keyboard.press("y");
  await app.waitUntil(() => app.value("id:query") === "exy", slow);
});

serverTest("a narrow window with larger text keeps its targets large and inside", async () => {
  await (await device()).watched(seededItem("breaking-bad"), false);
  const app = await serverApp("./App.tsx", {
    width: 400,
    height: 844,
    fontScale: 1.15,
    reducedMotion: true,
  });
  await app.setViewport(400, 844);
  await find(app, "zzzzzz");
  await app.waitFor("text:No results", slow);
  await find(app, "Breaking");
  await app.waitFor(result("breaking-bad"), slow);
  await app.press(result("breaking-bad"));
  await go(app, "season-" + seededItem("breaking-bad-s1"));
  const episode = seededItem("breaking-bad-s1e1");
  await app.waitFor("id:play-" + episode, slow);
  expect(app.texts().filter((text) => text === "Breaking Bad")).toHaveLength(1);
  const play = app.layout("id:play-" + episode)!;
  const more = app.layout("id:episode-more-" + episode)!;
  for (const box of [play, more]) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(more.x + more.width).toBeLessThanOrEqual(401);
  await go(app, "go-to-series");
  await app.waitFor("id:season-" + seededItem("breaking-bad-s1"), slow);
});

serverTest(
  "an episode's menu marks it watched, moves Up next on, and Undo puts it back",
  async () => {
    const phone = await device();
    await phone.watched(seededItem("breaking-bad"), false);
    await phone.progress(seededItem("breaking-bad-s1e1"), 600_000);
    const app = await serverApp("./App.tsx", wide);
    await go(app, "tab-TV", "side-Library", "result-" + seededItem("breaking-bad"));
    await go(app, "season-" + seededItem("breaking-bad-s1"));
    const first = seededItem("breaking-bad-s1e1");
    await app.waitFor("id:up-next-" + first, slow);
    await app.rightClick("id:episode-" + first);
    for (const label of ["Resume", "Play from start", "Open", "Mark as watched"]) {
      expect(app.shows("id:action-" + label)).toBe(true);
    }
    await app.press("id:action-Mark as watched");
    await app.waitFor("id:watched-tick-" + first, slow);
    await app.waitFor("id:up-next-" + first, { state: "gone", ...slow });
    await app.press("label:Undo");
    await app.waitFor("id:watched-tick-" + first, { state: "gone", ...slow });
    await app.waitFor("id:up-next-" + first, slow);
  },
);
