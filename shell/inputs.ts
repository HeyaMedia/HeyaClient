import { cleanup, effect, keymap, platform, signal, UrlScheme, windowSize, type KeyEvent, type MouseEvent, type WheelEvent } from "nsh";
import { isAvailable } from "nsh/desktop";
import { Trackpad } from "heya-native";
import { audioActive, back, current, expanded, forward, horizontal, nav, togglePause } from "../store";
import { closeTopmost, overlayOpen } from "../components/Escape";
import { moveFocus, type Direction } from "./focus";
import { openSearch, openSettings, openShortcuts } from "./menus";
import { swipeHistory } from "./swipe";
import { tv } from "../theme";

export function navigationInputs() {
  const desktop = platform.os !== "web";
  const mac = platform.os === "macos";
  const enabled = signal(false);
  // The application menu carries ⌘F, ⌘, ? ⌘[ ⌘] and Space where the
  // platform has one (shell/menus.ts). The keymap binds them elsewhere. On
  // macOS it binds ⌘[, ⌘] and Space too (NSH 0.10.1): the host never matches
  // the menu's ⌘[ and ⌘], and a menu's Space takes the key from text fields.
  if (!isAvailable)
    keymap.bind({ "mod+f": openSearch, "mod+,": openSettings, "shift+/": openShortcuts }, { when: "notEditing" });
  if (!isAvailable || mac) {
    // Space plays and pauses music and spoken audio. A focused control keeps
    // Space, and the video player and the reader bind it themselves.
    effect(() => {
      if (audioActive()) return keymap.bind("space", togglePause, { when: "notEditing" });
    });
  }
  if (desktop) {
    const history = { "alt+left": back, "alt+right": forward };
    keymap.bind(isAvailable && !mac ? history : { ...history, "mod+[": back, "mod+]": forward }, { when: "notEditing" });
    if (mac)
      void Trackpad.swipesFromScrolls().then(enabled.set, () => enabled.set(false));
  } else {
    let last = current().key;
    const link = (n: number) => "/?view=" + n;
    UrlScheme.setUrl(link(last), { history: "replace" });
    cleanup(
      UrlScheme.on("change", (e) => {
        const id = Number(new URL(e.url).searchParams.get("view"));
        if (id > 0) {
          last = id;
          nav.jump((page) => page.key === id);
        }
      }),
    );
    effect(() => {
      const id = current().key;
      if (id !== last) UrlScheme.setUrl(link(id), { history: id > last ? "push" : "replace" });
      last = id;
    });
  }
  keymap.bind({ "mod+k": openSearch, "/": openSearch }, { when: "notEditing" });
  // The ten-foot layout moves the focus with the arrow keys. The video
  // player, the reader and focused controls such as sliders keep theirs.
  effect(() => {
    if (!tv() || expanded()) return;
    const move = (direction: Direction) => () => {
      if (!overlayOpen()) void moveFocus(direction, { x: 0, y: 0, w: windowSize().width, h: windowSize().height });
    };
    return keymap.bind({ left: move("left"), right: move("right"), up: move("up"), down: move("down") }, { when: "notEditing" });
  });
  // Escape closes the topmost overlay, and goes back only when none is open.
  keymap.bind(
    "escape",
    () => {
      if (!closeTopmost()) back();
    },
    { when: "always" },
  );
  const swipe = swipeHistory(back, forward);
  return {
    // The macOS host reports Shift+/ as the key "?", which neither the menu's
    // nor the keymap's "shift+/" matches (NSH 0.10.1). Where a binding takes
    // the key first, it never arrives here. A text field keeps the keys it types.
    onKeyDown: (e: KeyEvent) => {
      const { control, alt, platform: command } = e.modifiers;
      if (e.key === "?" && !control && !alt && !command && !e.repeat) openShortcuts();
    },
    onMouseUp: (e: MouseEvent) => {
      if (!desktop) return;
      if (e.button === "back") back();
      if (e.button === "forward") forward();
    },
    onWheel: (e: WheelEvent) => {
      if (enabled()) swipe(e, horizontal.size > 0);
    },
  };
}
