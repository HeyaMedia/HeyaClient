import { openArea } from "./support/settings";
import { type AccessibilityNode, expect, open as signedIn, test } from "nsh/test";
import { network, serverState, signedInStorage } from "../fixtures/server";
import { type App, household, openAlbum, openMusic, playAlbum } from "./support/music";

// Accessibility names, roles and keyboard-only routes, written to run both
// headless and on a real host (`nsh test --target macos`). The routes use
// Tab, Shift+Tab, Return and Escape only, after a pointer press at most to
// reach the page.
const wide = { width: 1360, height: 890, platform: "macos" as const };
const card = "id:movies-f10";
async function openHome(options: { platform?: "macos" | "windows" } = {}) {
  const app = await openMusic({ ...wide, ...options }, household());
  await app.waitFor(card);
  return app;
}
const admin = () => ({ ...wide, network: network(serverState()), storage: signedInStorage });
const interactive = new Set([
  "button",
  "link",
  "checkbox",
  "switch",
  "radio",
  "tab",
  "menuitem",
  "adjustable",
  "slider",
  "combobox",
  "textbox",
]);

function nodes(n: AccessibilityNode | null, out: AccessibilityNode[] = []) {
  if (!n) return out;
  out.push(n);
  for (const c of n.children) nodes(c, out);
  return out;
}
/** The interactive nodes a screen reader would read without a name. */
const unnamed = (app: App) =>
  nodes(app.accessibility()).filter((n) => n.role && interactive.has(n.role) && !n.name.trim());
const roles = (app: App, role: string) => nodes(app.accessibility()).filter((n) => n.role === role);
const named = (app: App, where: string) =>
  expect({ where, unnamed: unnamed(app).map((n) => n.role) }).toEqual({ where, unnamed: [] });
const selected = (app: App, id: string) => !!app.accessibility("id:" + id)?.selected;
async function keys(app: App, ...pressed: string[]) {
  for (const key of pressed) await app.keyboard.press(key);
}
const tabs = (n: number) => Array<string>(n).fill("tab");
// Tab stops in Settings, counted from the selected side item: ⌘, and a side
// item chosen with Return focus it, so these routes are the same on every host.
const THIS_DEVICE = 2; // ⌘, (Appearance) › This device in the side list
const PICTURE = 17; // This device › the eleven server pages, the edge of the side menu, the path, its three tabs, Automatic video quality
const RESET = 23; // This device › the same, then the other groups of choices, notifications, Reset
const ACCOUNTS = 6; // ⌘, › Users in the side list
const CREATE_USER = 12; // Users › the seven remaining server pages, the edge of the side menu, the path (two), the tabs, Create account
/** Tabs until `there`. What stands before a card changes too often to count. */
async function tabUntil(app: App, there: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 80; i++) {
    await app.keyboard.press("tab");
    if (await there()) return;
  }
  throw new Error("Tab never got there");
}
const cardMenu = (app: App) => async () => {
  await app.keyboard.press("shift+f10");
  return app.shows("id:action-Mark as watched");
};

test("every control on the main screens has an accessible name", async () => {
  const app = await openHome();
  named(app, "Home");
  await app.keyboard.press("mod+,");
  named(app, "Settings");
  await playAlbum(app);
  named(app, "album and playbar");
  await app.press("id:open-now-playing");
  named(app, "now playing");
  await app.keyboard.press("escape");
  await app.press("id:tab-Movies");
  await app.waitFor("id:side-Library");
  await app.press("id:side-Library");
  await app.waitFor("id:result-f1");
  named(app, "a library");
  await app.press("id:result-f1");
  await app.waitFor("id:hero-play");
  named(app, "a movie");
});

test("every control in Administration has an accessible name", async () => {
  const app = await signedIn("../App.tsx", admin());
  await app.press("id:settings");
  for (
    const page of [
      "Dashboard",
      "Libraries",
      "Clean up",
      "Activity",
      "Metadata",
      "Music analysis",
      "AI",
      "AI provider",
      "Conversions",
      "Hardware",
      "Trickplay",
      "Skip intro/credits",
      "Accounts",
      "Diagnostics",
      "Server",
      "Profile",
    ]
  ) {
    await openArea(app, page);
    await app.wait(300);
    named(app, page);
  }
});

