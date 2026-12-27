// An open page asks again only when something happened.
import { expect, open, test } from "nsh/test";
import { canBeSent } from "../api/live";
import { reviewQueue } from "../fixtures/matching";
import { origin, signedInStorage } from "../fixtures/server";

const lines = "http://socket.test/lines";
const job = {
  id: "44444444-4444-4444-8444-444444444444",
  kind: "scan",
  category: "scan",
  state: "running",
  library_id: null,
  started_at: "2026-12-26T10:00:00Z",
  finished_at: null,
  counts: null,
};

async function launch() {
  const said: string[] = [];
  let answers = 0;
  let upkeep = "resting";
  let reading = true;
  const review = reviewQueue(3, 0, 0);
  const app = await open("./support/LiveApp.tsx", {
    platform: "macos",
    clock: {},
    storage: signedInStorage,
    network: {
      ["GET " + origin + "/*"]: (r) =>
        r.url.endsWith("/v1/admin/database")
          ? { body: { kind: upkeep } }
          : new URL(r.url).pathname === "/v1/admin/libraries/a-1/review"
          ? {
            body: (({ rows, ...page }) => ({
              ...page,
              rows: rows.map((row) => ({ ...row, candidates_pending: reading })),
            }))(review.page(new URL(r.url))),
          }
          : r.url.endsWith("/v1/admin/sonic")
          ? { body: { kind: "answer " + ++answers } }
          : /\/v1\/admin\/(discovery|storage|queues)$/.test(new URL(r.url).pathname)
          ? { body: {} }
          : { status: 404, body: { code: "not_found" } },
      ["GET " + lines]: () => ({ body: said.join("\n") }),
      ["POST " + lines]: { status: 204 },
    },
  });
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) await app.clock!.runFor(1000);
  };
  const say = async (line: object | string) => {
    said.push(typeof line === "string" ? line : JSON.stringify(line));
    await pass(2);
  };
  const asked = (name: string) =>
    app.requests().filter((r) => r.url.endsWith("/v1/admin/" + name)).length;
  const during = async (seconds: number) => {
    const before = [asked("discovery"), asked("storage")];
    await pass(seconds);
    return [asked("discovery") - before[0], asked("storage") - before[1]];
  };
  const looks = () =>
    app.requests().filter((r) => r.method === "POST").map((r) => JSON.parse(r.body!));
  await app.waitFor("text:Panel loaded");
  await pass(5);
  return {
    app,
    pass,
    say,
    asked,
    during,
    looks,
    setUpkeep: (kind: string) => (upkeep = kind),
    allRead: () => (reading = false),
  };
}

test("an open page has no timer without work, and a job does not double the others", async () => {
  const { app, pass, say, asked, during } = await launch();
  expect(await during(120)).toEqual([0, 0]);

  // Work: the server tells of it every two seconds. Only its own panel reads, at its own pace.
  await say({ type: "activity", active: [job], recent: [] });
  const before = [asked("discovery"), asked("storage")];
  for (let i = 0; i < 10; i++) {
    await say({ type: "activity", active: [{ ...job, detail: "Season " + i }], recent: [] });
  }
  expect(asked("discovery")).toBe(before[0]);
  expect(asked("storage") - before[1]).toBeLessThan(6);
  // The last state is read once when the work ends.
  await say({ type: "activity", active: [], recent: [] });
  await pass(5);
  expect(await during(60)).toEqual([0, 0]);

  // Without the connection nobody tells of anything, so the page asks now and then.
  const closed = asked("discovery");
  await say("close");
  await pass(70);
  expect(asked("discovery") - closed).toBeGreaterThan(0);

  await app.press("id:toggle");
  expect(await during(60)).toEqual([0, 0]);
});

test("the server sends what an open page shows, and says what somebody wrote", async () => {
  const { app, pass, say, asked, during, looks } = await launch();
  await say({ type: "resync", reason: "connected", tells: ["look", "changed"] });
  const queues = "/v1/admin/queues";
  expect(looks()).toEqual([{ type: "look", at: [queues] }]);
  await say({ type: "activity", active: [job], recent: [] });
  const before = asked("queues");
  await say({ type: "state", of: queues, status: 200, value: { kind: "sent" } });
  await app.waitFor("text:Queues sent");
  await pass(60);
  expect(asked("queues")).toBe(before);

  // Another administrator changed the setting: one read. A write elsewhere: none.
  const discovery = asked("discovery");
  await say({ type: "changed", of: ["/v1/admin/discovery"] });
  await say({ type: "changed", of: ["/v1/admin/users"] });
  expect(asked("discovery")).toBe(discovery + 1);

  // The account may no longer see it: the page asks by itself and learns why.
  await say({ type: "state", of: queues, status: 403 });
  expect(looks().at(-1)).toEqual({ type: "look", at: [] });
  expect(asked("queues")).toBe(before + 1);

  await app.press("id:toggle");
  expect(await during(60)).toEqual([0, 0]);
});

