import { expect, open, test } from "./fixtures/launch";
import { choose } from "./testing/menu";

type App = Awaited<ReturnType<typeof open>>;

function timelineSeconds(app: App, id: string) {
  const timeline = app.accessibility("id:" + id);
  return Number(timeline?.value ?? timeline?.children[0]?.value ?? NaN);
}

async function playsSampleVideo(app: App) {
  return app.texts().includes("SAMPLE VIDEO") &&
    await app.screenshot().then(() => true, () => false);
}

test("search, open, back and forward keep the query and branch correctly", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  // Only the web driver has a browser Forward command. At launch it
  // cannot move yet, so it is safe to detect the host here.
  const browser = await app.forward().then(
    () => true,
    () => false,
  );
  await app.keyboard.press("/");
  await app.type("id:query", "Breaking");
  await app.press("id:filter-TV");
  await app.press("id:result-breaking-bad");
  expect(app.texts()).toContain("SEASONS");
  if (browser) await app.back();
  else await app.keyboard.press("mod+[");
  await app.waitFor("id:query");
  expect(app.value("id:query")).toBe("Breaking");
  expect(app.accessibility("id:filter-TV")?.selected).toBe(true);
  if (browser) await app.forward();
  else await app.keyboard.press("mod+]");
  await app.press("id:season-2");
  expect(app.texts()).toContain("Seven Thirty-Seven");
  await app.press("id:back");
  await app.waitFor("id:season-2");
  await app.press("id:back");
  await app.waitFor("id:query");
  if (browser) {
    await app.forward();
    await app.waitFor("id:season-2");
    await app.back();
    await app.waitFor("id:query");
  }
  await app.press("id:back");
  expect(app.accessibility("id:filter-All")?.selected).toBe(true);
  expect(app.value("id:query")).toBe("Breaking");
  await app.press("id:tab-Books");
  expect(app.enabled("id:forward")).toBe(false);
  expect(app.requests()).toEqual([]);
});

test("the navigation highlights the open section and restores the previous tab on back", async () => {
  const app = await open("./App.tsx", { width: 1320, height: 880, platform: "macos" });
  const selected = (id: string) => !!app.accessibility("id:" + id)?.selected;
  expect(selected("tab-Home")).toBe(true);
  await app.press("id:tab-Music");
  await app.press("id:settings");
  expect(selected("tab-Music")).toBe(false);
  expect(selected("settings")).toBe(true);
  await app.press("id:side-Server");
  expect(selected("settings")).toBe(true);
  await app.press("id:profile");
  expect(selected("profile")).toBe(true);
  expect(selected("settings")).toBe(false);
  await app.press("id:search");
  expect(selected("search")).toBe(true);
  expect(selected("profile")).toBe(false);
  for (let i = 0; i < 4; i++) await app.press("id:back");
  expect(selected("tab-Music")).toBe(true);
});

test("featured actions, saved list, captions, resume and restart", async () => {
  const app = await open("./App.tsx", { width: 1320, height: 880, platform: "macos", clock: {} });
  await app.press("id:next-feature");
  await app.press("id:previous-feature");
  await app.press("id:hero-info");
  expect(app.texts()).toContain("Denis Villeneuve");
  await app.press("id:add-to-list");
  await choose(app, "My list");
  await app.press("id:hero-play");
  const sample = await playsSampleVideo(app);
  if (sample) expect(app.texts()).toContain("1080P HEVC MAIN 10  ·  AAC STEREO");
  else expect(app.texts()).toContain("PREVIEW");
  await app.press("id:play-pause");
  if (sample) await app.waitUntil(() => app.accessibility("id:play-pause")?.name === "Play");
  await app.press("+10 s");
  await app.press("id:captions");
  await app.press("id:subtitle-Danish");
  if (sample) {
    // The sample's captions are drawn by libmpv, outside the test text tree.
    await app.waitUntil(() => app.accessibility("id:captions")?.selected === true);
  } else {
    expect(app.texts()).toContain("Eksempel på undertekster");
  }
  await app.keyboard.press("enter");
  await app.waitFor("id:subtitle-Off");
  await app.press("id:subtitle-Off");
  await app.press("id:close-player");
  expect(app.texts().some((t) => t.startsWith("Resume at"))).toBe(true);
  await app.press("Play from start");
  if (sample) {
    // The sample can already be playing by the time AppKit returns the next snapshot.
    await app.waitUntil(() => timelineSeconds(app, "timeline") < 3);
  } else {
    expect(app.texts()).toContain("0:00");
  }
  await app.keyboard.press("escape");
  await app.press("id:profile");
  await app.press("id:my-list");
  expect(app.texts()).toContain("Dune: Part Two");
});

