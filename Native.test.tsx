import { expect, open, test } from "./fixtures/launch";
import { type AccessibilityNode, open as signedIn } from "nsh/test";
import { network, serverState, signedInStorage } from "./fixtures/server";

// Accessibility names, roles and keyboard-only routes, written to run both
// headless and on a real host (`nsh test --target macos`). The routes use
// Tab, Shift+Tab, Return and Escape only, after a pointer press at most to
// reach the page.
type App = Awaited<ReturnType<typeof open>>;
const wide = { width: 1360, height: 890, platform: "macos" as const };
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
// Tab stops on the fixture screens, counted from where each route starts.
// ⌘, and a side item chosen with Return focus the selected side item, so
// those routes are the same on every host. With nothing focused, as at
// launch or after a card opens a page, the first Tab lands on the page
// headless and on the top bar on the macOS host. The macOS counts follow the
// top bar, so recount them when it gains or loses a control.
type Route = { headless: number; macos: number };
const THIS_DEVICE = 2; // ⌘, (Appearance) › This device in the side list
const RESET = 12; // This device › the path, its three tabs, the groups of choices, notifications, Reset
const ACCOUNTS = 8; // ⌘, › Users in the side list
const CREATE_USER = 10; // Users › the six Server pages, the path (two), the tabs, Create account
const RESUME_CARD: Route = { headless: 13, macos: 24 }; // Home › the first Continue watching card
const TRACK_MORE: Route = { headless: 32, macos: 45 }; // Album › More actions for the first track
const PREVIOUS: Route = { headless: 10, macos: 21 }; // Home › Previous featured title
/** A real host draws the app; a headless run has no picture to take. */
const drawn = (app: App) => app.screenshot().then(() => true, () => false);
const route = async (app: App, r: Route) => tabs((await drawn(app)) ? r.macos : r.headless);

test("every control on the main screens has an accessible name", async () => {
  const app = await open("./App.tsx", wide);
  named(app, "Home");
  await app.keyboard.press("mod+,");
  named(app, "Settings");
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  named(app, "album and playbar");
  await app.press("id:open-now-playing");
  named(app, "now playing");
  await app.keyboard.press("escape");
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-blade-runner-2049");
  await app.press("id:hero-play");
  named(app, "video player");
  await app.press("id:captions");
  named(app, "subtitle menu");
});

test("every control in Administration has an accessible name", async () => {
  const app = await signedIn("./App.tsx", admin());
  await app.press("id:settings");
  for (
    const page of [
      "Dashboard",
      "Libraries",
      "Activity",
      "Metadata",
      "Music analysis",
      "Streaming",
      "Accounts",
      "Diagnostics",
      "Server",
      "Profile",
    ]
  ) {
    await app.press("id:side-" + page);
    await app.wait(300);
    named(app, page);
  }
});

test("modals are labeled dialogs, menus list named items, and toasts are status messages", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:settings");
  await app.press("id:side-This device");
  await app.waitFor("id:reset-settings");
  await app.press("id:reset-settings");
  await app.waitFor("id:reset-settings-confirm");
  expect(roles(app, "dialog").map((n) => n.label)).toEqual(["Reset settings"]);
  await app.keyboard.press("escape");
  expect(roles(app, "dialog")).toEqual([]);

  await app.press("id:tab-Home");
  await app.rightClick("id:resume-breaking-bad");
  expect(roles(app, "menu").length).toBe(1);
  expect(roles(app, "menuitem").map((n) => n.name)).toContain("Mark as watched");
  await app.press("id:action-Mark as watched");
  const status = roles(app, "status");
  expect(status.length).toBe(1);
  expect(status[0].name).toContain("Marked Breaking Bad as watched");
  // The toast area is a polite live region, so the status is read once.
  expect(app.accessibility("id:toasts")).toBeTruthy();

  const form = await signedIn("./App.tsx", admin());
  await form.press("id:settings");
  await form.press("id:side-Accounts");
  await form.waitFor("id:create-user");
  await form.press("id:create-user");
  await form.waitFor("id:new-username");
  expect(roles(form, "dialog").map((n) => n.label)).toEqual(["Create account"]);
});

test("keyboard only: Settings, This device, and Reset return the focus to the opener", async () => {
  const app = await open("./App.tsx", wide);
  await keys(app, "mod+,", ...tabs(THIS_DEVICE), "enter");
  expect(selected(app, "side-This device")).toBe(true);
  // A group of choices is one stop. The arrow keys choose inside it.
  const checked = (id: string) => app.accessibility("id:" + id)?.checked;
  await keys(app, ...tabs(5), "right");
  expect(checked("picture-limit-1080p")).toBe("true");
  await keys(app, "left");
  expect(checked("picture-limit-1080p")).toBe("false");
  await keys(app, ...tabs(RESET - 5), "enter");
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
  const app = await signedIn("./App.tsx", admin());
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
  const app = await open("./App.tsx", wide);
  await keys(app, "mod+,", ...tabs(THIS_DEVICE), "enter", "shift+tab", "enter");
  expect(selected(app, "side-Playback")).toBe(true);
  await keys(app, "tab", "enter");
  expect(selected(app, "side-This device")).toBe(true);
});

test("keyboard history returns to the Settings list and restores the section opener", async () => {
  const app = await open("./App.tsx", wide);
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
  const app = await open("./App.tsx", wide);
  await keys(app, "mod+,", "tab", "enter");
  expect(selected(app, "side-Playback")).toBe(true);
  // Music opens on Home. Tab through Search, Library and its fold button to Artists.
  await app.press("id:tab-Music");
  await keys(app, ...tabs(4), "enter");
  expect(selected(app, "tab-Music")).toBe(true);
  expect(selected(app, "side-Artists")).toBe(true);
});

// NSH opens a ContextMenu from the keyboard on the web and Linux only; the
// cards add Shift+F10 (and Ctrl+Return on macOS) themselves.
test("keyboard only: Shift+F10 opens a card's menu, and Escape closes only the menu", async () => {
  const app = await open("./App.tsx", wide);
  await keys(app, ...(await route(app, RESUME_CARD)), "shift+f10");
  expect(app.shows("id:action-Mark as watched")).toBe(true);
  await keys(app, "escape");
  expect(app.shows("id:action-Mark as watched")).toBe(false);
  expect(selected(app, "tab-Home")).toBe(true);
});

test("keyboard only: Escape returns the focus to the card whose menu it closed", async () => {
  const app = await open("./App.tsx", wide);
  await keys(app, ...(await route(app, RESUME_CARD)), "shift+f10", "escape", "shift+f10");
  expect(app.shows("id:action-Mark as watched")).toBe(true);
});

test("keyboard only: a track's More menu opens with Return and Escape returns to its button", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await keys(app, ...(await route(app, TRACK_MORE)), "enter");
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
    const app = await open("./App.tsx", { ...wide, platform });
    expect(app.texts()).not.toContain("Previous featured title");
    await keys(app, ...(await route(app, PREVIOUS)));
    expect(app.texts()).toContain("Previous featured title");
    await keys(app, "tab");
    await app.waitUntil(() => !app.texts().includes("Previous featured title"));
  });
}
