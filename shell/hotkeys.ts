import {
  effect,
  type KeyBindingOptions,
  type KeyEvent,
  keymap,
  platform,
  signal,
  untracked,
} from "nsh";
import { isAvailable } from "nsh/desktop";
import { later, tx } from "../i18n";
import { tv } from "../theme";

// Every keyboard shortcut that someone can change: its keys, and what it does. The pages and
// players bind their actions by name (`bindHotkeys`), the menus show the same keys (`menuKey`),
// and Settings › Keyboard changes them.

const browser = platform.os === "web";
/** Also in a browser on a Mac. */
const apple = keymap.label("mod+k").includes("⌘");

/** Where a shortcut works. Two actions may share a key when they never work at the same time. */
type Place = "page" | "visualizer" | "video" | "reader";
export type Area = "anywhere" | "playback" | "video" | "visualizer" | "reader";

interface Hotkey {
  area: Area;
  label: string;
  keys: string[];
  places: Place[];
  /** Only the desktop app does this, in its menus or its window. */
  app?: boolean;
}
const everywhere: Place[] = ["page", "visualizer", "video", "reader"];
const own: Record<Area, Place[]> = {
  anywhere: everywhere,
  playback: ["page"],
  video: ["video"],
  visualizer: ["visualizer"],
  reader: ["reader"],
};
const key = (area: Area, label: string, keys: string[], places = own[area]): Hotkey => ({
  area,
  label,
  keys,
  places,
});
/** An action that only the desktop app has. */
const inApp = (...of: Parameters<typeof key>): Hotkey => ({ ...key(...of), app: true });
/** The visualizer leaves these to the music player below it. */
const music: Place[] = ["page", "visualizer"];
/** The keys that only the desktop app has. A browser uses them itself. */
const app = (...keys: string[]) => browser ? [] : keys;

