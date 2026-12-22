import { expect, open, test } from "nsh/test";
import { origin, signedInStorage, testToken } from "./fixtures/server";
import { browseNetwork } from "./fixtures/browse";

const desktop = { width: 1380, height: 900, platform: "macos" as const };
test("first launch offers server sign-in and a persistent offline library", async () => {
  const app = await open("./App.tsx", { ...desktop, network: {} });
  await app.waitFor("id:server-address");
  expect(app.shows("id:tab-Movies")).toBe(false);
  await app.press("id:use-local");
  expect(app.value("id:server-address")).toBe("http://127.0.0.1:3070");
  await app.press("id:use-sample");
  await app.waitFor("id:tab-Radio");
  expect(app.storage()["heya.mode"]).toBe("fixtures");
  expect(app.requests()).toEqual([]);
  const again = await open("./App.tsx", { ...desktop, storage: app.storage(), network: {} });
  await again.press("id:tab-Music");
  await again.press("id:side-Artists");
  await again.press("id:artist-ado");
  await again.press("id:album-ado-zanmu");
  await again.press("id:album-play");
  await again.press("id:settings");
  await again.press("id:side-Server");
  expect(again.shows("id:side-Dashboard")).toBe(false);
  await again.press("id:use-server");
  await again.waitFor("id:server-address");
  expect(again.shows("id:play-pause")).toBe(false);
  expect(again.enabled("id:back")).toBe(false);
  expect(again.storage()["heya.mode"]).toBe("server");
  expect(again.requests()).toEqual([]);
});

test("a server outage never reveals offline titles or plays a sample", async () => {
  const app = await open("./App.tsx", {
    ...desktop,
    storage: signedInStorage,
    network: { ["GET " + origin + "/*"]: { error: "offline" } },
  });
  await app.waitFor("id:tab-Music");
  await app.press("id:tab-Music");
  await app.waitUntil(() => app.texts().some((t) => t.includes("does not answer")));
  expect(app.shows("id:station-somafm-groove-salad")).toBe(false);
  expect(app.shows("id:artist-ado")).toBe(false);
  expect(app.shows("id:album-play")).toBe(false);
  expect(app.storage()["heya.token"]).toBe(testToken);
  await app.press("id:profile");
  expect(app.texts()).toContain("owner");
  expect(app.requests().every((r) => r.url.startsWith(origin + "/v1/"))).toBe(true);
});

test("fixtures never use an old connection even if the device has a saved token", async () => {
  const app = await open("./App.tsx", {
    ...desktop,
    storage: { ...signedInStorage, "heya.mode": "fixtures" },
    network: {},
  });
  await app.press("id:tab-TV");
  await app.press("id:tab-Music");
  await app.press("id:settings");
  await app.press("id:side-Server");
  expect(app.shows("id:connection")).toBe(false);
  expect(app.requests()).toEqual([]);
});

test("an empty account gets a usable Home screen without sample rows", async () => {
  const app = await open("./App.tsx", {
    ...desktop,
    storage: signedInStorage,
    network: browseNetwork({ libraries: [], items: [] }),
  });
  const homes = () => app.requests().filter((r) => r.url.includes("/v1/browse?view=home")).length;
  await app.waitUntil(() => app.texts().includes("No shared libraries"));
  expect(app.shows("id:hero-play")).toBe(false);
  await app.press("Refresh");
  await app.waitUntil(() => homes() === 2);
  expect(app.shows("id:tab-Movies")).toBe(true);
});