test("end of a short preview queue, restart and close", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-show");
  await app.press("id:album-play");
  const drawn = await app.screenshot().then(() => true, () => false);
  if (drawn) {
    // Drag close to the end because the native engine runs on its own clock.
    const timeline = app.layout("id:waveform-timeline")!;
    expect(timeline).not.toBeNull();
    await app.drag("id:waveform-timeline", { x: Math.floor(timeline.width / 2) - 4 });
    await app.waitUntil(() => app.accessibility("id:play-pause")?.name === "Play", {
      timeout: 10000,
    });
  } else {
    await app.clock!.runFor(191000);
  }
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  await app.press("id:play-pause");
  if (drawn) {
    await app.waitUntil(() =>
      timelineSeconds(app, "waveform-timeline") < 3 &&
      app.accessibility("id:play-pause")?.name === "Pause"
    );
  } else {
    expect(app.texts()).toContain("0:00");
  }
  await app.press("id:stop");
  expect(app.shows("id:stop")).toBe(false);
  expect(app.shows("id:idle-bar")).toBe(true);
});

test("album tracks are visible and the audio queue follows navigation", async () => {
  const app = await open("./App.tsx", { width: 1340, height: 880, platform: "macos" });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  expect(app.texts().some((t) => t.includes("16 songs"))).toBe(true);
  await app.press("id:track-ado/ado-zanmu/ado-zanmu-01");
  await app.press("id:open-queue");
  await app.waitFor("id:close-queue");
  expect(app.texts()).toContain("Queue");
  await app.press("id:close-queue");
  await app.press("id:next-item");
  await app.press("id:tab-Podcasts");
  expect(app.texts()).toContain("missing");
  await app.press("id:stop");
  await app.press("id:tab-Radio");
  await app.press("id:station-velvet-relay");
  expect(app.shows("id:play-pause")).toBe(true);
  expect(app.count("id:next-item")).toBe(0);
});

test("settings and a second season survive a player round trip", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:settings");
  await app.press("id:Ambient artwork");
  expect(app.accessibility("id:Ambient artwork")?.selected).toBe(false);
  await app.press("id:tab-TV");
  await app.press("id:side-Series");
  await app.press("id:result-breaking-bad");
  await app.press("id:season-2");
  await app.press("id:episode-breaking-bad-s2-e1");
  expect(app.accessibility("id:bar-episodes")?.name).toBe("Season: Season 2, Episode 1 of 3");
  await app.press("id:hero-play");
  await app.waitFor("id:play-pause");
  const sample = await playsSampleVideo(app);
  if (sample) {
    expect(app.texts().some((t) => t.startsWith("S2 E1  ·  Seven Thirty-Seven  ·  "))).toBe(true);
  } else expect(app.texts()).toContain("S2 E1  ·  Seven Thirty-Seven");
  await app.press("id:play-pause");
  if (sample) await app.waitUntil(() => app.accessibility("id:play-pause")?.name === "Play");
  await app.press("+10 s");
  await app.press("id:close-player");
  if (sample) expect(app.texts().some((t) => /^Resume at 0:1\d$/.test(t))).toBe(true);
  else expect(app.texts()).toContain("Resume at 0:10");
  expect(app.texts()).toContain("Seven Thirty-Seven");
});

test("narrow window, empty search and book excerpt", async () => {
  const app = await open("./App.tsx", {
    width: 390,
    height: 844,
    fontScale: 1.15,
    reducedMotion: true,
  });
  await app.setViewport(390, 844);
  await app.press("id:search");
  await app.type("id:query", "zzzzzz");
  expect(app.texts()).toContain("No results");
  await app.press("Clear filters");
  await app.press("id:tab-Books");
  await app.press("id:filter-Library");
  await app.press("id:result-book-weather-archive");
  await app.press("id:read");
  expect(app.texts()).toContain("EXCERPT");
  await app.press("Larger");
  await app.press("id:back");
  expect(app.shows("id:read")).toBe(true);
});

