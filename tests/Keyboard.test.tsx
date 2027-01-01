// Settings › Keyboard: giving an action other keys, and what the app then does with them.
import { type App, expect, test } from "nsh/test";
import { type KeyEvent } from "nsh";
import {
  capsOf,
  chosenKeys,
  hotkeys,
  refused,
  setKeys,
  strokeOf,
  takenFrom,
} from "../shell/hotkeys";
import { openMusic, playAlbum } from "./support/music";
import { openArea } from "./support/settings";

const mac = { width: 1360, height: 1100, platform: "macos" as const, clock: {} };
const selected = (app: App, id: string) => !!app.accessibility("id:" + id)?.selected;
const named = (app: App, id: string) => app.accessibility("id:shortcut-" + id)?.name;

/** The app with keys that somebody chose before. */
const chosen = (keys: Record<string, string[]>) =>
  openMusic({ ...mac, storage: { "heya.device": JSON.stringify({ keys }) } });
async function reference(app: App) {
  await app.keyboard.press("mod+,");
  await openArea(app, "Keyboard");
}

test("the app starts with the chosen keys, and the old ones do nothing", async () => {
  const app = await chosen({ palette: ["mod+j"], Movies: ["mod+shift+m"], nonsense: ["q"] });
  await app.keyboard.press("mod+k");
  expect(app.shows("id:command-palette-dialog")).toBe(false);
  await app.keyboard.press("mod+j");
  await app.waitFor("id:command-palette-dialog");
  await app.keyboard.press("escape");
  // The menu has the new keys too.
  await app.keyboard.press("mod+2");
  expect(selected(app, "tab-Movies")).toBe(false);
  await app.keyboard.press("mod+shift+m");
  expect(selected(app, "tab-Movies")).toBe(true);
  await reference(app);
  expect(named(app, "palette")).toBe("Open the command palette: ⌘ J");
});

test("playback keys follow a change at once, and Restore all brings them back", async () => {
  const app = await chosen({ mute: ["s"], shuffle: [] });
  await playAlbum(app);
  await reference(app);
  expect(named(app, "shuffle")).toBe("Shuffle on or off: No keys");
  await app.keyboard.press("m");
  expect(app.accessibility("id:mute")?.name).toBe("Mute");
  await app.keyboard.press("s");
  expect(app.accessibility("id:mute")?.name).toBe("Unmute");
  await app.press("id:shortcuts-restore");
  expect(named(app, "shuffle")).toBe("Shuffle on or off: S");
  expect(named(app, "mute")).toBe("Mute or unmute: M or ⌘ ⇧ ↓");
  await app.keyboard.press("m");
  expect(app.accessibility("id:mute")?.name).toBe("Mute");
});

test("the dialog holds every shortcut back, and Default takes keys from who has them", async () => {
  const app = await chosen({ palette: [], search: ["mod+k"] });
  await reference(app);
  await app.press("id:shortcut-palette");
  await app.waitFor("id:shortcut-field");
  await app.keyboard.press("mod+2");
  expect(selected(app, "tab-Movies")).toBe(false);
  await app.press("id:shortcut-default");
  expect(app.texts()).toContain("In use for: Find. Save takes the keys from there.");
  await app.press("id:shortcut-save");
  expect(named(app, "palette")).toBe("Open the command palette: ⌘ K");
  expect(named(app, "search")).toBe("Find: No keys");
  await app.keyboard.press("mod+2");
  expect(selected(app, "tab-Movies")).toBe(true);
});

test("two actions share a key only when they never work together", () => {
  // The music player and the visualizer: the visualizer has its own L.
  expect(takenFrom("visualizerLyrics", ["l"])).toEqual([]);
  // Mute also works while the visualizer shows.
  expect(takenFrom("visualizerLyrics", ["m"])).toEqual(["mute"]);
  expect(takenFrom("pageNext", ["k"])).toEqual([]);
  expect(takenFrom("pageNext", ["/"])).toEqual(["search"]);
  setKeys("mute", ["s"]);
  expect(chosenKeys()).toEqual({ mute: ["s"], shuffle: [] });
  setKeys("mute", hotkeys.mute.keys);
  setKeys("shuffle", ["s"]);
  expect(chosenKeys()).toEqual({});
});

test("the keys of the system and of text fields stay", () => {
  for (const key of ["escape", "enter", "mod+v", "mod+q", "nonsense"]) {
    expect({ key, refused: refused(key) }).toEqual({ key, refused: true });
  }
  expect(refused("mod+shift+j")).toBe(false);
});

test("keys are read by the character that the layout types", () => {
  const press = (key: string, held: Partial<KeyEvent["modifiers"]> = {}) =>
    strokeOf({
      key,
      code: "",
      modifiers: {
        control: false,
        alt: false,
        shift: false,
        platform: false,
        altGraph: false,
        ...held,
      },
    } as KeyEvent);
  expect(press("K", { shift: true })).toBe("shift+k");
  expect(press("?", { shift: true })).toBe("shift+/");
  // A Danish keyboard types / with Shift and 7.
  expect(press("/", { shift: true })).toBe("/");
  expect(press("ArrowLeft", { alt: true })).toBe("alt+left");
  expect(press(" ")).toBe("space");
  expect(press("F5")).toBe("f5");
  expect(press("Shift", { shift: true })).toBe("");
  expect(capsOf("shift+pagedown").at(-1)).toBe("Page Down");
});
