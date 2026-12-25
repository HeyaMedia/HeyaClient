import { expect, open, test } from "./fixtures/launch";
import type { AccessibilityNode, LayoutTreeNode } from "nsh/test";
import { nearest } from "./shell/focus";

// The platform shell: the application menu, the phone, tablet and TV layouts,
// and narrow rail headings. Linux draws the application menu in the window's
// bar, so its menus can be opened and chosen from; macOS's menu bar is the
// system's, so the macOS test reaches its items through their shortcuts.
type App = Awaited<ReturnType<typeof open>>;
type Box = { x: number; y: number; width: number; height: number };
// Wide enough for the menu bar beside the section tabs.
const linux = { width: 1920, height: 1080, platform: "linux" } as const;
const mac = { width: 1440, height: 900, platform: "macos" } as const;

// NSH 0.10.1 only registers skips before the test can open a window.
async function skipDrawn(app: App, feature: string) {
  if (!(await app.screenshot().then(() => true, () => false))) return false;
  console.log("Skipping " + feature);
  return true;
}

function nodes(n: AccessibilityNode | null, out: AccessibilityNode[] = []) {
  if (!n) return out;
  out.push(n);
  for (const c of n.children) nodes(c, out);
  return out;
}
/** The open menu's item `label`. Its name adds a check mark before and the shortcut after. */
function item(app: App, label: string) {
  const found = nodes(app.accessibility()).find((n) => {
    const name = n.name.replace(/^✓\s*/, "");
    return n.role?.startsWith("menuitem") && (name === label || name.startsWith(label + " "));
  });
  if (!found) throw new Error("no menu item " + label);
  return found;
}
async function choose(app: App, menu: string, ...path: string[]) {
  await app.press(menu);
  for (const label of path) {
    const found = item(app, label);
    await app.press(`role:${found.role}[${found.name}]`);
  }
}
/** Reads an item of `menu`, then closes the menu with its title. */
async function peek(app: App, menu: string, label: string) {
  await app.press(menu);
  const found = item(app, label);
  await app.press(menu);
  return found;
}
const selected = (app: App, id: string) => !!app.accessibility("id:" + id)?.selected;
async function keys(app: App, ...pressed: string[]) {
  for (const key of pressed) await app.keyboard.press(key);
}
function find(tree: LayoutTreeNode[], id: string): LayoutTreeNode | undefined {
  for (const n of tree) {
    if (n.testID === id) return n;
    const inner = find(n.children, id);
    if (inner) return inner;
  }
}
function frames(n: LayoutTreeNode, out: Box[] = []) {
  if (n.frame.width > 0 && n.frame.height > 0) out.push(n.frame);
  for (const c of n.children) frames(c, out);
  return out;
}
const meets = (a: Box, b: Box) =>
  a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5;
/** No part of the heading `id`, its text included, overlaps the controls beside it. */
function clear(app: App, rail: string, controls: string[]) {
  const heading = find(app.layoutTree(), rail + "-heading");
  expect(heading ? rail + " heading" : "no " + rail + " heading").toBe(rail + " heading");
  for (const control of controls) {
    const box = app.layout("id:" + control);
    if (!box) continue;
    const hits = frames(heading!).filter((f) => meets(f, box));
    expect({ control, hits }).toEqual({ control, hits: [] });
  }
}

