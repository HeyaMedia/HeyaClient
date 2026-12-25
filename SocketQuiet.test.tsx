// With a web socket that tells what changed, the client asks only when it has a reason to.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { origin, signedInStorage } from "./fixtures/server";

async function launch() {
  const catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [{ id: "a", kind: "movie", library_id: "l", title: "Alien", year: 1979 }],
  } as unknown as Catalog;
  const network = browseNetwork(catalog);
  const get = network["GET " + origin + "/*"];
  const lines: string[] = [];
  const revision = { content: "0", grants: "1" };
  const app = await open("./testing/SocketApp.tsx", {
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
  return { app, asked, say, profile };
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
