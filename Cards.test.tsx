// Cards and rows: Continue watching opens or resumes, and the actions a
// secondary click opens on title cards, album cards and track rows.
import { expect, open, test } from "./fixtures/launch";
import { ink } from "./theme";

const wide = { width: 1360, height: 890, platform: "macos" } as const;

test("a Continue watching card opens its episode; only its play button resumes", async () => {
  const app = await open("./App.tsx", wide);
  expect(app.viewStyle("id:resume-play-breaking-bad")?.effectiveOpacity).toBe(0);
  // The middle of the art holds the hidden play button, which lets the press through.
  await app.press("id:resume-breaking-bad");
  expect(app.shows("id:close-player")).toBe(false);
  expect(app.shows("text:NOW VIEWING")).toBe(true);
  expect(app.accessibility("id:hero-play")?.name).toMatch(/^Resume at /);
  await app.press("id:back");
  // Focus returns to the card, which shows its play button; Tab and Return resume.
  expect(app.viewStyle("id:resume-play-breaking-bad")?.effectiveOpacity).toBe(1);
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(app.shows("id:close-player")).toBe(true);
  await app.press("id:close-player");

  // A movie opens its title page.
  await app.press("id:resume-inception");
  expect(app.shows("id:close-player")).toBe(false);
  expect(app.accessibility("id:hero-play")?.name).toMatch(/^Resume at /);
  await app.press("id:back");

  await app.hover("id:resume-breaking-bad");
  expect(app.viewStyle("id:resume-play-breaking-bad")?.effectiveOpacity).toBe(1);
  expect(app.accessibility("id:resume-play-breaking-bad")?.name).toMatch(
    /^Resume Breaking Bad at \d+:\d\d$/,
  );
  await app.press("id:resume-play-breaking-bad");
  expect(app.shows("id:close-player")).toBe(true);
});

test("a Continue watching card's menu goes to the series and marks the episode watched", async () => {
  const app = await open("./App.tsx", wide);
  await app.rightClick("id:resume-breaking-bad");
  for (
    const label of [
      "Play from start",
      "Open episode",
      "Go to series",
      "Mark as watched",
      "Clear progress",
    ]
  ) {
    expect(app.shows("id:action-" + label)).toBe(true);
  }
  expect(app.texts().some((t) => /^Resume at \d+:\d\d$/.test(t))).toBe(true);
  await app.press("id:action-Go to series");
  expect(app.accessibility("id:add-to-list")?.name).toMatch(/^Add .+ to a list$/);
  await app.press("id:back");

  await app.rightClick("id:resume-breaking-bad");
  await app.press("id:action-Mark as watched");
  expect(app.shows("id:resume-breaking-bad")).toBe(false);
  expect(app.texts()).toContain("Marked Breaking Bad as watched");
  // The series poster shows how far through the series the viewer is.
  expect(app.accessibility("id:series-breaking-bad")?.name).toMatch(
    /^Breaking Bad, 1 of \d+ episodes watched$/,
  );
});

test("Clear progress takes a card out of Continue watching, and Undo puts it back", async () => {
  const app = await open("./App.tsx", wide);
  const before = app.accessibility("id:resume-sherlock")?.name;
  expect(before).toMatch(/, \d+ min left$/);
  await app.rightClick("id:resume-sherlock");
  await app.press("id:action-Clear progress");
  expect(app.shows("id:resume-sherlock")).toBe(false);
  expect(app.texts()).toContain("Cleared progress for Sherlock");
  await app.press("label:Undo");
  expect(app.accessibility("id:resume-sherlock")?.name).toBe(before);
});

