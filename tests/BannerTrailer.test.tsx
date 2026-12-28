// The banner of Home plays the trailer of its title by itself, and gives way to anything else.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const films = (): Catalog => ({
  libraries: [{ id: "films", name: "Films", kind: "movies", roots: 1 }],
  items: ["f1", "f2", "f3", "f4", "f5"].map((id, i) => ({
    id,
    library_id: "films",
    kind: "movie",
    title: ["Harbor Lights", "Low Tide", "Paper Boats", "Night Ferry", "Salt Road"][i],
    year: 2020,
    children: 0,
    playable: true,
    duration_ms: 6_000_000,
    artwork: { backdrop: `/v1/items/${id}/artwork/backdrop` },
    trailer: { id: "clip-" + id, duration_ms: 90_000 },
  })),
} as unknown as Catalog);

async function start(entry: string, refuse = 0) {
  let asked = 0;
  let refused = 0;
  const app = await open(entry, {
    width: 1360,
    height: 890,
    platform: "macos",
    storage: signedInStorage,
    clock: {},
    modules: { "heya-native": { "Video.available": true, "Video.create": 1 } },
    network: browseNetwork(films(), (r) => {
      if (!/\/v1\/files\/clip-\w+\/ticket/.test(r.url)) return;
      if (r.method !== "POST") return { status: 204 };
      asked++;
      if (refused < refuse) {
        refused++;
        return { status: 503, body: { code: "busy" } };
      }
      return { status: 201, body: { url: "/v1/files/clip/content?ticket=" + "a".repeat(64) } };
    }),
  });
  const opacity = () => app.viewStyle("id:banner-trailer")?.opacity ?? 1;
  const wait = (ms: number) => app.clock!.runFor(ms);
  // What the player does. A text would not count before the first picture.
  const says = (words: string) => app.waitUntil(() => app.count("id:" + words) === 1);
  return { app, asked: () => asked, opacity, wait, says };
}
const banner = (refuse?: number) => start("./support/TrailerApp.tsx", refuse);

test("the search over Home keeps the trailer, and scrolling away gives no new one", async () => {
  const { app, asked, wait } = await start("../App.tsx");
  await app.waitFor("id:trailer-start");
  expect(asked()).toBe(0);
  await wait(4500);
  await app.waitFor("id:banner-trailer");
  await app.keyboard.press("mod+k");
  await wait(30_000);
  await app.keyboard.press("escape");
  await wait(5000);
  expect(app.count("id:banner-trailer")).toBe(1);
  expect(asked()).toBe(1);
}, 60000);

test("a trailer pauses under something else and goes on where it was", async () => {
  const { app, asked, opacity, wait, says } = await banner();
  await wait(4500);
  await says("from-0-moves");
  expect(opacity()).toBe(0);
  await app.press("id:time-1");
  expect(opacity()).toBe(1);
  await app.waitFor("id:trailer-sound");
  await app.press("id:scroll");
  await says("from-0-still");
  expect(opacity()).toBe(0);
  // The title's picture is there, so nothing says that the trailer plays.
  expect(app.count("id:trailer-sound")).toBe(0);
  await wait(60_000);
  await app.press("id:scroll");
  await says("from-0-moves");
  expect(opacity()).toBe(1);
  await app.press("id:time-20");
  expect(asked()).toBe(1);
  // Another page and back: a new player goes on at the same place.
  await app.press("id:leave");
  await wait(1000);
  expect(app.count("id:trailer-sound")).toBe(0);
  await app.press("id:leave");
  await wait(4500);
  await says("from-20-moves");
});

test("a time that comes while the trailer fades does not start it again", async () => {
  const { app, asked, wait, says } = await banner();
  await wait(4500);
  await app.press("id:time-1");
  await app.press("id:end");
  await app.press("id:time-20");
  expect(app.count("id:trailer-sound")).toBe(0);
  await wait(1000);
  expect(app.count("id:banner-trailer")).toBe(0);
  // It is through, so it stays away until somebody asks.
  await wait(20_000);
  expect(asked()).toBe(1);
  await app.press("id:trailer-start");
  await wait(100);
  await says("from-0-moves");
});

test("only the title that stays gets its trailer", async () => {
  const { app, asked, opacity, wait } = await banner();
  await wait(4500);
  await app.press("id:time-1");
  for (let i = 0; i < 4; i++) {
    await app.press("id:next");
    await app.press("id:time-20");
    await wait(700);
  }
  expect(app.count("id:banner-trailer")).toBe(0);
  expect(app.count("id:trailer-sound")).toBe(0);
  expect(asked()).toBe(1);
  await wait(4500);
  expect(asked()).toBe(2);
  // Its own first picture shows it, not the one of the title before.
  expect(opacity()).toBe(0);
  await app.press("id:time-1");
  expect(opacity()).toBe(1);
});

test("a trailer that fails gets one more try, and then the picture stays", async () => {
  const refused = await banner(1);
  await refused.wait(4500);
  expect(refused.app.count("id:banner-trailer")).toBe(0);
  await refused.wait(4500);
  expect(refused.asked()).toBe(2);
  await refused.says("from-0-moves");
  await refused.app.press("id:time-1");
  await refused.app.press("id:time-20");
  // It breaks later: that was the last try.
  await refused.app.press("id:fail");
  await refused.wait(30_000);
  expect(refused.asked()).toBe(2);
  expect(refused.app.count("id:banner-trailer")).toBe(0);

  // No picture comes at all, twice.
  const { app, asked, wait } = await banner();
  await wait(60_000);
  expect(asked()).toBe(2);
  expect(app.count("id:banner-trailer")).toBe(0);
});

test("music that starts silences the trailer", async () => {
  const { app, wait } = await banner();
  await wait(4500);
  await app.press("id:time-1");
  await app.press("id:trailer-sound");
  await app.waitFor("label:Turn the trailer's sound off");
  await app.press("id:music");
  await app.waitFor("label:Turn the trailer's sound on");
  expect(app.count("id:banner-trailer")).toBe(1);
});
