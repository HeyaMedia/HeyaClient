import { expect, test } from "nsh/test";
import { oneMovie as account, openSignedIn } from "../fixtures/signedIn";

const viewport = { width: 1360, height: 980, platform: "macos" } as const;
const open = (catalog: ReturnType<typeof account>) => openSignedIn("../App.tsx", viewport, catalog);
const preview = "id:appearance-preview";
const action = "id:appearance-preview-action";

test("Appearance changes the preview's accent, page color, and card radius live", async () => {
  const app = await open(account());
  await app.press("id:settings");
  expect(app.viewStyle(action)?.backgroundColor).toBe("#c3aeffff");
  expect(app.viewStyle(preview)?.backgroundColor).toBe("#0d0e13ff");
  expect(app.viewStyle(preview)?.cornerRadii).toEqual([18, 18, 18, 18]);

  await app.press("id:accent-blue");
  expect(app.accessibility("id:accent-blue")?.checked).toBe("true");
  expect(app.viewStyle(action)?.backgroundColor).toBe("#8fc7ffff");
  expect(app.spanStyle(preview + " >> text:LIVE PREVIEW").color).toBe("#8fc7ffff");
  await app.press("id:surface-Midnight");
  expect(app.viewStyle(preview)?.backgroundColor).toBe("#000000ff");
  expect(app.spanStyle(preview + " >> text:Harbor Lights").color).toBe("#f9f8ffff");
  expect(app.accessibility("id:corners-Squircle")?.selected).toBe(true);
  await app.press("id:corners-Rounded");
  expect(app.accessibility("id:corners-Rounded")?.selected).toBe(true);
  expect(app.viewStyle(preview)?.cornerRadii).toEqual([14, 14, 14, 14]);
  await app.waitUntil(() => JSON.parse(app.storage()["heya.device"] ?? "{}").squircles === false);
  await app.press("id:corners-Square");
  expect(app.viewStyle(preview)?.cornerRadii).toEqual([4, 4, 4, 4]);
  expect(app.viewStyle(action)?.cornerRadii).toEqual([3, 3, 3, 3]);
  await app.press("id:reduce-motion");
  expect(app.accessibility("id:reduce-motion")?.checked).toBe("true");

  // A movie's page uses the same primary style after leaving Appearance.
  await app.press("id:tab-Home");
  await app.waitFor("text:Harbor Lights");
  await app.press("text:Harbor Lights");
  await app.waitFor("label:Play");
  expect(app.viewStyle("label:Play")?.backgroundColor).toBe("#8fc7ffff");
});

test("Appearance restores saved choices on launch and resets them from This device", async () => {
  const catalog = account();
  const app = await open(catalog);
  const saved = () => {
    const now = catalog.profile?.preferences ?? {};
    return [now.accent, now.surface, now.corners, now.motion];
  };
  await app.press("id:settings");
  await app.press("id:accent-rose");
  await app.press("id:surface-Dim");
  await app.press("id:corners-Square");
  await app.press("id:reduce-motion");
  await app.waitUntil(() => saved().join() === "rose,dim,square,reduced");
  app.dispose();

  const relaunched = await open(catalog);
  await relaunched.press("id:settings");
  await relaunched.waitUntil(() => relaunched.viewStyle(action)?.backgroundColor === "#ffb6d2ff");
  expect(relaunched.viewStyle(preview)?.backgroundColor).toBe("#22232aff");
  expect(relaunched.viewStyle(preview)?.cornerRadii).toEqual([4, 4, 4, 4]);
  expect(relaunched.accessibility("id:reduce-motion")?.checked).toBe("true");

  await relaunched.press("id:side-This device");
  await relaunched.press("id:reset-settings");
  await relaunched.press("id:reset-settings-confirm");
  await relaunched.press("id:side-Appearance");
  expect(relaunched.viewStyle(action)?.backgroundColor).toBe("#c3aeffff");
  expect(relaunched.viewStyle(preview)?.backgroundColor).toBe("#0d0e13ff");
  expect(relaunched.viewStyle(preview)?.cornerRadii).toEqual([18, 18, 18, 18]);
  expect(relaunched.accessibility("id:reduce-motion")?.checked).toBe("false");
  await relaunched.waitUntil(() => saved().join() === "violet,dark,rounded,system");
});

test("Appearance falls back for unknown saved values", async () => {
  const app = await open(account({
    accent: "magenta",
    surface: "bright",
    corners: "pill",
    reduceTransparency: "yes",
    motion: "always",
  }));
  await app.press("id:settings");
  expect(app.viewStyle(action)?.backgroundColor).toBe("#c3aeffff");
  expect(app.viewStyle(preview)?.backgroundColor).toBe("#0d0e13ff");
  expect(app.viewStyle(preview)?.cornerRadii).toEqual([18, 18, 18, 18]);
  expect(app.accessibility("id:transparency-50")?.selected).toBe(true);
  expect(app.accessibility("id:reduce-motion")?.checked).toBe("false");
  expect(app.accessibility("id:accent-violet")?.role).toBe("radio");
});

test("Transparency is kept on this device, and an account's older choice stays solid", async () => {
  const catalog = account({ reduceTransparency: true });
  const app = await open(catalog);
  await app.press("id:settings");
  await app.waitUntil(() => app.accessibility("id:transparency-0")?.selected === true);
  await app.press("id:transparency-50");
  expect(app.accessibility("id:transparency-0")?.selected).not.toBe(true);
  await app.waitUntil(() => JSON.parse(app.storage()["heya.device"] ?? "{}").transparency === 50);
  expect("transparency" in (catalog.profile?.preferences ?? {})).toBe(false);
});

test("The limits of the background push each other and stay on this device", async () => {
  const app = await open(account({}));
  await app.press("id:settings");
  const kept = () => JSON.parse(app.storage()["heya.device"] ?? "{}").backdrop;
  const darkest = () => Number(app.accessibility("id:backdrop-darkest")?.children[0]?.value);
  // Only sliders listen to this key, so the first one that moves the value has the focus.
  for (let i = 0; i < 90 && !darkest(); i++) {
    await app.keyboard.press("tab");
    await app.keyboard.press("pageup");
  }
  for (let i = 0; i < 12; i++) await app.keyboard.press("pageup");
  await app.waitUntil(() => kept()?.darkest === 100);
  expect(kept().lightest).toBe(100);
  await app.press("id:backdrop-lightest-reset");
  await app.waitUntil(() => kept()?.lightest === 30);
  expect(kept().darkest).toBe(30);
  await app.press("id:surface-Light");
  expect(app.count("id:backdrop-lightest")).toBe(0);
});
