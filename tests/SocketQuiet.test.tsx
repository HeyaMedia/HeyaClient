// With a web socket that tells what changed, the client asks only when it has a reason to.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";
import { household } from "./support/music";

const films = {
  libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
  items: [{ id: "a", kind: "movie", library_id: "l", title: "Alien", year: 1979 }],
} as unknown as Catalog;

async function launch(catalog = films) {
  const network = browseNetwork(catalog);
  const get = network["GET " + origin + "/*"];
  const lines: string[] = [];
  const revision = { content: "0", grants: "1" };
  const app = await open("./support/SocketApp.tsx", {
    width: 1360,
    height: 800,
    platform: "macos",
    clock: {},
    storage: signedInStorage,
    network: {
      ...network,
      "GET http://socket.test/lines": () => ({ body: lines.join("\n") }),
      ["GET " + origin + "/*"]: (r) => {
        const path = new URL(r.url).pathname;
        if (path === "/v1/browse/revision") return { body: revision };
        if (path === "/v1/profile/plays/months") return { body: { months: [], sources: [] } };
        const answer = get(r);
        return path === "/v1/browse"
          ? { ...answer, body: { ...answer.body as object, revision } }
          : answer;
      },
    },
  });
  const asked = (path: string) =>
    app.requests().filter((r) => new URL(r.url).pathname === path).length;
  const say = async (line: object | string) => {
    lines.push(typeof line === "string" ? line : JSON.stringify(line));
    await app.clock!.runFor(2000);
  };
  const profile = (sections: Record<string, number>) =>
    say({ type: "profile", sections, edit_revision: "1" });
  await app.waitFor("id:tab-Movies");
  return { app, asked, say, profile, revision };
}
const changes = "/v1/profile/changes";
const revisions = "/v1/browse/revision";

test("the client rests while the socket is open, and asks again without it", async () => {
  const { app, asked, say, profile } = await launch();
  await profile({ queue: 1, history: 1 });
  await app.clock!.runFor(35_000);
  const [feed, catalog] = [asked(changes), asked(revisions)];
  expect(catalog).toBe(1);
  await app.clock!.runFor(240_000);
  expect(asked(revisions)).toBe(catalog);
  expect(asked(changes) - feed).toBeLessThanOrEqual(5);

  // A page that opens after a long rest asks once.
  await app.clock!.runFor(60_000);
  await app.press("id:tab-Movies");
  await app.clock!.runFor(2000);
  expect(asked(revisions)).toBe(catalog + 1);
  await app.press("id:tab-Home");
  await app.clock!.runFor(2000);
  expect(asked(revisions)).toBe(catalog + 1);

  await say("close");
  await app.clock!.runFor(35_000);
  expect(asked(revisions)).toBeGreaterThan(catalog + 1);
});

test("a change of the queue is read at once, playback alone reads nothing", async () => {
  const { app, asked, profile } = await launch();
  await profile({ queue: 1, progress: 1, history: 1 });
  await app.clock!.runFor(5000);
  const before = asked(changes);
  await profile({ queue: 1, progress: 2, history: 2 });
  expect(asked(changes)).toBe(before);
  await profile({ queue: 2, progress: 2, history: 2 });
  expect(asked(changes)).toBe(before + 1);
});

test("an open History reads itself again when a play was recorded", async () => {
  const { app, asked, profile } = await launch();
  const plays = "/v1/profile/plays";
  await profile({ queue: 1, history: 1 });
  await app.press("id:settings");
  await app.press("id:side-History");
  await app.clock!.runFor(3000);
  const before = asked(plays);
  expect(before).toBeGreaterThan(0);
  await profile({ queue: 1, history: 2 });
  await app.waitUntil(() => asked(plays) === before + 1);
  // Another change leaves the page alone.
  await profile({ queue: 2, history: 2 });
  expect(asked(plays)).toBe(before + 1);
});

const film = "00000000-0000-4000-8000-000000000001";
const library = "00000000-0000-4000-8000-0000000000aa";
const watch = (kind: string, finished: boolean) => ({
  type: "watch",
  changes: [{
    id: film,
    library_id: library,
    kind,
    position: 1000,
    finished,
    continue_hidden: false,
  }],
  up_next: [],
});
const browse = "/v1/browse";

test("a playing song reads nothing, and Home waits for a film's place until it opens", async () => {
  const { app, asked, say } = await launch();
  const home = () =>
    app.requests().filter((r) => {
      const url = new URL(r.url);
      return url.pathname === browse && url.searchParams.get("view") === "home";
    }).length;
  await app.clock!.runFor(5000);
  const quiet = asked(browse);
  for (let i = 0; i < 4; i++) await say(watch("track", false));
  expect(asked(browse)).toBe(quiet);
  await app.press("id:tab-Movies");
  await app.clock!.runFor(3000);
  const before = home();
  for (let i = 0; i < 4; i++) await say(watch("movie", false));
  expect(home()).toBe(before);
  await app.press("id:tab-Home");
  await app.clock!.runFor(3000);
  const opened = home();
  expect(opened).toBeGreaterThan(before);
  // Nothing changed since, so another visit reads nothing.
  await app.press("id:tab-Movies");
  await app.press("id:tab-Home");
  await app.clock!.runFor(3000);
  expect(home()).toBe(opened);
});

test("other libraries leave the page, its place and the music alone", async () => {
  const { app, asked, say, revision } = await launch();
  await app.press("id:settings");
  await app.press("id:side-Playback");
  await app.waitFor("text:Crossfade");
  const before = asked(browse);
  revision.grants = "2";
  await say({ type: "resync", reason: "scope_changed" });
  await app.clock!.runFor(3000);
  expect(asked(browse)).toBeGreaterThan(before);
  expect(app.shows("Crossfade")).toBe(true);
  // The new rights count from now on: nothing is thrown away a second time.
  const settled = asked(browse);
  await say({ type: "resync", reason: "gap" });
  await app.clock!.runFor(3000);
  expect(app.shows("Crossfade")).toBe(true);
  expect(asked(browse) - settled).toBeLessThanOrEqual(2);
});

test("Music reads its automatic lists again only when something changed", async () => {
  const { app, say, profile } = await launch(household());
  const cards = () =>
    app.requests().filter((r) => new URL(r.url).searchParams.get("view") === "smart").length;
  const visit = async () => {
    await app.press("id:tab-Home");
    await app.clock!.runFor(1000);
    const before = cards();
    await app.press("id:tab-Music");
    await app.clock!.runFor(1000);
    return cards() - before;
  };
  await profile({ queue: 1, history: 1, reactions: 1 });
  expect(await visit()).toBe(3);
  expect(await visit()).toBe(0);
  // The place of a playing song is no change.
  await say(watch("track", false));
  await profile({ queue: 1, history: 1, reactions: 1, progress: 2 });
  expect(await visit()).toBe(0);
  await profile({ queue: 1, history: 2, reactions: 1 });
  expect(await visit()).toBe(3);
  expect(await visit()).toBe(0);
  await profile({ queue: 1, history: 2, reactions: 2 });
  expect(await visit()).toBe(3);
  // Without the connection nobody says what changed.
  await say("close");
  expect(await visit()).toBe(3);
});
