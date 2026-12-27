import { expect, open, test } from "nsh/test";
import { origin, signedInStorage } from "../fixtures/server";

test("the queue moves to the device that is picked, which takes over", async () => {
  const app = await open("../tests/support/devices.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
  });
  expect(app.shows("Plays here")).toBe(true);
  await app.press("id:devices");
  expect(app.accessibility("id:device-this")?.selected).toBe(true);
  await app.press("id:device-00000000-0000-4000-8000-000000000002");
  // This device keeps playing until the other one does.
  expect(app.shows("Plays here")).toBe(true);
  await app.press("id:other-plays");
  await app.waitFor("Silent here");
  expect(app.texts()).toContain("Playing on Living room");
});

test("a Chromecast stands among the devices and takes over once it plays", async () => {
  const app = await open("../tests/support/devices.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
  });
  await app.press("id:devices");
  expect(app.texts()).toContain("Den");
  expect(app.texts()).toContain("Not reachable");
  await app.press("id:device-00000000-0000-4000-8000-000000000008");
  await app.press("id:tv-connects");
  // It only loads its player, so the music goes on here.
  await app.wait(100);
  expect(app.shows("Plays here")).toBe(true);
  await app.press("id:tv-plays");
  await app.waitFor("Silent here");
  expect(app.texts()).toContain("Playing on Den");
});

test("a film goes to a television at its place, and not to a speaker", async () => {
  const tv = "00000000-0000-4000-8000-000000000008";
  const app = await open("../tests/support/devices.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
    storage: signedInStorage,
    network: { ["POST " + origin + "/v1/players/*"]: { status: 202 } },
  });
  const sent = () => app.requests().filter((r) => r.method === "POST");
  await app.press("id:film");
  await app.press("id:devices");
  await app.press("id:device-00000000-0000-4000-8000-000000000009");
  await app.wait(100);
  expect(sent().length).toBe(0);
  await app.press("id:devices");
  await app.press("id:device-" + tv);
  await app.waitUntil(() => sent().length === 1);
  expect(sent()[0].url).toBe(origin + "/v1/players/" + tv + "/commands");
  expect(JSON.parse(String(sent()[0].body))).toEqual({
    command: "open",
    item: "00000000-0000-4000-8000-000000000007",
    position_ms: 63_000,
  });
});
