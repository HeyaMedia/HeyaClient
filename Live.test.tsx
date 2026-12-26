// An open page asks again only when something happened.
import { expect, open, test } from "nsh/test";
import { origin, signedInStorage } from "./fixtures/server";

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

test("an open page has no timer without work, and a job does not double the others", async () => {
  const said: string[] = [];
  const app = await open("./testing/LiveApp.tsx", {
    platform: "macos",
    clock: {},
    storage: signedInStorage,
    network: {
      ["GET " + origin + "/*"]: (r) =>
        /\/v1\/admin\/(discovery|storage)$/.test(new URL(r.url).pathname)
          ? { body: {} }
          : { status: 404, body: { code: "not_found" } },
      ["GET " + lines]: () => ({ body: said.join("\n") }),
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
  await app.waitFor("text:Panel loaded");
  await pass(5);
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
