import {
  cleanup,
  computed,
  effect,
  type KeyEvent,
  keymap,
  type MouseEvent,
  platform,
  signal,
  UrlScheme,
  type WheelEvent,
  windowSize,
} from "nsh";
import { isAvailable } from "nsh/desktop";
import { Trackpad } from "heya-native";
import {
  advance,
  audioActive,
  back,
  current,
  cycleRepeat,
  expanded,
  forward,
  horizontal,
  nav,
  playing,
  skipBy,
  togglePause,
  toggleShuffle,
} from "../store";
import { assistantOpen } from "../api/assistant";
import { love } from "../components/Cards";
import { closeTopmost, overlayOpen } from "../components/Escape";
import { showQueue, toggleVisualizer } from "../player/Player";
import { toggleCommandPalette } from "./CommandPalette";
import { type Direction, moveFocus } from "./focus";
import { nudgeVolume, openSearch, openSettings, openShortcuts, toggleMute } from "./menus";
import { swipeHistory } from "./swipe";
import { tv } from "../theme";

export function navigationInputs() {
  const desktop = platform.os !== "web";
  const mac = platform.os === "macos";
  const enabled = signal(false);
  // The native menu carries the navigation shortcuts. On macOS, the
  // keymap also handles ⌘[ and ⌘] because NSH 0.10.1 misses those menu keys.
  if (!isAvailable) {
    keymap.bind({ "mod+f": openSearch, "mod+,": openSettings, "shift+/": openShortcuts }, {
      when: "notEditing",
    });
  }
  const live = computed(() => !!playing()?.live);
  const visualizing = computed(() => current().views?.["now-playing"] === "visualizer");
  const music = computed(() => !!playing()?.album || playing()?.serverAudio?.kind === "track");
  const reading = computed(() =>
    current().route.page === "reader" && !current().views?.["now-playing"]
  );
  effect(() => {
    if (!audioActive()) return;
    return keymap.bind({
      space: togglePause,
      "mod+left": () => {
        if (!live()) advance(-1);
      },
      "mod+right": () => {
        if (!live()) advance(1);
      },
      m: toggleMute,
      ...(music() ? { s: toggleShuffle } : {}),
      // The visualizer has its own L, Q, R and V.
      ...(visualizing() ? {} : {
        l: () => {
          const item = playing();
          if (item?.album || item?.serverAudio?.kind === "track") love(item);
        },
        q: showQueue,
        v: toggleVisualizer,
        ...(music() ? { r: cycleRepeat } : {}),
      }),
    }, { when: "notEditing", overFocused: "pointer" });
  });
  effect(() => {
    if (!audioActive() || tv() || reading()) return;
    return keymap.bind({
      ...(!live() && !visualizing() ? { left: () => skipBy(-10), right: () => skipBy(10) } : {}),
      up: () => nudgeVolume(0.05),
      down: () => nudgeVolume(-0.05),
    }, { when: "notEditing", repeat: true });
  });
  if (desktop) {
    const history = { "alt+left": back, "alt+right": forward };
    keymap.bind(isAvailable && !mac ? history : { ...history, "mod+[": back, "mod+]": forward }, {
      when: "notEditing",
    });
    if (mac) {
      void Trackpad.swipesFromScrolls().then(enabled.set, () => enabled.set(false));
    }
  } else {
    let last = current().key;
    const address = new URL(UrlScheme.url() ?? "http://localhost/");
    const link = (key: number) => {
      address.searchParams.set("view", String(key));
      return address.pathname + address.search + address.hash;
    };
    UrlScheme.setUrl(link(last), { history: "replace" });
    // NSH's web app runs in a same-origin frame of the page that owns the URL.
    // Traverse that stack for the title-bar and keyboard controls as well.
    type BrowserHost = { parent?: { history?: { go(delta: number): void } } };
    let browser: { go(delta: number): void } | undefined;
    try {
      browser = (globalThis as BrowserHost).parent?.history;
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "SecurityError") throw error;
    }
    if (browser) cleanup(nav.useTraversal((delta) => browser.go(delta)));
    cleanup(
      UrlScheme.on("change", (e) => {
        const key = Number(new URL(e.url).searchParams.get("view"));
        if (key > 0) {
          last = key;
          nav.jump((page) => page.key === key);
          last = current().key;
        }
      }),
    );
    effect(() => {
      const key = current().key;
      const index = nav.index();
      if (key === last) return;
      const history = index > 0 && key > last ? "push" : "replace";
      last = key;
      UrlScheme.setUrl(link(key), { history });
    });
    keymap.bind({ "mod+[": back, "mod+]": forward }, { when: "notEditing" });
  }
  keymap.bind("mod+k", toggleCommandPalette, { when: "always" });
  keymap.bind("/", openSearch, { when: "notEditing" });
  // The ten-foot layout moves the focus with the arrow keys. The video
  // player, the reader and focused controls such as sliders keep theirs.
  effect(() => {
    if (!tv() || expanded()) return;
    const move = (direction: Direction) => () => {
      if (!overlayOpen()) {
        void moveFocus(direction, { x: 0, y: 0, w: windowSize().width, h: windowSize().height });
      }
    };
    return keymap.bind({
      left: move("left"),
      right: move("right"),
      up: move("up"),
      down: move("down"),
    }, { when: "notEditing" });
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
    // the key first, it never arrives here. A text field on a page keeps the keys it
    // types; those of a panel can arrive here, so an open panel keeps the page still.
    onKeyDown: (e: KeyEvent) => {
      const { control, alt, platform: command } = e.modifiers;
      if (e.key !== "?" || control || alt || command || e.repeat) return;
      if (!overlayOpen() && !assistantOpen()) openShortcuts();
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