const all = {
  palette: key("anywhere", later("Open the command palette"), ["mod+k"]),
  search: key("anywhere", later("Find"), ["/", "mod+f"]),
  settings: key("anywhere", later("Open Settings"), ["mod+,"]),
  shortcuts: key("anywhere", later("Keyboard shortcuts"), ["shift+/"]),
  back: key("anywhere", later("Back"), ["mod+[", ...app("alt+left")]),
  forward: key("anywhere", later("Forward"), ["mod+]", ...app("alt+right")]),
  Home: inApp("anywhere", later("Home"), ["mod+1"]),
  Movies: inApp("anywhere", later("Movies"), ["mod+2"]),
  TV: inApp("anywhere", later("TV"), ["mod+3"]),
  Music: inApp("anywhere", later("Music"), ["mod+4"]),
  Books: inApp("anywhere", later("Books"), ["mod+5"]),
  Podcasts: inApp("anywhere", later("Podcasts"), ["mod+6"]),
  Radio: inApp("anywhere", later("Radio"), ["mod+7"]),
  bigger: inApp("anywhere", later("Bigger text"), ["mod+plus"]),
  smaller: inApp("anywhere", later("Smaller text"), ["mod+minus"]),
  actual: inApp("anywhere", later("Actual size"), ["mod+0"]),
  sidebar: inApp("anywhere", later("Show or hide the sidebar"), [
    platform.os === "macos" ? "ctrl+cmd+s" : "mod+b",
  ]),

  play: key("playback", later("Play or pause music and spoken audio"), ["space"], music),
  previous: key("playback", later("Previous song"), ["mod+left"], music),
  next: key("playback", later("Next song"), ["mod+right"], music),
  rewind: key("playback", later("Back 10 seconds"), ["left"]),
  skip: key("playback", later("Forward 10 seconds"), ["right"]),
  louder: key("playback", later("Volume up"), ["up", ...app("mod+up")], music),
  quieter: key("playback", later("Volume down"), ["down", ...app("mod+down")], music),
  mute: key("playback", later("Mute or unmute"), ["m", ...app("mod+shift+down")], music),
  love: key("playback", later("Toggle love for the playing song"), ["l"]),
  queue: key("playback", later("Open the queue"), ["q"]),
  shuffle: key("playback", later("Shuffle on or off"), ["s"], music),
  repeat: key("playback", later("Repeat all, one or off"), ["r"]),
  visualizer: key("playback", later("Open the visualizer"), ["v"]),

  videoPlay: key("video", later("Play or pause"), ["space", "k"]),
  videoRewind: key("video", later("Back 10 seconds"), ["left", "j"]),
  videoSkip: key("video", later("Forward 10 seconds"), ["right", "l"]),
  videoStart: key("video", later("Go to the start"), ["home"]),
  videoEnd: key("video", later("Go to the end"), ["end"]),
  videoLouder: key("video", later("Volume up"), ["up"]),
  videoQuieter: key("video", later("Volume down"), ["down"]),
  videoMute: key("video", later("Mute or unmute"), ["m"]),
  videoFull: inApp("video", later("Full screen"), ["f"]),
  videoNext: key("video", later("Play the next episode when it is offered"), ["n"]),
  videoStats: key("video", later("Statistics for nerds"), ["i"]),
  videoChat: key("video", later("Write to the others who watch"), ["t"]),

  visualizerPrevious: key("visualizer", later("Previous visualizer"), ["left"]),
  visualizerNext: key("visualizer", later("Next visualizer"), ["right"]),
  visualizerChoose: key("visualizer", later("Choose a visualizer"), ["v"]),
  visualizerLyrics: key("visualizer", later("Show or hide the lyrics"), ["l"]),
  visualizerQueue: key("visualizer", later("Show or hide the queue"), ["q"]),
  visualizerParty: key("visualizer", later("Party mode on or off"), ["p"]),
  presetPrevious: key("visualizer", later("Previous MilkDrop preset"), ["shift+left"]),
  presetNext: key("visualizer", later("Next MilkDrop preset"), ["shift+right"]),
  presetRandom: key("visualizer", later("A random MilkDrop preset"), ["r"]),
  presetFavorite: key(
    "visualizer",
    later("Add the MilkDrop preset to favorites, or remove it"),
    ["f"],
  ),

  pageLeft: key("reader", later("Turn the page to the left"), ["left"]),
  pageRight: key("reader", later("Turn the page to the right"), ["right"]),
  pageNext: key("reader", later("Next page"), ["space", "pagedown"]),
  pagePrevious: key("reader", later("Previous page"), ["shift+space", "pageup"]),
  pageFirst: key("reader", later("First page"), ["home"]),
  pageLast: key("reader", later("Last page"), ["end"]),
  zoomIn: key("reader", later("Zoom in (PDF)"), ["plus"]),
  zoomOut: key("reader", later("Zoom out (PDF)"), ["minus"]),
  zoomPage: key("reader", later("Show the whole page (PDF)"), ["0"]),
} satisfies Record<string, Hotkey>;

export type HotkeyId = keyof typeof all;
export const hotkeys: Record<HotkeyId, Hotkey> = all;
const ids = Object.keys(all) as HotkeyId[];

const offered = (id: HotkeyId) => isAvailable || !hotkeys[id].app && !(browser && milkdrop.has(id));
const milkdrop = new Set<HotkeyId>([
  "presetPrevious",
  "presetNext",
  "presetRandom",
  "presetFavorite",
]);
/** The shortcuts of an area that do something where the app runs. */
export const hotkeysIn = (area: Area) =>
  ids.filter((id) => hotkeys[id].area === area && offered(id));

/** What someone changed, by action. An empty list is an action without a key. */
export const chosenKeys = signal<Partial<Record<HotkeyId, string[]>>>({});
/** Settings listens for the next key: no shortcut may act on it. */
export const recording = signal(false);

export const keysOf = (id: HotkeyId): string[] => chosenKeys()[id] ?? hotkeys[id].keys;

const same = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => k === b[i]);

/** The actions that have one of these keys and work in a place where `id` works. */
export function takenFrom(id: HotkeyId, keys: string[]) {
  return ids.filter((other) =>
    other !== id && offered(other) &&
    hotkeys[other].places.some((place) => hotkeys[id].places.includes(place)) &&
    keysOf(other).some((k) => keys.includes(k))
  );
}