test("a closed page is no longer looked at, and a lost connection asks again", async () => {
  const { app, pass, say, asked, looks } = await launch();
  await say({ type: "resync", reason: "connected", tells: ["look"] });
  const before = asked("queues");
  await say({ type: "activity", active: [job], recent: [] });
  await say("close");
  await pass(8);
  expect(asked("queues")).toBeGreaterThan(before);
  await say({ type: "resync", reason: "connected", tells: ["look"] });
  expect(looks().filter((one) => one.at.length)).toHaveLength(2);
  await app.press("id:toggle");
  await pass(1);
  expect(looks().at(-1)).toEqual({ type: "look", at: [] });
  // The next visit looks at once, so the server sends what changed meanwhile.
  const read = asked("queues");
  await app.press("id:toggle");
  await pass(1);
  expect(looks().at(-1)?.at).toHaveLength(1);
  expect(asked("queues")).toBe(read);
});

test("a scan that changes many titles does not make the app read everything each time", async () => {
  const { say, pass, asked } = await launch();
  const before = asked("discovery");
  for (let i = 0; i < 25; i++) await say({ type: "resync", reason: "gap" });
  expect(asked("discovery") - before).toBeGreaterThanOrEqual(1);
  expect(asked("discovery") - before).toBeLessThanOrEqual(3);
  await pass(35);
  // Only titles were missed: a setting is not one of them.
  const rested = asked("discovery");
  for (let i = 0; i < 20; i++) await say({ type: "resync", reason: "gap", only: ["catalog"] });
  expect(asked("discovery")).toBe(rested);
});

test("the app asks the server to send only what it can send", () => {
  const sent =
    "work scans?active=true runs?limit=50 jobs?state=running overview hardware video-cache sessions " +
    "logs?limit=9 logs/summary?level=warn libraries libraries/a-1/missing " +
    "libraries/a-1/missing/held?limit=20 libraries/a-1/unread " +
    "database database/indexes discovery libraries/a-1/review/fix";
  for (const path of sent.split(" ")) {
    expect([path, canBeSent("/v1/admin/" + path)]).toEqual([path, true]);
  }
  const read =
    "jobs/7 libraries/a-1 libraries/a-1/files libraries/a-1/missing/other sessions/s-1 " +
    "logs/verbosity storage users";
  for (const path of read.split(" ")) {
    expect([path, canBeSent("/v1/admin/" + path)]).toEqual([path, false]);
  }
});

test("parts that read the same share one request, and a second visit starts with the answer", async () => {
  const { app, pass, say, asked } = await launch();
  await app.press("id:twice");
  await app.waitFor("text:1 answer 1, 2 answer 1");
  expect(asked("sonic")).toBe(1);

  // Soon again: the answer is there, and nobody asks.
  await app.press("id:twice");
  await app.press("id:twice");
  expect(app.shows("text:1 answer 1, 2 answer 1")).toBe(true);
  expect(asked("sonic")).toBe(1);

  // Later nobody told of a change, but nobody promised to tell either: one request behind it.
  await app.press("id:twice");
  await pass(40);
  await app.press("id:twice");
  await app.waitFor("text:1 answer 2, 2 answer 2");
  expect(asked("sonic")).toBe(2);

  // Somebody wrote to it while the page was closed.
  await app.press("id:twice");
  await say({ type: "changed", of: ["/v1/admin/sonic"] });
  expect(asked("sonic")).toBe(2);
  await app.press("id:twice");
  await app.waitFor("text:1 answer 3, 2 answer 3");
  expect(asked("sonic")).toBe(3);
});

test("with a server that tells of changes, an answer does not get old by the clock", async () => {
  const { app, pass, say, asked } = await launch();
  await say({ type: "resync", reason: "connected", tells: ["look", "changed"] });
  await app.press("id:twice");
  await pass(5);
  const before = asked("sonic");
  await app.press("id:twice");
  await pass(45);
  await app.press("id:twice");
  await pass(5);
  expect(asked("sonic")).toBe(before);
  // Another setting can show on this page too, so the next visit asks.
  await app.press("id:twice");
  await say({ type: "changed", of: ["/v1/admin/libraries"] });
  await app.press("id:twice");
  await pass(5);
  expect(asked("sonic")).toBe(before + 1);
});

test("what may have changed unheard is read again once", async () => {
  const { app, pass, say, asked } = await launch();
  await say({ type: "resync", reason: "connected", tells: ["look", "changed"] });
  await app.press("id:twice");
  await pass(5);
  const once = async (name: string, happens: () => Promise<unknown>) => {
    const before = asked("sonic");
    await happens();
    await pass(8);
    expect([name, asked("sonic") - before]).toEqual([name, 1]);
  };
  await once("resync", () => say({ type: "resync", reason: "behind", tells: ["look", "changed"] }));
  await once("background", async () => {
    await app.setLifecycle("background");
    await pass(60);
    await app.setLifecycle("active");
  });
  // The connection comes back by itself a moment after it was lost.
  await once("connection", () => say("close"));
});