test("a title card's menu plays, marks watched and saves", async () => {
  const app = await open("./App.tsx", { ...wide, reducedMotion: true });
  await app.scroll("id:page", 400);
  while (app.enabled("id:movies-next")) {
    await app.press("id:movies-next");
  }
  await app.waitFor("id:movies-inception");
  await app.rightClick("id:movies-inception");
  for (const label of ["Resume", "Play from start", "Open", "Mark as watched", "Add to my list"]) {
    expect(app.shows("id:action-" + label)).toBe(true);
  }
  await app.press("id:action-Add to my list");
  expect(app.texts()).toContain("Added to my list");
  await app.rightClick("id:movies-inception");
  expect(app.shows("id:action-Remove from my list")).toBe(true);
  await app.keyboard.press("escape");
  // The toast's Undo takes the title off the list again.
  await app.press("label:Undo");
  await app.waitUntil(() => !app.shows("id:toast"));
  await app.rightClick("id:movies-inception");
  await app.waitFor("id:action-Add to my list");
  expect(app.shows("id:action-Add to my list")).toBe(true);
  await app.press("id:action-Mark as watched");
  expect(app.shows("id:resume-inception")).toBe(false);
  await app.rightClick("id:movies-inception");
  expect(app.shows("id:action-Mark as unwatched")).toBe(true);
  expect(app.shows("id:action-Resume")).toBe(false);
  await app.press("id:action-Play");
  expect(app.shows("id:close-player")).toBe(true);
});

test("an album card's menu queues the album and goes to its artist", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Music");
  const album = "id:album-taylor-swift-the-life-of-a-showgirl";
  await app.rightClick(album);
  for (
    const label of [
      "Play",
      "Shuffle",
      "Play next",
      "Add to queue",
      "Add to playlist",
      "Open",
      "Go to artist",
    ]
  ) {
    expect(app.shows("id:action-" + label)).toBe(true);
  }
  await app.press("id:action-Play");
  const upNext = () => Number(app.texts().find((t) => t.startsWith("UP NEXT · "))?.slice(10));
  await app.press("id:open-queue");
  const before = upNext();
  await app.press("id:close-queue");
  await app.rightClick("id:album-ado-zanmu >> nth=0");
  await app.press("id:action-Add to queue");
  expect(app.texts()).toContain("Added to queue");
  await app.press("id:open-queue");
  // Zanmu's sixteen songs follow the album that plays.
  expect(upNext()).toBe(before + 16);
  await app.press("id:close-queue");
  await app.waitUntil(() => !app.shows("id:close-queue"));

  await app.rightClick("id:artist-ado >> nth=0");
  await app.waitFor("id:action-Open");
  for (const label of ["Play", "Shuffle", "Play next", "Add to queue", "Open"]) {
    expect(app.shows("id:action-" + label)).toBe(true);
  }
  await app.keyboard.press("escape");
  expect(app.shows("id:action-Open")).toBe(false);
  await app.rightClick(album);
  await app.press("id:action-Go to artist");
  expect(app.shows("id:play-artist")).toBe(true);
  // The queue actions sit in the page's own menu.
  await app.press("id:artist-more");
  await app.waitFor("id:action-Play next");
  expect(app.shows("id:action-Add to queue")).toBe(true);
});

test("a track row's Play next puts the song after the current one", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.rightClick("id:track-ado/ado-zanmu/ado-zanmu-10");
  for (
    const label of ["Play", "Play next", "Add to queue", "Add to playlist", "Love", "Go to artist"]
  ) {
    expect(app.shows("id:action-" + label)).toBe(true);
  }
  // The album page leaves out a link to itself.
  expect(app.shows("id:action-Go to album")).toBe(false);
  await app.press("id:action-Play next");
  expect(app.texts()).toContain("Queued to play next");
  await app.press("id:next-item");
  expect(app.spanStyle("id:track-ado/ado-zanmu/ado-zanmu-10 >> text:Eien No Akuruhi").color).toBe(
    ink.accent + "ff",
  );

  // The More button opens the same actions.
  await app.press("id:track-more-ado/ado-zanmu/ado-zanmu-03");
  await app.press("id:action-Love");
  expect(app.accessibility("id:love-ado/ado-zanmu/ado-zanmu-03")?.selected).toBe(true);
});

test("Shift+F10 opens the menu of a focused album card or artist tile", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Music");
  // Focus returns to the card after its page closes.
  for (
    const [card, label] of [
      ["id:album-taylor-swift-the-life-of-a-showgirl", "Go to artist"],
      ["id:artist-ado >> nth=0", "Shuffle"],
    ]
  ) {
    await app.press(card);
    await app.press("id:back");
    expect(app.shows("id:action-" + label)).toBe(false);
    await app.keyboard.press("shift+f10");
    expect(app.shows("id:action-" + label)).toBe(true);
    await app.keyboard.press("escape");
  }
});
