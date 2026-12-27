import { computed, platform } from "nsh";
import type { MenuItem, WindowRef } from "nsh/desktop";
import { later, said, shownLanguage, t } from "../i18n";
import { signedIn } from "../api/client";
import { overlayOpen } from "../components/Escape";
import { hasSidebar } from "../components/Sidebar";
import {
  advance,
  back,
  expanded,
  forward,
  nav,
  openSection,
  paused,
  playing,
  repeat,
  type Screen,
  shuffled,
  tabs,
  togglePause,
  toggleShuffle,
  volume,
} from "../store";
import { textScale } from "../preferences";
import { compact, sidebarHidden, tvLayout } from "../theme";
import { enterPage } from "./focus";
import { lookForUpdate, updates } from "./updates";

// The application menu: macOS's menu bar, and the button Windows and Linux have
// in the window (AppMenu.tsx). It carries the desktop app's shortcuts, so the keymap binds
// these keys only where no menu exists (the browser, phones), and on macOS
// the few that its menu bar cannot take (shell/inputs.ts).

const mac = platform.os === "macos";
/** The text sizes Settings › Appearance offers, smallest first. */
const sizes = [0.9, 1, 1.15, 1.3];
const muted = computed(() => volume() === 0);
let unmuted = 0.8;

/** Page commands wait while the video player or an overlay is open, as their keys always did. */
export const onPage = (action: () => void) => () => {
  if (!expanded() && !overlayOpen()) action();
};
/** Opens a section and moves the keyboard focus into it (shell/focus.ts). */
const goTo = (name: Screen, area = "") => onPage(() => enterPage(() => openSection(name, area)));
// Search focuses its own field.
export const openSearch = onPage(() => openSection("Search"));
export const openSettings = goTo("Settings");
/** Shows the version in Settings, and looks for a newer one. */
export const checkForUpdates = onPage(() => {
  enterPage(() => openSection("Settings", "This device"));
  if (updates()) void lookForUpdate();
});
export const openShortcuts = goTo("Settings", "Keyboard");

/** The entries that every program has. NSH knows their names in some languages only. */
const common = {
  about: later("About Heya", "in the menu bar, as the system says it"),
  hide: later("Hide Heya", "in the menu bar, as the system says it"),
  hideOthers: later("Hide Others", "in the menu bar, as the system says it"),
  showAll: later("Show All", "in the menu bar, as the system says it"),
  quit: later("Quit Heya", "in the menu bar, as the system says it"),
  undo: later("Undo", "in the menu bar, as the system says it"),
  redo: later("Redo", "in the menu bar, as the system says it"),
  cut: later("Cut", "in the menu bar, as the system says it"),
  copy: later("Copy", "in the menu bar, as the system says it"),
  paste: later("Paste", "in the menu bar, as the system says it"),
  selectAll: later("Select All", "in the menu bar, as the system says it"),
  minimize: later("Minimize", "in the menu bar, as the system says it"),
  zoom: mac
    ? later("Zoom", "in the menu bar, as the system says it")
    : later("Maximize", "in the menu bar, as the system says it"),
};

export function nudgeVolume(by: number) {
  volume.set(Math.round(Math.max(0, Math.min(1, volume() + by)) * 100) / 100);
}
export function toggleMute() {
  if (volume()) {
    unmuted = volume();
    volume.set(0);
  } else volume.set(unmuted || 0.8);
}
/** The next text size up or down from the chosen one; undefined at either end. */
function nextTextSize(direction: 1 | -1) {
  const now = textScale() || 1;
  return direction > 0 ? sizes.find((s) => s > now) : sizes.findLast((s) => s < now);
}
function resize(direction: 1 | -1) {
  const next = nextTextSize(direction);
  if (next) textScale.set(next);
}
/** Whether the sidebar toggle has a sidebar to act on (reactive). */
export const sidebarToggles = () => hasSidebar() && !compact();

const separator: MenuItem = { type: "separator" };

/**
 * The menus as `Menu.setApplicationMenu` and `Menu.popup` take them; `false`
 * entries are left out. `win` is the window that full screen acts on. `drawn` leaves out Edit:
 * a menu in the window takes the focus from the text field, and the keys work there.
 */