test("a new connection reads only what its marks say has changed", async () => {
  const { app, pass, say, asked } = await launch();
  const tells = ["look", "changed", "marks"];
  const marks = { catalog: "7", profile: "3", own: "1", admin: "5", jobs: "9" };
  const connected = (now: object) =>
    say("connect:" + JSON.stringify({ type: "resync", reason: "connected", tells, marks: now }));
  await connected(marks);
  await say("close");
  await pass(8);
  await app.press("id:twice");
  await pass(5);
  const during = async (happens: () => Promise<unknown>) => {
    const before = asked("sonic");
    await happens();
    await pass(10);
    return asked("sonic") - before;
  };
  const away = async () => {
    await app.setLifecycle("background");
    await pass(60);
    await app.setLifecycle("active");
  };
  const titles = () => app.texts().find((line) => line.startsWith("Titles read again"));
  const quiet = titles();
  expect(await during(() => say("close"))).toBe(0);
  expect(await during(away)).toBe(0);
  // Heard while connected, so the next connection has nothing new.
  await say({ type: "marks", marks: { ...marks, admin: "6" } });
  await connected({ ...marks, admin: "6" });
  expect(await during(() => say("close"))).toBe(0);
  await connected({ ...marks, admin: "8" });
  expect(await during(away)).toBe(1);
  expect(titles()).toBe(quiet);
  // Another device played something: Home shows progress, the settings of the server do not.
  await connected({ ...marks, admin: "8", profile: "4" });
  await during(away);
  expect(titles()).not.toBe(quiet);
  // A server without marks says nothing about it.
  await say("connect:" + JSON.stringify({ type: "resync", reason: "connected", tells }));
  expect(await during(() => say("close"))).toBe(1);
});

test("the progress of running work is sent, and nobody looks while it rests", async () => {
  const { app, pass, say, asked, looks, setUpkeep } = await launch();
  const database = "/v1/admin/database";
  const looked = () => !!looks().filter((one) => one.type === "look").at(-1)?.at.includes(database);
  await say({ type: "resync", reason: "connected", tells: ["look", "changed"] });
  await app.press("id:upkeep");
  await app.waitFor("text:Upkeep resting");
  await pass(10);
  expect(looked()).toBe(false);
  expect(asked("database")).toBe(1);
  // Somebody starts it: the next read finds work, and from there on the server sends.
  setUpkeep("running");
  await say({ type: "changed", of: [database] });
  await app.waitFor("text:Upkeep running");
  await pass(2);
  expect(looked()).toBe(true);
  const read = asked("database");
  await pass(20);
  expect(asked("database")).toBe(read);
  setUpkeep("done");
  await say({ type: "state", of: database, status: 200, value: { kind: "done" } });
  await app.waitFor("text:Upkeep done");
  await pass(5);
  expect(looked()).toBe(false);
  // One last read when the work ended, and then rest.
  const last = asked("database");
  expect(last - read).toBeLessThanOrEqual(1);
  await pass(20);
  expect(asked("database")).toBe(last);
});

test("matches that are still read are asked for once the server has them", async () => {
  const { app, pass, say, allRead } = await launch();
  const pages = () =>
    app.requests().filter((r) => new URL(r.url).pathname === "/v1/admin/libraries/a-1/review")
      .length;
  const tells = ["look", "changed", "changed_own"];
  const review = "/v1/admin/libraries/a-1/review";
  await say({ type: "resync", reason: "connected", tells });
  await app.press("id:review");
  await pass(3);
  const first = pages();
  expect(first).toBeGreaterThan(0);
  await pass(10);
  expect(pages()).toBe(first);
  // Another library says nothing here, and three items that end together are one read.
  await say({ type: "changed", of: ["/v1/admin/libraries/b-2/review"] });
  expect(pages()).toBe(first);
  allRead();
  for (let i = 0; i < 3; i++) await say({ type: "changed", of: [review] });
  await pass(5);
  const after = pages();
  expect(after).toBeGreaterThan(first);
  expect(after - first).toBeLessThanOrEqual(2);
  // Everything is there, so nobody asks again.
  await say({ type: "changed", of: [review] });
  await pass(30);
  expect(pages()).toBe(after);
});

test("an older server is asked a few times for matches that are still read", async () => {
  const { app, pass, say } = await launch();
  const pages = () =>
    app.requests().filter((r) => new URL(r.url).pathname === "/v1/admin/libraries/a-1/review")
      .length;
  await say({ type: "resync", reason: "connected", tells: ["look", "changed"] });
  await app.press("id:review");
  await pass(3);
  const first = pages();
  await pass(30);
  expect(pages() - first).toBeGreaterThanOrEqual(4);
  const last = pages();
  await pass(30);
  expect(pages()).toBe(last);
});