test("the menus list their items, reflect playback, and run their actions", async () => {
  const app = await open("./App.tsx", linux);
  if (
    await skipDrawn(
      app,
      "in-window Linux menu checks because AppKit ignores the simulated Linux platform.",
    )
  ) return;
  for (const title of ["File", "Edit", "View", "Playback", "Go", "Window", "Help"]) {
    expect(app.texts()).toContain(title);
  }
  await choose(app, "Go", "Music");
  expect(selected(app, "tab-Music")).toBe(true);
  await choose(app, "File", "Search");
  await app.waitFor("id:query");
  await choose(app, "Go", "Back");
  expect(selected(app, "tab-Music")).toBe(true);

  // Nothing plays yet: the playback items are dimmed.
  expect((await peek(app, "Playback", "Play")).disabled).toBe(true);
  await app.press("id:idle-shuffle");
  const pause = await peek(app, "Playback", "Pause");
  expect(pause.disabled).toBe(false);
  const shuffle = await peek(app, "Playback", "Shuffle");
  await choose(app, "Playback", "Shuffle");
  expect((await peek(app, "Playback", "Shuffle")).checked).toBe(
    shuffle.checked === "true" ? "false" : "true",
  );
  await choose(app, "Playback", "Repeat", "All");
  await app.press("Playback");
  await app.press(`role:${item(app, "Repeat").role}[${item(app, "Repeat").name}]`);
  expect(item(app, "All").checked).toBe("true");
  expect(item(app, "Off").checked).toBe("false");
  await app.press("Playback");
  await choose(app, "Playback", "Mute");
  expect(app.accessibility("id:mute")?.name).toBe("Unmute");
  await choose(app, "Playback", "Pause");
  expect((await peek(app, "Playback", "Play")).disabled).toBe(false);

  // The sidebar item acts only where a sidebar shows.
  expect((await peek(app, "View", "Hide sidebar")).disabled).toBe(false);
  await choose(app, "View", "Hide sidebar");
  expect(app.shows("id:side-column")).toBe(false);
  await choose(app, "View", "Show sidebar");
  expect(app.shows("id:side-column")).toBe(true);
  await choose(app, "View", "Bigger text");
  expect((await peek(app, "View", "Actual size")).disabled).toBe(false);
  await choose(app, "View", "Actual size");
  expect((await peek(app, "View", "Actual size")).disabled).toBe(true);
  await choose(app, "View", "Enter full screen");
  await app.waitUntil(() => app.window("main").state()?.mode === "fullScreen");
  await choose(app, "View", "Exit full screen");
  await app.waitUntil(() => app.window("main").state()?.mode === "normal");
  await app.keyboard.press("f11");
  await app.waitUntil(() => app.window("main").state()?.mode === "fullScreen");

  await choose(app, "Help", "Keyboard shortcuts");
  expect(selected(app, "area-Keyboard")).toBe(true);
  await choose(app, "Help", "About Heya");
  expect(selected(app, "area-About")).toBe(true);
  await choose(app, "File", "Settings…");
  expect(selected(app, "settings")).toBe(true);
  expect(app.requests()).toEqual([]);
});

test("Windows and Linux keep the section tabs in the bar's top row down to 1150 points", async () => {
  const app = await open("./App.tsx", linux);
  if (
    await skipDrawn(
      app,
      "Windows and Linux bar geometry because AppKit lacks their in-window menus.",
    )
  ) return;
  // Music shows a sidebar, so the bar has its sidebar button too.
  await app.press("id:tab-Music");
  const controls = [
    "back",
    "forward",
    "sidebar-toggle",
    "app-menu",
    "menu-bar",
    "mode-fixtures",
    "search",
    "settings",
    "profile",
  ];
  const steps = [
    [2100, "menu-bar", true],
    [1920, "menu-bar", true],
    [1440, "app-menu", true],
    [1300, "app-menu", true],
    [1150, "app-menu", true],
    [1100, "menu-bar", false],
    [980, "app-menu", false],
  ] as const;
  for (const [width, menus, oneRow] of steps) {
    await app.setViewport(width, 880);
    expect({ width, menus: app.shows("id:" + menus) }).toEqual({ width, menus: true });
    expect({ width, oneRow: app.layout("id:tab-Home")!.y < 62 }).toEqual({ width, oneRow });
    for (const tab of ["Home", "Radio"]) {
      const box = app.layout("id:tab-" + tab)!;
      const hits = controls.filter((id) =>
        app.layout("id:" + id) && meets(box, app.layout("id:" + id)!)
      );
      expect({ width, tab, hits }).toEqual({ width, tab, hits: [] });
    }
  }
});

