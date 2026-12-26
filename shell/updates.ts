// New versions of the desktop app. Native Shell reads the signed list of the newest release
// (nsh.json "updater"), and refuses one that our key did not sign or a file that differs from it.
// The loaded version waits, and takes the place of this one when the app quits.
// The browser gets its version from the server, and a development run has none.
import { cleanup, effect, signal, untracked } from "nsh";
import * as nsh from "nsh/updater";
import { t } from "../i18n";
import { describe } from "../api/client";
import { autoUpdates } from "../preferences";

/** What this file uses of nsh/updater. Tests bring their own. */
export type Updater = Pick<
  typeof nsh,
  "checkForUpdate" | "downloadUpdate" | "installAndRestart" | "installOnQuit"
>;

export type UpdateStep =
  | "idle"
  | "checking"
  /** This is the newest version. */
  | "current"
  /** A newer version is there and not loaded. */
  | "found"
  | "loading"
  /** Loaded and checked. It starts with the next launch. */
  | "ready"
  | "failed";

export const updateStep = signal<UpdateStep>("idle");
export const update = signal<nsh.AppUpdate | null>(null);
/** The loaded part, from 0 to 1. */
export const updateLoaded = signal(0);
export const updateProblem = signal("");
/** The version whose button in the top bar was already pressed. */
export const seenUpdate = signal("");

/** Whether this installation learns about new versions at all. */
export const updates = signal(!!nsh.shellInfo().version);

let updater: Updater = nsh;
/** For tests: another source of versions. */
export function takeUpdatesFrom(source: Updater) {
  updater = source;
  updates.set(true);
}

/** The top bar tells about a version once: when it waits, or when only the user can get it. */
export const updateNews = () => {
  const found = update();
  return !!found && found.version !== seenUpdate() &&
    (updateStep() === "ready" || (updateStep() === "found" && !found.canInstall));
};

export const releasePage = (version: string) =>
  "https://github.com/HeyaMedia/HeyaClient/releases/tag/" + encodeURIComponent(version);

const reason = (error: unknown) => {
  const message = (error as { message?: unknown } | undefined)?.message;
  return typeof message === "string" && message ? message : describe(error);
};

let busy = false;

/** Loads the version that a check found. It is checked against the signed list, then it waits. */
export async function loadUpdate() {
  const found = untracked(update);
  if (busy || !found?.canInstall) return;
  busy = true;
  updateLoaded.set(0);
  updateStep.set("loading");
  try {
    await updater.downloadUpdate(({ received, total }) => {
      if (total) updateLoaded.set(Math.min(1, received / total));
    });
    await updater.installOnQuit();
    updateStep.set("ready");
  } catch (error) {
    updateProblem.set(t("Could not load the new version. {error}", { error: reason(error) }));
    updateStep.set("failed");
  } finally {
    busy = false;
  }
}

/** Looks for a newer version. `quiet`: nobody asked, so a failure is not told. */
export async function lookForUpdate(quiet = false) {
  if (busy) return;
  busy = true;
  const before = untracked(updateStep);
  // What waits already stays on the screen meanwhile.
  if (before !== "ready") updateStep.set("checking");
  let found: nsh.AppUpdate | null;
  try {
    found = await updater.checkForUpdate();
  } catch (error) {
    if (quiet || before === "ready") updateStep.set(before);
    else {
      updateProblem.set(t("Could not look for a new version. {error}", { error: reason(error) }));
      updateStep.set("failed");
    }
    return;
  } finally {
    busy = false;
  }
  if (before === "ready" && (!found || found.version === untracked(update)?.version)) return;
  update.set(found);
  updateStep.set(found ? "found" : "current");
  if (found?.canInstall && untracked(autoUpdates)) await loadUpdate();
}

/** Quits, and opens the version that waits. */
export async function restartToUpdate() {
  try {
    await updater.installAndRestart();
  } catch (error) {
    updateProblem.set(t("Could not change to the new version. {error}", { error: reason(error) }));
    updateStep.set("failed");
  }
}

/** The start of the app has better things to do. */
const FIRST = 20_000;
const EVERY = 6 * 60 * 60 * 1000;

/** Mounted once in the shell: looks for new versions by itself while the setting is on. */
export function KeepUpdated(p: { first?: number }) {
  effect(() => {
    if (!updates() || !autoUpdates()) return;
    const look = () => void lookForUpdate(true);
    const first = setTimeout(look, p.first ?? FIRST);
    const later = setInterval(look, EVERY);
    cleanup(() => {
      clearTimeout(first);
      clearInterval(later);
    });
  });
  return null;
}

/** The lines of a changelog section: headings, and what changed. */
export function changes(notes: string | null | undefined): { heading: boolean; text: string }[] {
  const lines: { heading: boolean; text: string }[] = [];
  for (const line of (notes ?? "").split("\n")) {
    const text = line.replace(/^\s*(#+|[-*])\s+/, "").replace(/\*\*|`/g, "").trim();
    if (!text) continue;
    const heading = /^\s*#/.test(line);
    const last = lines.at(-1);
    // A long entry goes on in the next line.
    if (!heading && !/^\s*[-*]\s/.test(line) && last && !last.heading) last.text += " " + text;
    else lines.push({ heading, text });
  }
  return lines;
}
