import { expect, open, test } from "./fixtures/launch";

function audioCalls(app: Awaited<ReturnType<typeof open>>) {
  try {
    return app.audio();
  } catch (error) {
    if ((error as { code?: string })?.code !== "ERR_NSH_TEST_UNSUPPORTED") throw error;
    console.log("Skipping radio audio command checks: app.audio() requires the headless harness.");
    return undefined;
  }
}

test("podcast dashboard: continue listening, latest episodes, and a show's subscribe toggle", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Podcasts");
  expect(app.texts()).toContain("CONTINUE LISTENING");
  expect(app.texts()).toContain("LATEST EPISODES");
  expect(app.texts()).toContain("YOUR SHOWS");
  // A started episode resumes at its saved position.
  await app.press("id:continue-fault-line-fieldnotes-2");
  expect(app.texts()).toContain("15:12");
  await app.press("id:stop");
  await app.press("id:side-Shows");
  await app.press("id:show-podcast-quiet-circuit");
  expect(app.texts()).toContain("The Quiet Circuit");
  expect(app.accessibility("id:subscribe")?.selected).toBe(false);
  await app.press("id:subscribe");
  expect(app.accessibility("id:subscribe")?.selected).toBe(true);
  expect(app.texts()).toContain("Subscribed");
  expect(app.requests()).toEqual([]);
});

test("show page: played state, notes, chapters, filters, and up next", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Podcasts");
  await app.press("id:side-podcast-fault-line-fieldnotes");
  expect(app.texts()).toContain("Fault Line Fieldnotes");
  expect(app.texts()).toContain("Resume episode 2");
  // Episode 1 is played; marking it unplayed clears the tag.
  expect(app.accessibility("id:played-fault-line-fieldnotes-1")?.selected).toBe(true);
  await app.press("id:played-fault-line-fieldnotes-1");
  expect(app.accessibility("id:played-fault-line-fieldnotes-1")?.selected).toBe(false);
  await app.press("id:filter-Played");
  expect(app.shows("id:episode-fault-line-fieldnotes-1")).toBe(false);
  await app.press("id:filter-All");
  // Show notes and chapters expand in place; a chapter starts the episode there.
  await app.press("id:notes-fault-line-fieldnotes-4");
  expect(app.texts()).toContain("SHOW NOTES");
  await app.press("id:chapter-fault-line-fieldnotes-4-1");
  expect(app.texts()).toContain("CH 2/3");
  expect(app.texts()).toContain("Finding the fault");
  // Up next puts an episode after the playing one.
  await app.press("id:next-fault-line-fieldnotes-3");
  await app.press("id:open-queue");
  expect(app.texts()).toContain("UP NEXT · 1");
});

test("episode playback: speed, skip, resume per episode, and mark played", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Podcasts");
  await app.press("id:side-podcast-working-draft");
  await app.press("id:episode-working-draft-4");
  expect(app.texts()).toContain("1.0×");
  await app.press("id:skip-forward");
  expect(app.texts()).toContain("0:30");
  await app.press("id:skip-back");
  expect(app.texts()).toContain("0:15");
  await app.press("id:speed");
  await app.press("id:speed-2");
  expect(app.texts()).toContain("2.0×");
  await app.clock!.runFor(5000);
  expect(app.texts()).toContain("0:25");
  // Another episode, then back: the first resumes where it stopped.
  await app.press("id:episode-working-draft-5");
  await app.press("id:episode-working-draft-4");
  expect(app.texts()).toContain("0:25");
  await app.press("id:played-working-draft-4");
  expect(app.accessibility("id:played-working-draft-4")?.selected).toBe(true);
});

