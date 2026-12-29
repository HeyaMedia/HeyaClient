// The actions that a secondary click, a key and the More button open on title
// cards, album cards, artist tiles and song rows.
import { expect } from "nsh/test";
import type { BrowsePage } from "../../api/catalog";
import { type App, device, eventually, shown } from "../support/progress";
import { musicOutput, seededItem, serverApp, serverTarget, serverTest } from "../support/server";

const slow = { timeout: 15000 };
type Item = BrowsePage["items"][number];

async function offers(app: App, card: string, labels: string[]) {
  await app.rightClick(card);
  await app.waitFor("id:action-" + labels[0], slow);
  for (const label of labels) expect(app.shows("id:action-" + label)).toBe(true);
}

serverTest("a title card's menu plays, marks watched and saves", async () => {
  const id = seededItem("blade-runner");
  const result = "id:result-" + id;
  const phone = await device();
  await phone.progress(id, 1_800_000);
  const app = await serverApp("./App.tsx", { platform: "web" });
  await app.waitFor("id:tab-Movies", slow);
  await app.press("id:tab-Movies");
  await app.waitFor("id:side-Library", slow);
  await app.press("id:side-Library");
  await app.waitFor(result, slow);
  await app.wait(500);
  await offers(app, result, [
    "Resume",
    "Play from start",
    "Open",
    "Mark as watched",
    "Add to my list",
  ]);
  await app.press("id:action-Add to my list");
  expect(app.texts()).toContain("Added to my list");
  await offers(app, result, ["Remove from my list"]);
  await app.keyboard.press("escape");
  // The toast's Undo takes the title off the list again.
  await app.press("label:Undo");
  await app.waitUntil(() => !app.shows("id:toast"), slow);
  await offers(app, result, ["Add to my list"]);

  await app.press("id:action-Mark as watched");
  await eventually(async () => (await phone.item(id)).watch_state === "watched");
  await offers(app, result, ["Mark as unwatched"]);
  expect(app.shows("id:action-Resume")).toBe(false);
  await app.press("id:action-Play");
  await app.waitFor("id:close-player", slow);
}, 60000);

/** The album with the most songs on the server, with its songs and an album by somebody else. */
async function music() {
  const phone = await device();
  const { items } = await phone.call<BrowsePage>(
    "GET",
    "/v1/browse?view=library&group=albums&limit=60",
  );
  const albums = items.filter((item) => item.kind === "album");
  const album = albums.reduce((a, b) => (b.children ?? 0) > (a.children ?? 0) ? b : a);
  const other = albums.find((item) =>
    item.parent_id !== album.parent_id && (item.children ?? 0) > 0
  )!;
  const page = await phone.call<BrowsePage>(
    "GET",
    "/v1/browse?view=library&group=songs&sort=sequence&id=" + album.id,
  );
  const songs = page.shelves.results.map((id) => page.items.find((item) => item.id === id)!);
  expect(songs.length).toBeGreaterThan(2);
  return {
    album,
    other,
    songs,
    row: (song: Item) => [album.parent_id, album.id, song.id].join("/"),
  };
}

async function openMusic(shelf: "Albums" | "Artists") {
  const app = await serverApp("./App.tsx", musicOutput());
  await app.waitFor("id:tab-Music", slow);
  await app.press("id:tab-Music");
  await app.waitFor("id:side-" + shelf, slow);
  await app.press("id:side-" + shelf);
  return app;
}