test("macOS menu shortcuts reach the same actions without the keymap repeating them", async () => {
  const app = await open("./App.tsx", mac);
  // Only the web driver has a browser Forward command; at launch it cannot
  // move yet. Any other host that takes a picture is the macOS host.
  const browser = await app.forward().then(() => true, () => false);
  const macHost = !browser && (await app.screenshot().then(() => true, () => false));
  // macOS's menu bar is the system's: nothing draws in the window.
  expect(app.texts()).not.toContain("Playback");
  await app.keyboard.press("mod+2");
  expect(selected(app, "tab-Movies")).toBe(true);
  await app.keyboard.press("mod+7");
  expect(selected(app, "tab-Radio")).toBe(true);
  await app.keyboard.press("mod+[");
  expect(selected(app, "tab-Movies")).toBe(true);
  await app.keyboard.press("mod+]");
  expect(selected(app, "tab-Radio")).toBe(true);
  await app.keyboard.press("mod+,");
  expect(selected(app, "settings")).toBe(true);
  await app.keyboard.press("shift+/");
  expect(selected(app, "area-Keyboard")).toBe(true);
  await app.keyboard.press("mod+f");
  await app.waitFor("id:query");
  // Headless, the shortcuts wait while someone types. The macOS host's menu
  // bar takes ⌘ shortcuts from a text field too, as Mac apps do.
  await app.type("id:query", "Dune");
  await app.keyboard.press("mod+4");
  expect(selected(app, "tab-Music")).toBe(macHost);

  // Space and the playback shortcuts act once: one pause, one resume.
  await app.press("id:tab-Music");
  await app.press("id:idle-shuffle");
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
  await app.keyboard.press("space");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  await app.keyboard.press("space");
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
  await app.keyboard.press("mod+shift+down");
  expect(app.accessibility("id:mute")?.name).toBe("Unmute");
  await app.keyboard.press("mod+up");
  expect(app.accessibility("id:mute")?.name).toBe("Mute");
});

test("a phone-width window keeps the sections in a bottom tab bar above the home indicator", async () => {
  const app = await open("./App.tsx", {
    width: 390,
    height: 844,
    safeArea: { top: 47, bottom: 34 },
  });
  const drawn = await skipDrawn(
    app,
    "phone home-indicator clearance because AppKit uses the Mac safe area.",
  );
  if (drawn) await app.setViewport(390, 844);
  const bar = app.layout("id:tab-bar")!;
  expect(bar).not.toBeNull();
  expect(Math.round(bar.y + bar.height)).toBe(844);
  for (const tab of ["Home", "Movies", "TV", "Music", "Books", "Podcasts", "Radio"]) {
    expect(app.count("id:tab-" + tab)).toBe(1);
    const box = app.layout("id:tab-" + tab)!;
    expect(box.y >= bar.y && box.y + box.height <= 844 - (drawn ? 0 : 34)).toBe(true);
    expect(box.width >= 44 && box.height >= 44).toBe(true);
  }
  await app.press("id:tab-Music");
  expect(selected(app, "tab-Music")).toBe(true);
  // The music bar sits above the tabs.
  const idle = app.layout("id:idle-shuffle")!;
  expect(idle.y + idle.height <= bar.y).toBe(true);
  // A wider window moves the tabs back to the top.
  await app.setViewport(820, 1000);
  expect(app.shows("id:tab-bar")).toBe(false);
  expect(app.layout("id:tab-Music")!.y < 120).toBe(true);
});

test("the tablet sidebar collapses from the bar and the View menu", async () => {
  const app = await open("./App.tsx", { width: 820, height: 1000, platform: "macos" });
  await app.setViewport(820, 1000); // The macOS host opens at the window's default size.
  expect(app.shows("id:sidebar-toggle")).toBe(false);
  await app.press("id:tab-Music");
  const side = app.layout("id:side-column")!;
  expect(side.width).toBe(185);
  const before = app.layout("id:idle-shuffle")!;
  await app.press("id:sidebar-toggle");
  expect(app.shows("id:side-column")).toBe(false);
  expect(app.accessibility("id:sidebar-toggle")?.name).toBe("Show sidebar");
  expect(app.shows("id:idle-shuffle")).toBe(true);
  // View › Show sidebar has the same effect: ⌃⌘S.
  await app.keyboard.press("ctrl+cmd+s");
  expect(app.layout("id:side-column")?.width).toBe(185);
  expect(app.layout("id:idle-shuffle")).toEqual(before);
  // A phone-width window uses its filter chips instead.
  await app.setViewport(560, 900);
  expect(app.shows("id:side-column")).toBe(false);
  expect(app.shows("id:sidebar-toggle")).toBe(false);
});