export function appMenu(
  win: WindowRef | null,
  fullScreen: boolean,
  drawn = false,
): (MenuItem | false)[] {
  // One of the common entries. In English the system names it, unless the app draws the menu.
  const own = (role: keyof typeof common): MenuItem =>
    !drawn && shownLanguage() === "en" ? { role } : { role, label: said(common[role]) };
  const ready = signedIn();
  const idle = !playing();
  const item = (
    label: string,
    shortcut: string | undefined,
    action: () => void,
    disabled = !ready,
  ): MenuItem => ({
    label,
    shortcut,
    when: "notEditing",
    disabled,
    onSelect: action,
  });
  const newer = item(t("Check for updates…"), undefined, checkForUpdates, false);
  const settings = item(t("Settings…"), "mod+,", openSettings, false);
  return [
    mac && {
      label: "Heya",
      submenu: [
        own("about"),
        newer,
        separator,
        settings,
        separator,
        own("hide"),
        own("hideOthers"),
        own("showAll"),
        separator,
        own("quit"),
      ],
    },
    {
      label: t("File"),
      submenu: [
        item(t("Search"), "mod+f", openSearch),
        !mac && settings,
        separator,
        { label: t("Close window"), role: "close" },
        !mac && own("quit"),
      ],
    },
    !drawn && {
      label: t("Edit"),
      submenu: [
        own("undo"),
        own("redo"),
        separator,
        own("cut"),
        own("copy"),
        own("paste"),
        own("selectAll"),
      ],
    },
    {
      label: t("View"),
      submenu: [
        {
          label: sidebarHidden() ? t("Show sidebar") : t("Hide sidebar"),
          shortcut: mac ? "ctrl+cmd+s" : "ctrl+b",
          when: "notEditing",
          disabled: !sidebarToggles(),
          onSelect: () => sidebarHidden.update((v) => !v),
        },
        { label: t("TV layout"), checked: tvLayout(), onSelect: () => tvLayout.update((v) => !v) },
        separator,
        item(t("Bigger text"), "mod+plus", () => resize(1), !nextTextSize(1)),
        item(t("Smaller text"), "mod+minus", () => resize(-1), !nextTextSize(-1)),
        item(t("Actual size"), "mod+0", () => textScale.set(0), !textScale()),
        separator,
        // macOS names and checks its own item. Elsewhere the item follows the window.
        mac || !win
          ? shownLanguage() === "en" ? { role: "toggleFullScreen" } : {
            role: "toggleFullScreen",
            label: fullScreen ? t("Exit full screen") : t("Enter full screen"),
          }
          : {
            label: fullScreen ? t("Exit full screen") : t("Enter full screen"),
            shortcut: "f11",
            onSelect: () => win.setMode(fullScreen ? "normal" : "fullScreen"),
          },
      ],
    },
    {
      label: t("Playback"),
      submenu: [
        // The keymap leaves Space with the text field or player that owns it.
        item(idle || paused() ? t("Play") : t("Pause"), undefined, togglePause, idle),
        item(t("Next"), "mod+right", () => advance(1), idle),
        item(t("Previous"), "mod+left", () => advance(-1), idle),
        separator,
        item(t("Volume up"), "mod+up", () => nudgeVolume(0.1), idle),
        item(t("Volume down"), "mod+down", () => nudgeVolume(-0.1), idle),
        { ...item(t("Mute"), "mod+shift+down", toggleMute, idle), checked: muted() },
        separator,
        { label: t("Shuffle"), checked: shuffled(), disabled: idle, onSelect: toggleShuffle },
        {
          label: t("Repeat"),
          submenu: (["off", "all", "one"] as const).map((mode) => ({
            label: mode === "off" ? t("Off") : mode === "all" ? t("All") : t("One"),
            checked: repeat() === mode,
            disabled: idle,
            onSelect: () => repeat.set(mode),
          })),
        },
      ],
    },
    {
      label: t("Go"),
      submenu: [
        item(t("Back"), "mod+[", back, !nav.canBack()),
        item(t("Forward"), "mod+]", forward, !nav.canForward()),
        separator,
        ...tabs.map((tab, i) => item(said(tab), "mod+" + (i + 1), goTo(tab))),
      ],
    },
    { label: t("Window"), submenu: [own("minimize"), own("zoom")] },
    {
      label: t("Help"),
      submenu: [
        item(t("Keyboard shortcuts"), "shift+/", openShortcuts, false),
        !mac && separator,
        !mac && newer,
        !mac && item(t("About Heya"), undefined, goTo("Settings", "About"), false),
      ],
    },
  ];
}
