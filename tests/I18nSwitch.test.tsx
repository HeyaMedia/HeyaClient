// The language saved on this device shows from the first page on.
import { expect, open, test } from "nsh/test";
import { network, serverState, signedInStorage } from "../fixtures/server";
import { showLanguage } from "../i18n";
import { appMenu } from "../shell/menus";
import { openArea } from "./support/settings";

const viewport = { width: 1360, height: 980, platform: "macos" } as const;

async function hardware(language?: string) {
  const app = await open("../App.tsx", {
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

test("without a choice the client follows the device, and English is one press away", async () => {
  const app = await open("../App.tsx", {
    ...viewport,
    network: network(serverState()),
    storage: { ...signedInStorage },
    localeSettings: { languages: ["da-DK", "en-DK"] },
  });
  await app.waitFor("Forside");
  await app.press("id:settings");
  await openArea(app, "Appearance");
  await app.press("id:language-english");
  await app.waitFor("Home");
  expect(app.shows("id:language-english")).toBe(false);
});

test("on an English device the client is English", async () => {
  const texts = await hardware();
  expect(texts.includes("Processor only")).toBe(true);
  expect(texts.includes("1,180 ms")).toBe(true);
});

test("every entry of the menu bar follows the language, and English keeps the system's own names", async () => {
  type Entry = { label?: string; role?: string; submenu?: unknown[]; type?: string };
  const entries = (items: unknown[]): Entry[] =>
    (items.filter(Boolean) as Entry[]).flatMap((item) => [item, ...entries(item.submenu ?? [])]);
  const roles = () => entries(appMenu(null, false)).filter((item) => item.role);
  expect(roles().some((item) => item.role === "copy" && !item.label)).toBe(true);
  await showLanguage("pseudo");
  expect(roles().filter((item) => !item.label?.startsWith("[")).map((item) => item.role))
    .toEqual([]);
  await showLanguage("en");
});
