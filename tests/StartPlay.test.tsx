import { expect, open, type StubResponse, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { playAnswer } from "./support/music";

// What somebody sees between Play and the first sound, from a server that takes its time.

const opening = "/v1/play/audio";
const item = (id: string, kind: string, title: string, extra: Partial<ServerItem> = {}) =>
  ({ id, kind, title, library_id: "records", children: 0, ...extra }) as ServerItem;
const song = (id: string, number: number, title: string) =>
  item(id, "track", title, {
    parent_id: "album",
    number,
    duration_ms: 240_000,
    files: [{ id: id + "-file" }] as ServerItem["files"],
  });

/** Songs from a server that answers a start after `wait`, or never. */
async function songs(options: { wait?: number; reduced?: boolean } = {}) {
  const played: string[] = [];
  const server = { wait: options.wait ?? 0 };
  const catalog: Catalog = {
    libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
    items: [
      item("artist", "artist", "The Band", { children: 1 }),
      item("album", "album", "The Album", { parent_id: "artist", children: 3 }),
      song("first", 1, "First"),
      song("second", 2, "Second"),
      song("third", 3, "Third"),
    ],
  };
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    clock: {},
    reducedMotion: options.reduced,
    modules: {
      "heya-native": {
        "Audio.available": true,
        "Audio.play": (track: { path: string }) => {
          played.push(/files\/(\w+)-file/.exec(track.path)![1]);
        },
      },
    },
    network: browseNetwork(catalog, (r): StubResponse | undefined => {
      const answer = playAnswer(catalog, r) as StubResponse | undefined;
      return new URL(r.url).pathname === opening && answer
        ? { ...answer, delay: server.wait }
        : answer;
    }),
  });
  await app.press("id:tab-Music");
  await app.press("id:side-Songs");
  await app.waitFor("id:track-artist/album/first");
  const starts = () =>
    app.requests().filter((r) =>
      new URL(r.url).pathname === opening && !/preload":true/.test(r.body ?? "")
    );
  return { app, played, server, starts };
}
const row = (id: string) => "id:track-artist/album/" + id;

test("the pressed song shows a ring for 20 seconds, and the bar comes with the song", async () => {
  const { app, played, starts } = await songs({ wait: 20_000 });
  await app.press(row("first"));
  await app.waitFor("id:start-ring");
  expect(app.accessibility(row("first"))?.label).toBe("Starting First. Press again to cancel.");
  await app.waitUntil(() => starts().length === 1);
  await app.clock!.runFor(17_000);
  expect(app.shows("id:start-ring")).toBe(true);
  expect(app.shows("text:Nothing playing")).toBe(true);
  expect(app.shows("id:start-notice") && app.shows("id:start-panel")).toBe(false);
  await app.clock!.runFor(4_000);
  await app.waitFor("text:Nothing playing", { state: "gone" });
  expect(played).toEqual(["first"]);
  expect(app.shows("id:start-ring")).toBe(false);
});

test("a second press takes the start back, and asks for nothing", async () => {
  const { app, played, starts } = await songs({ wait: 20_000 });
  await app.press(row("first"));
  await app.waitUntil(() => starts().length === 1);
  await app.press(row("first"));
  await app.waitFor("id:start-ring", { state: "gone" });
  await app.clock!.runFor(25_000);
  expect(starts()).toHaveLength(1);
  expect(played).toEqual([]);
  expect(app.shows("id:start-panel")).toBe(false);
});

test("another song takes over", async () => {
  const { app, played, starts, server } = await songs({ wait: 20_000 });
  await app.press(row("first"));
  await app.waitUntil(() => starts().length === 1);
  server.wait = 0;
  await app.press(row("second"));
  await app.waitUntil(() => played.length === 1);
  await app.clock!.runFor(25_000);
  expect(played).toEqual(["second"]);
});

test("what plays goes on until the next song is there, and a canceled one leaves it", async () => {
  const { app, played, server, starts } = await songs();
  await app.press(row("first"));
  await app.waitUntil(() => played.length === 1);
  server.wait = 20_000;
  await app.press(row("third"));
  await app.waitFor("id:start-ring");
  await app.waitUntil(() => starts().length === 2);
  await app.clock!.runFor(10_000);
  expect(played).toEqual(["first"]);
  await app.press(row("third"));
  await app.clock!.runFor(15_000);
  expect(played).toEqual(["first"]);
  expect(app.shows("text:Nothing playing")).toBe(false);
  // The same press again starts it.
  server.wait = 0;
  await app.press(row("third"));
  await app.waitUntil(() => played.length === 2);
  expect(played).toEqual(["first", "third"]);
});

test("a server that never answers ends in a popup with Try again", async () => {
  const { app, played, server, starts } = await songs({ wait: 10_000_000, reduced: true });
  await app.press(row("first"));
  await app.waitUntil(() => starts().length === 1);
  await app.clock!.runFor(80_000);
  expect(app.shows("id:start-ring")).toBe(true);
  await app.clock!.runFor(12_000);
  await app.waitFor("id:playback-retry");
  expect(app.shows("text:Could not play First. The server took too long to answer.")).toBe(true);
  expect(app.shows("id:start-ring")).toBe(false);
  server.wait = 0;
  await app.press("id:playback-retry");
  await app.waitUntil(() => played.length === 1);
  expect(played).toEqual(["first"]);
  expect(app.shows("id:playback-retry")).toBe(false);
});
