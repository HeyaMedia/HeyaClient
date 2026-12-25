import { expect, open, test } from "./fixtures/launch";

const viewport = { width: 1360, height: 980, platform: "macos" } as const;
const preview = "id:appearance-preview";
const action = "id:appearance-preview-action";

test("Appearance changes the preview's accent, page color, and card radius live", async () => {
  const app = await open("./App.tsx", viewport);
  await app.press("id:settings");
  expect(app.viewStyle(action)?.backgroundColor).toBe("#c3aeffff");
  expect(app.viewStyle(preview)?.backgroundColor).toBe("#0d0e13ff");
  expect(app.viewStyle(preview)?.cornerRadii).toEqual([14, 14, 14, 14]);

  await app.press("id:accent-blue");
  expect(app.accessibility("id:accent-blue")?.checked).toBe("true");
  expect(app.viewStyle(action)?.backgroundColor).toBe("#8fc7ffff");
  expect(app.spanStyle(preview + " >> text:LIVE PREVIEW").color).toBe("#8fc7ffff");
  await app.press("id:surface-Midnight");
  expect(app.viewStyle(preview)?.backgroundColor).toBe("#000000ff");
  expect(app.spanStyle(preview + " >> text:Dune: Part Two").color).toBe("#f9f8ffff");
  await app.press("id:corners-Square");
  expect(app.viewStyle(preview)?.cornerRadii).toEqual([4, 4, 4, 4]);
  expect(app.viewStyle(action)?.cornerRadii).toEqual([3, 3, 3, 3]);
  await app.press("id:reduce-motion");
  expect(app.accessibility("id:reduce-motion")?.checked).toBe("true");

  // Home uses the same primary style after leaving Appearance.
  await app.press("id:tab-Home");
  expect(app.viewStyle("id:hero-play")?.backgroundColor).toBe("#8fc7ffff");
  expect(app.viewStyle("id:hero-info")?.backgroundColor).toBe("#1c1e27da");
});

test("Appearance restores saved choices on launch and resets them from This device", async () => {
  const app = await open("./App.tsx", { ...viewport, clock: {} });
  await app.press("id:settings");
  await app.press("id:accent-rose");
  await app.press("id:surface-Dim");
  await app.press("id:corners-Square");
  await app.press("id:reduce-motion");
  await app.clock!.runFor(350);
  const storage = app.storage();
  const saved = JSON.parse(storage["heya.settings"]);
  expect([saved.accent, saved.surface, saved.corners, saved.motion])
    .toEqual([
      "rose",
      "dim",
      "square",
      "reduced",
    ]);
  app.dispose();

  const relaunched = await open("./App.tsx", { ...viewport, clock: {}, storage });
  await relaunched.press("id:settings");
  expect(relaunched.viewStyle(action)?.backgroundColor).toBe("#ffb6d2ff");
  expect(relaunched.viewStyle(preview)?.backgroundColor).toBe("#22232aff");
  expect(relaunched.viewStyle(preview)?.cornerRadii).toEqual([4, 4, 4, 4]);
  expect(relaunched.accessibility("id:reduce-motion")?.checked).toBe("true");

  await relaunched.press("id:side-This device");
  await relaunched.press("id:reset-settings");
  await relaunched.press("id:reset-settings-confirm");
  await relaunched.press("id:side-Appearance");
  expect(relaunched.viewStyle(action)?.backgroundColor).toBe("#c3aeffff");
  expect(relaunched.viewStyle(preview)?.backgroundColor).toBe("#0d0e13ff");
  expect(relaunched.viewStyle(preview)?.cornerRadii).toEqual([14, 14, 14, 14]);
  expect(relaunched.accessibility("id:reduce-motion")?.checked).toBe("false");
  await relaunched.clock!.runFor(350);
  const reset = JSON.parse(relaunched.storage()["heya.settings"]);
  expect([reset.accent, reset.surface, reset.corners, reset.motion])
    .toEqual([
      "violet",
      "dark",
      "rounded",
      "system",
    ]);
});

test("Appearance falls back for unknown saved values", async () => {
  const app = await open("./App.tsx", {
    ...viewport,
    storage: {
      "heya.settings": JSON.stringify({
        accent: "magenta",
        surface: "bright",
        corners: "pill",
        reduceTransparency: "yes",
        motion: "always",
      }),
    },
  });
  await app.press("id:settings");
  expect(app.viewStyle(action)?.backgroundColor).toBe("#c3aeffff");
  expect(app.viewStyle(preview)?.backgroundColor).toBe("#0d0e13ff");
  expect(app.viewStyle(preview)?.cornerRadii).toEqual([14, 14, 14, 14]);
  expect(app.accessibility("id:transparency-50")?.selected).toBe(true);
  expect(app.accessibility("id:reduce-motion")?.checked).toBe("false");
  expect(app.accessibility("id:accent-violet")?.role).toBe("radio");
});

test("Transparency is kept on this device, and an account's older choice stays solid", async () => {
  const app = await open("./App.tsx", {
    ...viewport,
    clock: {},
    storage: { "heya.settings": JSON.stringify({ reduceTransparency: true }) },
  });
  await app.press("id:settings");
  await app.waitUntil(() => app.accessibility("id:transparency-0")?.selected === true);
  await app.press("id:transparency-50");
  expect(app.accessibility("id:transparency-0")?.selected).not.toBe(true);
  await app.clock!.runFor(350);
  const storage = app.storage();
  expect(JSON.parse(storage["heya.device"]).transparency).toBe(50);
  expect("transparency" in JSON.parse(storage["heya.settings"])).toBe(false);
});
