// A television shows a code. Somebody looks at who asks, and then allows it.
import { expect, open, test } from "nsh/test";
import { network, origin, serverState, signedInStorage } from "../fixtures/server";

const code = "012345";

async function dialog(home: boolean | null) {
  const allowed: string[] = [];
  const looked: string[] = [];
  const base = network(serverState());
  const app = await open("../App.tsx", {
    width: 1360,
    height: 1000,
    platform: "macos",
    storage: signedInStorage,
    network: Object.fromEntries(
      Object.entries(base).map(([key, answer]) => [key, (r: Parameters<typeof answer>[0]) => {
        const at = new URL(r.url).pathname.split("/v1/devices/codes/")[1];
        if (!r.url.startsWith(origin) || at === undefined) return answer(r);
        if (at !== code || allowed.length) return { status: 404, body: { code: "not_found" } };
        if (r.method === "POST") {
          allowed.push(at);
          return { status: 204 };
        }
        looked.push(at);
        return {
          body: {
            code,
            app: "Wholphin",
            device: "Living Room",
            address: home === false ? "203.0.113.9" : "192.168.10.40",
            home,
            expires_at: new Date(Date.now() + 300_000).toISOString(),
          },
        };
      }]),
    ),
  });
  await app.press("id:settings");
  await app.press("id:side-Profile");
  await app.press("id:area-Devices");
  await app.waitFor("id:device-allow");
  await app.press("id:device-allow");
  await app.waitFor("id:allow-code");
  return { app, allowed, looked };
}

test("a code shows who asks, and only Allow signs the device in", async () => {
  const { app, allowed, looked } = await dialog(true);
  await app.type("id:allow-code", "999999");
  await app.waitFor("id:allow-error");
  expect(app.shows("id:allow-device")).toBe(false);

  await app.type("id:allow-code", "012 345");
  await app.waitFor("id:allow-device");
  expect(looked).toEqual([code]);
  expect(allowed).toEqual([]);
  for (const text of ["Living Room", "Wholphin", "192.168.10.40"]) {
    expect(app.texts()).toContain(text);
  }
  expect(app.shows("id:allow-away")).toBe(false);
  await app.press("id:allow-yes");
  await app.waitUntil(() => allowed.length === 1);
  await app.waitUntil(() => !app.shows("id:allow-code") && !app.shows("id:allow-device"));
  expect(app.texts()).toContain("Living Room is signed in within a few seconds.");
});

test("a device outside the home network is said to be outside, and Cancel allows nothing", async () => {
  const { app, allowed } = await dialog(false);
  await app.type("id:allow-code", code);
  await app.waitFor("id:allow-away");
  await app.press("id:allow-cancel");
  expect(allowed).toEqual([]);
});