/** Gives the action these keys, and takes them from the actions that had them. */
export function setKeys(id: HotkeyId, keys: string[]) {
  const next = { ...untracked(chosenKeys) };
  const put = (which: HotkeyId, list: string[]) => {
    if (same(list, hotkeys[which].keys)) delete next[which];
    else next[which] = list;
  };
  for (const other of untracked(() => takenFrom(id, keys))) {
    put(other, untracked(() => keysOf(other)).filter((k) => !keys.includes(k)));
  }
  put(id, keys);
  chosenKeys.set(next);
}

/** The saved choices that this version can use. */
export function readKeys(saved: unknown): Partial<Record<HotkeyId, string[]>> {
  if (!saved || typeof saved !== "object") return {};
  return Object.fromEntries(
    Object.entries(saved).filter(([id, keys]) =>
      Object.hasOwn(all, id) && Array.isArray(keys) &&
      keys.every((k) => typeof k === "string" && !refused(k))
    ),
  );
}

/** A key with a modifier or a function key, which types nothing into a text field. */
const commands = (k: string) => /(^|\+)(mod|cmd|ctrl|alt)\+/.test(k) || /^(shift\+)?f\d+$/.test(k);

/** The key that the menu shows and takes for this action. The others stay with the keymap. */
export const menuKey = (id: HotkeyId): string | undefined =>
  recording() ? undefined : keysOf(id).find((k) => commands(k) || k === "shift+/");

// What is bound now, for the keys that the system reports in a way the keymap does not match.
const bound = new Map<string, (() => void)[]>();
let caught = { key: "", at: 0 };
let acted = { key: "", at: 0 };
const justNow = (one: { key: string; at: number }, k: string) =>
  one.key === k && Date.now() - one.at < 30;

/**
 * Binds the actions by name until the component or the effect around it ends, also after
 * someone changes the keys. `actions` is read again when a signal in it changes. `menus`: the
 * app's menus do these too. `freeArrows`: in the TV layout the arrows move the focus instead.
 */
export function bindHotkeys(
  actions: () => Partial<Record<HotkeyId, () => void>> | undefined,
  options: KeyBindingOptions & { menus?: boolean; freeArrows?: boolean } = {},
) {
  effect(() => {
    const now = actions();
    if (!now || recording()) return;
    const { menus, freeArrows, ...rest } = options;
    const table: Record<string, () => void> = {};
    const typed: Record<string, () => void> = {};
    for (const [id, action] of Object.entries(now) as [HotkeyId, () => void][]) {
      // macOS's menu bar takes its keys first, and misses some. Elsewhere a menu has them alone.
      const menu = menus && isAvailable && platform.os !== "macos" ? menuKey(id) : undefined;
      for (const k of keysOf(id)) {
        if (k === menu || freeArrows && tv() && /^(left|right|up|down)$/.test(k)) continue;
        (rest.when === "always" && !commands(k) ? typed : table)[k] = action;
      }
    }
    const watched = (entries: Record<string, () => void>) =>
      Object.fromEntries(
        Object.entries(entries).map(([k, action]) => [k, () => {
          if (justNow(caught, k)) return;
          acted = { key: k, at: Date.now() };
          action();
        }]),
      );
    const undo = [
      keymap.bind(watched(table), rest),
      keymap.bind(watched(typed), { ...rest, when: "notEditing" }),
    ];
    const entries = Object.entries({ ...table, ...typed });
    for (const [k, action] of entries) bound.set(k, [...(bound.get(k) ?? []), action]);
    return () => {
      for (const off of undo) off();
      for (const [k, action] of entries) {
        bound.set(k, (bound.get(k) ?? []).filter((one) => one !== action));
      }
    };
  });
}

/**
 * Runs the shortcut of a key that the keymap let through. macOS reports the character that
 * the layout types: Shift and / arrives as "?", and other layouts type / with Shift.
 */