test("the arrow keys pick the next box along a row and the aligned box in the next row", () => {
  // Two rails of four 100-point cards, the second rail's heading, and a lone button to the right.
  const card = (x: number, y: number) => ({ x, y, w: 100, h: 150 });
  const boxes = [
    ...[0, 1, 2, 3].map((i) => card(i * 120, 0)),
    { x: 0, y: 190, w: 220, h: 30 },
    ...[0, 1, 2, 3].map((i) => card(i * 120, 240)),
    { x: 600, y: 60, w: 44, h: 44 },
  ];
  expect(nearest(boxes[1], boxes, "right")).toBe(2);
  expect(nearest(boxes[1], boxes, "left")).toBe(0);
  expect(nearest(boxes[1], boxes, "down")).toBe(6);
  expect(nearest(boxes[6], boxes, "up")).toBe(4);
  expect(nearest(boxes[4], boxes, "up")).toBe(0);
  expect(nearest(boxes[3], boxes, "right")).toBe(9);
  expect(nearest(boxes[0], boxes, "up")).toBe(-1);
  expect(nearest(null, boxes, "down", { x: 0, y: 200, w: 800, h: 600 })).toBe(4);
});

test("in the TV layout the arrow keys move the focus along a rail and between rails", async () => {
  const app = await open("./App.tsx", linux);
  if (
    await skipDrawn(
      app,
      "TV layout menu and focus checks because AppKit lacks Linux menus and layoutTree().",
    )
  ) return;
  await choose(app, "View", "TV layout");
  expect((await peek(app, "View", "TV layout")).checked).toBe("true");
  const cards = (rail: string, prefix = rail) =>
    find(app.layoutTree(), rail)!.children.flatMap(function ids(n): string[] {
      return n.testID?.startsWith(prefix + "-") ? [n.testID] : n.children.flatMap(ids);
    });
  // What a card's page shows, read by opening it with the pointer. Coming
  // back puts the focus on that card.
  async function page(id: string) {
    await app.press("id:" + id);
    const shown = app.texts().slice(0, 12).join(" | ");
    await app.keyboard.press("escape");
    await app.waitFor("id:" + id);
    return shown;
  }
  const [first, second] = cards("movies");
  const below = cards("top-rated", "top")[1];
  const pages = { below: await page(below), second: await page(second) };
  await page(first);
  await app.keyboard.press("right");
  await app.keyboard.press("enter");
  expect(app.texts().slice(0, 12).join(" | ")).toBe(pages.second);
  await app.keyboard.press("escape");
  await app.waitFor("id:" + second);
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  expect(app.texts().slice(0, 12).join(" | ")).toBe(pages.below);
  // The choice stays on this device: Settings shows it, and it is kept apart from the synced settings.
  await app.press("id:settings");
  await app.press("id:side-Appearance");
  expect(app.accessibility("id:tv-layout")?.checked).toBe("true");
  await app.waitUntil(() => !!app.storage()["heya.device"] && !!app.storage()["heya.settings"]);
  expect(JSON.parse(app.storage()["heya.device"])).toMatchObject({
    volume: 0.8,
    tvLayout: true,
  });
  expect("tvLayout" in JSON.parse(app.storage()["heya.settings"])).toBe(false);
  // The chosen page's side item has the focus. Right reaches the page's tabs and
  // Down the preview's button, then the Surface and Corners segments, the transparency steps and the switch row.
  await keys(app, "right", "down", "down", "down", "down", "enter");
  expect(app.accessibility("id:transparency-0")?.selected).toBe(true);
  await keys(app, "down", "enter");
  expect(app.accessibility("id:reduce-motion")?.checked).toBe("true");
  await keys(app, "up", "left", "left", "up", "right");
  expect(app.accessibility("id:corners-Square")?.selected).toBe(true);
  await app.press("id:tv-layout");
  expect((await peek(app, "View", "TV layout")).checked).toBe("false");
});

test("narrow rail headings wrap instead of running under their controls", async () => {
  const app = await open("./App.tsx", { width: 400, height: 844, platform: "macos" });
  if (
    await skipDrawn(
      app,
      "rail heading overlap checks because layoutTree() requires the headless harness.",
    )
  ) return;
  await app.waitFor("id:movies");
  clear(app, "movies", ["see-all-movies", "movies-prev", "movies-next"]);
  clear(app, "top-rated", ["top-rated-prev", "top-rated-next"]);
  await app.press("id:hero-info");
  await app.waitFor("id:director");
  clear(app, "director", ["see-all-director", "director-prev", "director-next"]);
  // The heading still opens its page.
  await app.press("id:director-heading");
  expect(app.texts()).toContain("Denis Villeneuve");
});
