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
import { bindHotkeys, catchKey } from "./hotkeys";
import { nudgeVolume, openSearch, openSettings, openShortcuts, toggleMute } from "./menus";
import { swipeHistory } from "./swipe";
import { tv } from "../theme";

export function navigationInputs() {
  const desktop = platform.os !== "web";
  const mac = platform.os === "macos";
  const enabled = signal(false);
  bindHotkeys(() => ({
    search: openSearch,
    settings: openSettings,
    shortcuts: openShortcuts,
    back,
    forward,
  }), { when: "notEditing", menus: true });
  const live = computed(() => !!playing()?.live);
  const visualizing = computed(() => current().views?.["now-playing"] === "visualizer");
  const music = computed(() => !!playing()?.album || playing()?.serverAudio?.kind === "track");
  const reading = computed(() =>
    current().route.page === "reader" && !current().views?.["now-playing"]
  );
  bindHotkeys(() => {
    if (!audioActive()) return;
    return {
      play: togglePause,
      previous: () => {
        if (!live()) advance(-1);
      },
      next: () => {
        if (!live()) advance(1);
      },
      mute: toggleMute,
      ...(music() ? { shuffle: toggleShuffle } : {}),
      // The visualizer has keys of its own for these.
      ...(visualizing() ? {} : {
        love: () => {
          const item = playing();
          if (item?.album || item?.serverAudio?.kind === "track") love(item);
        },
        queue: showQueue,
        visualizer: toggleVisualizer,
        ...(music() ? { repeat: cycleRepeat } : {}),
      }),
    };
  }, { when: "notEditing", overFocused: "pointer", menus: true });
  bindHotkeys(() => {
    if (!audioActive() || reading()) return;
    return {
      ...(!live() && !visualizing() ? { rewind: () => skipBy(-10), skip: () => skipBy(10) } : {}),
      louder: () => nudgeVolume(0.05),
      quieter: () => nudgeVolume(-0.05),
    };
  }, { when: "notEditing", repeat: true, menus: true, freeArrows: true });
  if (desktop) {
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
  }
  bindHotkeys(() => ({ palette: toggleCommandPalette }), { when: "always" });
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
    // A text field on a page keeps the keys it types; those of a panel can arrive here, so an
    // open panel keeps the page still.
    onKeyDown: (e: KeyEvent) => {
      if (!overlayOpen() && !assistantOpen()) catchKey(e);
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
