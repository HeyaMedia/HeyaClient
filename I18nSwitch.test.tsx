// The language saved on this device shows from the first page on.
import { expect, open, test } from "nsh/test";
import { network, serverState, signedInStorage } from "./fixtures/server";
import { openArea } from "./testing/settings";

const viewport = { width: 1360, height: 980, platform: "macos" } as const;

async function hardware(language?: string) {
  const app = await open("./App.tsx", {
    ...viewport,
    network: network(serverState()),
    storage: { ...signedInStorage, ...(language ? { "heya.language": language } : {}) },
  });
  await app.waitFor("id:settings");
  await app.press("id:settings");
  await openArea(app, "Hardware");
  await app.waitFor("id:device-table");
  return app.texts();
}

test("a saved language shows with its own number marks, and a forgotten text stands out", async () => {
  const texts = await hardware("pseudo");
  expect(texts.some((line) => line.startsWith("[!!! Pröčéššör öñlý"))).toBe(true);
  expect(texts.includes("Processor only")).toBe(false);
  expect((await hardware("de")).some((line) => line.startsWith("1.180"))).toBe(true);
});

test("without a choice the client is English", async () => {
  const texts = await hardware();
  expect(texts.includes("Processor only")).toBe(true);
  expect(texts.includes("1,180 ms")).toBe(true);
});