test("movie dashboard and named libraries, collections and playlists", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Movies");
  expect(app.texts()).toContain("SUGGESTED FOR YOU");
  expect(app.texts()).toContain("CONTINUE WATCHING");
  await app.press("id:side-Danish");
  expect(app.texts()).toContain("Sidste færge");
  expect(app.texts()).not.toContain("Dune");
  await app.press("id:side-Anime");
  expect(app.texts()).toContain("Spirited Away");
  expect(app.texts()).not.toContain("Sidste færge");
  await app.press("id:side-Library");
  expect(app.texts()).toContain("All movies");
  expect(app.texts()).toContain("19");
  await app.press("id:side-Collections");
  await app.press("Dune collection");
  expect(app.texts()).toContain("Dune: Part Two");
  await app.press("id:side-Playlists");
  await app.press("id:side-Friday night");
  expect(app.texts()).toContain("Alien");
  await app.press("id:tab-TV");
  await app.press("id:side-Anime");
  expect(app.texts()).not.toContain("Spirited Away");
  await app.press("id:tab-Movies");
  expect(app.texts()).toContain("SUGGESTED FOR YOU");
});

test("history controls and mouse side buttons where supported", async () => {
  const app = await open("./App.tsx", { width: 1300, height: 850, platform: "macos" });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  const step = async (button: "back" | "forward") => {
    try {
      await app.press("id:tab-Home", { button });
    } catch (error) {
      // NSH only synthesizes side buttons headless and on Windows.
      if (!String(error).includes("press with a `button` is unsupported")) throw error;
      await app.press("id:" + button);
    }
  };
  await step("back");
  expect(app.texts()).toContain("SUGGESTED FOR YOU");
  await step("forward");
  expect(app.texts()).toContain("All movies");

  await app.press("id:settings");
  await app.press("id:side-Playback");
  await app.press("id:side-This device");
  await app.press("id:side-This device");
  await step("back");
  expect(app.accessibility("id:side-Playback")?.selected).toBe(true);
  await step("back");
  expect(app.accessibility("id:side-Appearance")?.selected).toBe(true);
  await step("back");
  expect(app.texts()).toContain("All movies");
  await step("forward");
  await step("forward");
  await step("forward");
  expect(app.accessibility("id:side-This device")?.selected).toBe(true);
});

test("return to a scrolled rail and activate the originating card with Return", async () => {
  const app = await open("./App.tsx", {
    width: 1320,
    height: 850,
    platform: "macos",
    reducedMotion: true,
  });
  await app.scroll("id:page", 570);
  const tile = "id:movies-the-matrix-revolutions";
  const before = app.layout(tile);
  expect(before?.clipped).toBe(false);
  await app.press(tile);
  await app.press("id:back");
  await app.wait(120);
  expect(app.layout(tile)?.clipped).toBe(false);
  expect(Math.abs(app.layout(tile)!.y - before!.y)).toBeLessThan(3);
  await app.keyboard.press("enter");
  expect(app.shows("id:hero-play")).toBe(true);
  expect(app.texts()).toContain("The Matrix Revolutions");
});

test("catalogue details: cast to person and back, trailers, and editions", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:hero-info");
  expect(app.texts()).toContain("Long live the fighters.");
  expect(app.texts()).toContain("Hans Zimmer");
  await app.press("id:trailer");
  expect(app.openedUrls()[0]).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=/);
  // Sections start as one-line strips and expand on request.
  expect(app.texts()).not.toContain("Show less");
  await app.press("id:fold-clips");
  expect(app.accessibility("id:fold-clips")?.selected).toBe(true);
  expect(app.texts()).toContain("Show less");
  await app.press("id:cast-timothee-chalamet");
  expect(app.texts()).toContain("December 27, 1995");
  expect(app.texts()).toContain("IN YOUR LIBRARY");
  await app.press("id:credit-dune");
  expect(app.texts()).toContain("It begins.");
  await app.press("id:back");
  await app.press("id:back");
  await app.waitFor("id:cast-timothee-chalamet");
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  // Alien is in the final row of the virtualized, newest-first grid.
  await app.scroll("id:results", 1600);
  await app.waitFor("id:result-alien");
  await app.press("id:result-alien");
  await app.press("id:edition-alien-directors-cut");
  expect(app.accessibility("id:edition-alien-directors-cut")?.selected).toBe(true);
  expect(app.texts()).toContain("Director's Cut");
  await app.press("id:hero-play");
  expect(app.texts().some((t) => t.includes("Director's Cut"))).toBe(true);
  expect(app.requests()).toEqual([]);
});

test("player audio and subtitle choices come from the playing file", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-blade-runner-2049");
  await app.press("id:hero-play");
  await app.press("id:play-pause");
  const sample = await playsSampleVideo(app);
  expect(app.texts()).toContain(
    sample ? "1080P HEVC MAIN 10  ·  AAC STEREO" : "4K  ·  HDR10  ·  TRUEHD ATMOS",
  );
  await app.press("id:audio");
  expect(app.texts()).toContain("Audio");
  if (sample) expect(app.accessibility("id:audio-1")?.name).toContain("Danish");
  await app.press("id:audio-1");
  if (sample) {
    await app.waitUntil(() => app.texts().some((t) => /^1080P HEVC MAIN 10  ·  AC3/.test(t)));
  } else {
    expect(app.texts()).toContain("4K  ·  HDR10  ·  AC3");
  }
});