serverTest("an album card's menu queues the album and goes to its artist", async () => {
  const { album, other } = await music();
  const card = "id:album-" + album.id;
  const app = await openMusic("Albums");
  await app.waitFor(card, slow);
  await app.wait(500);
  await offers(app, card, [
    "Play",
    "Shuffle",
    "Play next",
    "Add to queue",
    "Add to playlist",
    "Open",
    "Go to artist",
  ]);
  await app.press("id:action-Play");
  await app.waitFor("id:open-queue", slow);
  await app.press("id:open-queue");
  const upNext = () => Number(app.texts().find((t) => t.startsWith("UP NEXT · "))?.slice(10));
  await app.waitUntil(() => upNext() === album.children! - 1, slow);
  await app.press("id:close-queue");
  await app.rightClick("id:album-" + other.id);
  await app.press("id:action-Add to queue");
  await app.waitUntil(() => app.texts().includes("Added to queue"), slow);
  await app.press("id:open-queue");
  await app.waitUntil(() => upNext() === album.children! - 1 + other.children!, slow);
  await app.press("id:close-queue");
  await app.waitUntil(() => !app.shows("id:close-queue"));

  await app.rightClick(card);
  await app.press("id:action-Go to artist");
  await app.waitFor("id:play-artist", slow);
  // The queue actions sit in the page's own menu.
  await app.press("id:artist-more");
  await app.waitFor("id:action-Play next", slow);
  expect(app.shows("id:action-Add to queue")).toBe(true);
}, 60000);

serverTest("a song row's Play next puts the song after the current one", async () => {
  const { album, songs, row } = await music();
  const last = songs.at(-1)!;
  const app = await openMusic("Albums");
  await app.waitFor("id:album-" + album.id, slow);
  await app.press("id:album-" + album.id);
  await app.waitFor("id:track-" + row(songs[0]), slow);
  await app.press("id:album-play");
  await app.waitFor("label:Pause", slow);
  await offers(app, "id:track-" + row(last), [
    "Play",
    "Play next",
    "Add to queue",
    "Add to playlist",
    "Love",
    "Go to artist",
  ]);
  // The album page leaves out a link to itself.
  expect(app.shows("id:action-Go to album")).toBe(false);
  await app.press("id:action-Play next");
  await app.waitUntil(() => shown(app, "Queued to play next"), slow);
  // The cover sets the album's accent. The highlight must move to the queued song.
  const color = (song: Item) =>
    app.spanStyle("id:track-" + row(song) + " >> text:" + song.title).color;
  const current = songs.find((song) => app.shows("id:bar-title >> text:" + song.title))!;
  expect(current.id).not.toBe(last.id);
  const normal = color(last);
  await app.waitUntil(() => color(current) !== normal, slow);
  await app.press("id:next-item");
  await app.waitFor("id:bar-title >> text:" + last.title, slow);
  await app.waitUntil(() => color(last) !== normal && color(current) === normal, slow);

  // The More button opens the same actions.
  await app.press("id:track-more-" + row(songs[1]));
  await app.press("id:action-Love");
  await app.waitUntil(
    () => app.accessibility("id:love-" + row(songs[1]))?.selected === true,
    slow,
  );

  // Now playing names the section of what plays, not of the page it covers.
  await app.press("id:tab-Movies");
  await app.waitFor("id:dashboard-rows", slow);
  await app.press("id:open-now-playing");
  await app.waitUntil(() => app.accessibility("id:tab-Music")?.selected === true, slow);
  expect(app.accessibility("id:tab-Movies")?.selected).toBe(false);
}, 60000);

serverTest("Shift+F10 opens the menu of a focused album card or artist tile", async () => {
  // A drawn host has its own way to give the focus back.
  if (serverTarget() !== null) return;
  const { album } = await music();
  for (
    const [shelf, card, label] of [
      ["Albums", "id:album-" + album.id, "Go to artist"],
      ["Artists", "id:artist-" + album.parent_id, "Shuffle"],
    ] as const
  ) {
    const app = await openMusic(shelf);
    await app.waitFor(card, slow);
    // Focus returns to the card after its page closes.
    await app.press(card);
    await app.waitFor("id:back", slow);
    await app.press("id:back");
    await app.waitFor(card, slow);
    expect(app.shows("id:action-" + label)).toBe(false);
    await app.keyboard.press("shift+f10");
    await app.waitFor("id:action-" + label, slow);
    await app.keyboard.press("escape");
    expect(app.shows("id:action-" + label)).toBe(false);
    app.dispose();
  }
}, 60000);