export function catchKey(e: KeyEvent): void {
  if (e.repeat || untracked(recording)) return;
  const k = strokeOf(e);
  const action = k && bound.get(k)?.at(-1);
  if (!action || justNow(acted, k)) return;
  caught = { key: k, at: Date.now() };
  action();
}

const named: Record<string, string> = {
  " ": "space",
  Spacebar: "space",
  Space: "space",
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  PageUp: "pageup",
  PageDown: "pagedown",
  Home: "home",
  End: "end",
  Backspace: "backspace",
  Delete: "delete",
  Insert: "insert",
  Enter: "enter",
  Escape: "escape",
  Tab: "tab",
  "-": "minus",
  "=": "plus",
  "+": "plus",
};
/** The characters that Shift gives on the US layout, whose names the keymap uses. */
const shifted: Record<string, string> = {
  "!": "1",
  "@": "2",
  "#": "3",
  "$": "4",
  "%": "5",
  "^": "6",
  "&": "7",
  "*": "8",
  "(": "9",
  ")": "0",
  "_": "minus",
  "{": "[",
  "}": "]",
  "|": "\\",
  ":": ";",
  '"': "'",
  "<": ",",
  ">": ".",
  "?": "/",
  "~": "`",
};

/** The pressed keys as the keymap writes them, such as "mod+shift+k"; "" for a modifier alone. */
export function strokeOf(e: KeyEvent): string {
  const { control, alt, altGraph, platform: command, shift } = e.modifiers;
  if (/^(Shift|Control|Alt|AltGraph|Meta|Super|CapsLock|Fn|Dead|Unidentified)$/.test(e.key)) {
    return "";
  }
  // Alt types another character on a Mac. The place of the key tells its letter.
  const letter = alt && !altGraph && /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase();
  let base = letter || (named[e.key] ?? "");
  // A layout can type "/" with Shift: that is the key "/".
  let withShift = shift && e.key !== "+";
  if (!base) {
    if (shifted[e.key]) {
      base = shifted[e.key];
      withShift = true;
    } else if (/^F\d+$/.test(e.key)) base = e.key.toLowerCase();
    else if ([...e.key].length === 1) {
      base = e.key.toLowerCase();
      if (base === e.key.toUpperCase() && !/\d/.test(base)) withShift = false;
    }
  }
  if (!base) return "";
  const mods = [
    (apple ? command : control && !altGraph) && "mod",
    (apple ? control : command) && (apple ? "ctrl" : "cmd"),
    alt && !altGraph && "alt",
    withShift && "shift",
  ].filter(Boolean);
  return [...mods, base].join("+");
}

/** The keys of the system, of text fields and of the keyboard focus. */
const kept = new Set([
  "escape",
  "enter",
  "tab",
  "shift+tab",
  "shift+enter",
  "f6",
  "mod+c",
  "mod+x",
  "mod+v",
  "mod+a",
  "mod+z",
  "mod+shift+z",
  "mod+y",
  "mod+q",
  "mod+w",
  "mod+h",
  "mod+alt+h",
  "mod+m",
]);
/** Whether the key cannot be a shortcut. */
export function refused(k: string): boolean {
  if (kept.has(k)) return true;
  try {
    keymap.bind(k, () => {})();
    return false;
  } catch {
    return true;
  }
}

const caps: Record<string, string> = {
  left: "←",
  right: "→",
  up: "↑",
  down: "↓",
  plus: "+",
  minus: "−",
  pageup: "page-up",
  pagedown: "page-down",
  escape: "esc",
  ...(apple
    ? { mod: "⌘", cmd: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" }
    : { mod: "ctrl", cmd: platform.os === "windows" ? "win" : "super" }),
};
/** The keycaps of a shortcut: ["⌘", "K"]. */
export function capsOf(k: string): string[] {
  return k.split("+").map((part) => {
    if (part === "space") return tx("a key on the keyboard", "Space");
    if (part === "home") return tx("a key on the keyboard", "Home");
    if (part === "end") return tx("a key on the keyboard", "End");
    const words = (caps[part] ?? part).split("-");
    return words.map((word) => word.slice(0, 1).toUpperCase() + word.slice(1)).join(" ") || "-";
  });
}