test("radio: browse by genre, country and language, favorites, and the station page", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Radio");
  expect(app.texts()).toContain("Internet radio");
  await app.press("id:filter-Jazz");
  expect(app.shows("id:station-radio-swiss-jazz")).toBe(true);
  expect(app.shows("id:station-fip")).toBe(false);
  await app.press("id:facet-France");
  expect(app.texts()).toContain("COUNTRY  ·  1 STATION");
  expect(app.shows("id:station-fip")).toBe(true);
  await app.press("id:side-Japanese");
  expect(app.shows("id:station-harbor-after-dark")).toBe(true);
  await app.press("id:favorite-station-harbor-after-dark");
  await app.press("id:side-Favorites");
  expect(app.shows("id:station-harbor-after-dark")).toBe(true);
  await app.press("id:open-station-velvet-relay");
  expect(app.texts()).toContain("LAST REPORTED");
  await app.press("id:station-listen");
  expect(app.texts()).toContain("ON AIR");
  expect(app.texts()).toContain("After Closing");
  // The simulated transport moves through the station's rotation.
  await app.clock!.runFor(320000);
  expect(app.texts()).toContain("Coat Check");
  expect(app.count("id:next-item")).toBe(0);
  await app.press("id:favorite-playing");
  expect(app.accessibility("id:station-favorite")?.selected).toBe(false);
  expect(app.requests()).toEqual([]);
  const calls = audioCalls(app);
  if (calls) expect(calls).toEqual([]);
});

test("radio streams stay off by default and open only when the setting is on", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  if (!audioCalls(app)) return;
  await app.press("id:tab-Radio");
  await app.press("id:station-somafm-groove-salad");
  expect(app.audio()).toEqual([]);
  await app.press("id:stop");
  await app.press("id:settings");
  await app.press("id:side-Playback");
  await app.press("id:Play radio streams");
  expect(app.accessibility("id:Play radio streams")?.selected).toBe(true);
  await app.press("id:tab-Radio");
  await app.press("id:station-somafm-groove-salad");
  await app.waitUntil(() => app.audio().some((c) => c.command === "open"));
  const opened = app.audio().find((c) => c.command === "open");
  expect(opened?.src).toBe("https://ice6.somafm.com/groovesalad-128-mp3");
  await app.press("id:play-pause");
  expect(app.audio().some((c) => c.command === "pause")).toBe(true);
  await app.press("id:stop");
  expect(app.audio().some((c) => c.command === "close")).toBe(true);
});

test("a station plays on when the window becomes narrow and wide again", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  if (!audioCalls(app)) return;
  await app.press("id:settings");
  await app.press("id:side-Playback");
  await app.press("id:Play radio streams");
  await app.press("id:tab-Radio");
  await app.press("id:station-somafm-groove-salad");
  await app.waitUntil(() => app.audio().some((c) => c.command === "open"));
  const before = app.audio().length;
  await app.setViewport(420, 890);
  await app.setViewport(1360, 890);
  expect(app.audio().slice(before)).toEqual([]);
});

test("audiobook: chapters, speed, sleep timer, and bookmarks", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos", clock: {} });
  await app.press("id:tab-Podcasts");
  await app.press("id:side-Audiobooks");
  await app.press("id:audiobook-audiobook-alice-in-wonderland");
  expect(app.texts()).toContain("Alice's Adventures in Wonderland");
  expect(app.texts()).toContain("Resume chapter 3");
  await app.press("id:audiobook-play");
  expect(app.texts()).toContain("CHAPTER 3 OF 12");
  expect(app.texts()).toContain("4:14");
  await app.press("id:filter-1.5×");
  expect(app.texts()).toContain("1.5×");
  await app.press("id:filter-End of chapter");
  expect(app.texts()).toContain("PAUSES AT THE END OF THE CHAPTER");
  await app.press("id:audiobook-bookmark");
  expect(app.shows("id:bookmark-audiobook-alice-in-wonderland/03@254")).toBe(true);
  await app.press("id:bookmark-audiobook-alice-in-wonderland/01@412");
  expect(app.texts()).toContain("CHAPTER 1 OF 12");
  expect(app.texts()).toContain("6:52");
  await app.press("id:remove-bookmark-audiobook-alice-in-wonderland/01@412");
  expect(app.shows("id:bookmark-audiobook-alice-in-wonderland/01@412")).toBe(false);
  // Chapter rows play the book from that chapter.
  await app.press("id:episode-audiobook-alice-in-wonderland/07");
  expect(app.texts()).toContain("CHAPTER 7 OF 12");
  expect(app.requests()).toEqual([]);
});