test("canceling Up next leaves the following episode available to play", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-TV");
  await app.press("id:side-Series");
  await app.press("id:result-breaking-bad");
  await app.press("id:season-1");
  await app.press("id:play-breaking-bad-s1-e1");
  await app.press("id:play-pause");
  expect(app.shows("id:play-next")).toBe(false);
  await app.keyboard.press("end");
  await app.waitFor("id:up-next");
  expect(app.texts()).toContain("Playing in 10 s");
  await app.press("id:cancel-next");
  await app.waitFor("id:cancel-next", { state: "gone" });
  await app.press("id:play-next");
  if (await playsSampleVideo(app)) {
    expect(app.texts().some((t) => t.startsWith("S1 E2  ·  Cat's in the Bag...  ·  "))).toBe(true);
  } else {
    expect(app.texts()).toContain("S1 E2  ·  Cat's in the Bag...");
  }
});

test("N plays the next episode while it is offered", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-TV");
  await app.press("id:side-Series");
  await app.press("id:result-breaking-bad");
  await app.press("id:season-1");
  await app.press("id:play-breaking-bad-s1-e1");
  await app.press("id:play-pause");
  await app.keyboard.press("end");
  await app.waitFor("id:up-next");
  await app.keyboard.press("n");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("S1 E2  ·  Cat's in the Bag...")));
});

test("the command palette opens from search and remembers a keyboard selection", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.keyboard.press("/");
  await app.waitFor("id:query");
  await app.keyboard.press("mod+k");
  await app.waitFor("id:command-palette");
  await app.type("label:Search Heya", "Settings Playback");
  await app.keyboard.press("enter");
  await app.waitFor("text:Play the next episode");
  await app.keyboard.press("mod+k");
  await app.waitFor("text:Recent");
  expect(app.texts().indexOf("Recent")).toBeLessThan(app.texts().indexOf("Actions"));
  await app.keyboard.press("escape");
  await app.waitFor("id:command-palette", { state: "gone" });
  expect(app.shows("text:Play the next episode")).toBe(true);
});

test("the command palette finds playlists and settings, acts on the open title, and leads to the search page", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  const run = async (words: string, row: string) => {
    await app.keyboard.press("mod+k");
    await app.waitFor("id:command-palette");
    await app.type("label:Search Heya", words);
    await app.waitFor("text:" + row);
    await app.press("text:" + row + " >> nth=0");
    await app.waitFor("id:command-palette", { state: "gone" });
  };
  await run("late drive", "Late drive");
  await app.waitFor("id:playlist-search");
  await run("loved artists", "Loved artists");
  await app.waitUntil(() => app.accessibility("id:side-Loved artists")?.selected === true);
  await run("crossfade", "Crossfade");
  await app.waitFor("id:settings-crossfade-6");
  await run("dune", "Dune");
  await app.waitFor("id:add-to-list");
  await run("add to my", "Add to My list");
  await app.waitUntil(() => app.accessibility("id:add-to-list")?.name === "Dune is in My list");
  await run("blade", "Search everything for “blade”");
  await app.waitFor("id:query");
  expect(app.value("id:query")).toBe("blade");
  // What the palette opened stands among the recent finds.
  await app.clear("id:query");
  await app.waitFor("id:recent-dune");
});

test("search finds people by name without accents and returns to the query", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.keyboard.press("/");
  await app.type("id:query", "timothee");
  expect(app.texts()).toContain("PEOPLE");
  expect(app.texts()).toContain("Dune: Part Two");
  await app.press("id:person-timothee-chalamet");
  expect(app.texts()).toContain("IN YOUR LIBRARY");
  await app.press("id:back");
  await app.waitFor("id:query");
  expect(app.value("id:query")).toBe("timothee");
  await app.clear("id:query");
  await app.type("id:query", "Walter White");
  expect(app.texts()).toContain("Breaking Bad");
});

test("the Books dashboard lists audiobooks and returns to the card", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Books");
  expect(app.texts()).toContain("AUDIOBOOKS");
  await app.scroll("id:page", 700);
  await app.press("id:audiobook-audiobook-alice-in-wonderland");
  expect(app.shows("id:audiobook-play")).toBe(true);
  await app.press("id:back");
  await app.waitFor("id:audiobook-audiobook-alice-in-wonderland");
  expect(app.texts()).toContain("CONTINUE READING");
});