test("modals are labeled dialogs, menus list named items, and toasts are status messages", async () => {
  const app = await openHome();
  await app.press("id:settings");
  await app.press("id:side-This device");
  await app.waitFor("id:reset-settings");
  await app.press("id:reset-settings");
  await app.waitFor("id:reset-settings-confirm");
  expect(roles(app, "dialog").map((n) => n.label)).toEqual(["Reset settings"]);
  await app.keyboard.press("escape");
  expect(roles(app, "dialog")).toEqual([]);

  await app.press("id:tab-Home");
  await app.rightClick(card);
  expect(roles(app, "menu").length).toBe(1);
  expect(roles(app, "menuitem").map((n) => n.name)).toContain("Mark as watched");
  await app.keyboard.press("escape");

  const toasts = await signedIn("../fixtures/overlays.tsx", wide);
  await toasts.press("id:notify");
  const status = roles(toasts, "status");
  expect(status.length).toBe(1);
  expect(status[0].name).toContain("Removed from queue");
  // The toast area is a polite live region, so the status is read once.
  expect(toasts.accessibility("id:toasts")).toBeTruthy();

  const form = await signedIn("../App.tsx", admin());
  await form.press("id:settings");
  await form.press("id:side-Accounts");
  await form.waitFor("id:create-user");
  await form.press("id:create-user");
  await form.waitFor("id:new-username");
  expect(roles(form, "dialog").map((n) => n.label)).toEqual(["Create account"]);
});

test("keyboard only: Settings, This device, and Reset return the focus to the opener", async () => {
  const app = await openHome();
  await keys(app, "mod+,", ...tabs(THIS_DEVICE), "enter");
  expect(selected(app, "side-This device")).toBe(true);
  // A group of choices is one stop. The arrow keys choose inside it.
  const checked = (id: string) => app.accessibility("id:" + id)?.checked;
  await keys(app, ...tabs(PICTURE), "right");
  expect(checked("picture-limit-1080p")).toBe("true");
  await keys(app, "left");
  expect(checked("picture-limit-1080p")).toBe("false");
  await keys(app, ...tabs(RESET - PICTURE), "enter");
  expect(app.shows("id:reset-settings-confirm")).toBe(true);
  // The primary action has the focus; Shift+Tab reaches Keep settings.
  await keys(app, "shift+tab", "enter");
  expect(app.shows("id:reset-settings-confirm")).toBe(false);
  // The focus is back on Reset: Return opens the modal again.
  await keys(app, "enter");
  expect(app.shows("id:reset-settings-confirm")).toBe(true);
  // Tab stays inside the modal: a full cycle comes back to the primary action.
  await keys(app, "tab", "tab", "tab", "escape");
  expect(app.shows("id:reset-settings-confirm")).toBe(false);
  expect(selected(app, "side-This device")).toBe(true);
  await keys(app, "enter");
  expect(app.shows("id:reset-settings-confirm")).toBe(true);
  await keys(app, "escape", "escape");
  expect(app.shows("id:reset-settings")).toBe(false);
});

test("keyboard only: an admin form asks before Escape discards it and returns the focus", async () => {
  const app = await signedIn("../App.tsx", admin());
  await keys(app, "mod+,", ...tabs(ACCOUNTS), "enter");
  expect(selected(app, "side-Accounts")).toBe(true);
  await app.waitFor("id:create-user");
  await keys(app, ...tabs(CREATE_USER), "enter");
  await app.waitFor("id:new-username");
  await app.wait(50);
  await keys(app, "r", "escape");
  expect(app.shows("id:discard-changes")).toBe(true);
  // Keep editing has the focus; Escape keeps editing as well.
  await keys(app, "escape");
  expect(app.shows("id:discard-changes")).toBe(false);
  expect(app.value("id:new-username")).toBe("r");
  await keys(app, "escape", "tab", "enter");
  expect(app.shows("id:new-username")).toBe(false);
  await keys(app, "enter");
  await app.waitFor("id:new-username");
  expect(app.value("id:new-username")).toBe("");
});

