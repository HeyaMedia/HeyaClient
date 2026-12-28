import { expect, open, test } from "nsh/test";
import { origin, signedInStorage } from "../fixtures/server";

const route = "PUT " + origin + "/v1/players/nearby";
const look = async (status: number) => {
  const app = await open("./support/nearby.tsx", {
    width: 400,
    height: 300,
    storage: signedInStorage,
    network: { [route]: { status, body: status === 204 ? undefined : { code: "not_found" } } },
  });
  const sent = () => app.requests().filter((r) => r.method === "PUT");
  await app.press("id:look");
  await app.waitUntil(() => sent().length === 1);
  await app.wait(100);
  // The same devices again are no news, and an older server is asked once.
  await app.press("id:look");
  await app.wait(200);
  expect(sent().length).toBe(1);
  return sent()[0];
};

test("devices that the app finds are told to the server once", async () => {
  const body = JSON.parse(String((await look(204)).body));
  expect(body.server).toBe(origin);
  expect(
    body.devices.map((
      d: { key: string; kind: string; video: boolean },
    ) => [d.key, d.kind, d.video]),
  )
    .toEqual([["Den", "cast", true], ["Kitchen", "airplay", false], ["Hallway", "airplay", true]]);
});

test("an older server without the route is left alone", async () => {
  await look(404);
});

test("without a look the server still hears from the app, and tells of typed devices", async () => {
  const app = await open("./support/nearby.tsx", {
    width: 400,
    height: 300,
    storage: signedInStorage,
    network: { [route]: { status: 204 } },
  });
  await app.press("id:report");
  await app.waitUntil(() => app.requests().some((r) => r.method === "PUT"));
  const [first] = app.requests().filter((r) => r.method === "PUT");
  expect(JSON.parse(String(first.body)).devices).toEqual([]);
});

test("an open picker reports discoveries before the first search finishes", async () => {
  const app = await open("./support/nearby.tsx", {
    width: 400,
    height: 300,
    storage: signedInStorage,
    network: { [route]: { status: 204 } },
  });
  const snapshots = () =>
    app.requests().filter((r) => r.method === "PUT")
      .map((r) => JSON.parse(String(r.body)));
  await app.press("id:watch");
  await app.waitUntil(() => snapshots().length === 1);
  expect(snapshots()[0].devices.length).toBe(1);
  expect(snapshots()[0].check_known).toBe(undefined);
  expect(app.shows("First search finished")).toBe(false);
  await app.press("id:discovered");
  await app.waitFor("First search finished");
  expect(snapshots()[1].devices.length).toBe(2);
  expect(snapshots()[1].check_known).toBe(true);
  await app.press("id:stop-watch");
  await app.waitFor("Search closed");
});

test("an older server still receives discoveries without the remembered check", async () => {
  const app = await open("./support/nearby.tsx", {
    width: 400,
    height: 300,
    storage: signedInStorage,
    network: {
      [route]: (request) =>
        JSON.parse(String(request.body)).check_known
          ? { status: 422, body: { code: "invalid_input" } }
          : { status: 204 },
    },
  });
  const snapshots = () =>
    app.requests().filter((r) => r.method === "PUT")
      .map((r) => JSON.parse(String(r.body)));
  await app.press("id:watch");
  await app.waitUntil(() => snapshots().length === 1);
  await app.press("id:discovered");
  await app.waitFor("First search finished");
  expect(snapshots().map((report) => !!report.check_known)).toEqual([false, true, false]);
  expect(snapshots()[2].devices.length).toBe(2);
  await app.press("id:stop-watch");
});