// The chosen page mounts a new side list; its selected item takes the focus.
test("keyboard only: choosing a Settings page with Return keeps the focus in the side list", async () => {
  const app = await openHome();
  await keys(app, "mod+,", ...tabs(THIS_DEVICE), "enter", "shift+tab", "enter");
  expect(selected(app, "side-Playback")).toBe(true);
  await keys(app, "tab", "enter");
  expect(selected(app, "side-This device")).toBe(true);
});

test("keyboard history returns to the Settings list and restores the section opener", async () => {
  const app = await openHome();
  await keys(app, "mod+,", "tab", "enter");
  expect(selected(app, "side-Playback")).toBe(true);
  await keys(app, "alt+left");
  expect(selected(app, "side-Appearance")).toBe(true);
  await keys(app, "enter");
  expect(selected(app, "side-Playback")).toBe(true);
  await keys(app, "alt+left", "alt+right");
  expect(selected(app, "side-Playback")).toBe(true);
});

// ⌘, and a pointer press on a section move the focus into the page, not
// to the window's start: Tab continues from the selected side item.
test("keyboard only: Settings and the bar's sections put the focus in the page", async () => {
  const app = await openHome();
  await keys(app, "mod+,", "tab", "enter");
  expect(selected(app, "side-Playback")).toBe(true);
  // Music opens on Home. Tab through Library and its fold button to Artists.
  await app.press("id:tab-Music");
  await keys(app, ...tabs(3), "enter");
  expect(selected(app, "tab-Music")).toBe(true);
  expect(selected(app, "side-Artists")).toBe(true);
});

// NSH opens a ContextMenu from the keyboard on the web and Linux only; the
// cards add Shift+F10 (and Ctrl+Return on macOS) themselves.
test("keyboard only: Shift+F10 opens a card's menu, and Escape closes only the menu", async () => {
  const app = await openHome();
  await tabUntil(app, cardMenu(app));
  expect(app.shows("id:action-Mark as watched")).toBe(true);
  await keys(app, "escape");
  expect(app.shows("id:action-Mark as watched")).toBe(false);
  expect(selected(app, "tab-Home")).toBe(true);
});

test("keyboard only: Escape returns the focus to the card whose menu it closed", async () => {
  const app = await openHome();
  await tabUntil(app, cardMenu(app));
  await keys(app, "escape", "shift+f10");
  expect(app.shows("id:action-Mark as watched")).toBe(true);
});

test("a track's More menu returns the focus to its button, and Return opens it again", async () => {
  const app = await openHome();
  await openAlbum(app);
  await tabUntil(app, async () => {
    await app.keyboard.press("shift+f10");
    return app.shows("id:action-Play next");
  });
  // From the first song's row, past its heart, to its More button.
  await keys(app, "escape", "tab", "tab", "enter");
  expect(app.shows("id:action-Play next")).toBe(true);
  await keys(app, "escape");
  expect(app.shows("id:action-Play next")).toBe(false);
  expect(app.shows("id:album-play")).toBe(true);
  await keys(app, "enter");
  expect(app.shows("id:action-Play next")).toBe(true);
  await keys(app, "escape");
});

// NSH's tooltips follow the keyboard focus except on macOS, where they follow
// only the pointer. An icon button opens its own on keyboard focus.
for (const platform of ["macos", "windows"] as const) {
  test(`Tab focus on an icon button shows its name as a tooltip (${platform})`, async () => {
    const app = await openHome({ platform });
    const shown = () => app.texts().filter((text) => text === "Search").length;
    const before = shown();
    await tabUntil(app, async () => {
      await app.wait(20);
      return shown() > before;
    });
    await keys(app, "tab");
    await app.waitUntil(() => shown() === before);
  });
}
