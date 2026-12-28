import { cleanup, signal } from "nsh";

// One Escape for the whole app. Each open overlay registers how it closes,
// and Escape closes the newest one only. With none open, `closeTopmost` reports
// false and the caller goes back instead.

type Entry = { close: () => void; when?: () => boolean };

const stack: Entry[] = [];
/** Counts each change. The length alone hides that one overlay replaced another. */
const changes = signal(0);

/**
 * Closes the calling overlay on Escape while it is mounted; the registration
 * ends with the component. `when` skips it while false, so Escape reaches the
 * overlay below (a menu that is open only part of the time).
 */
export function onEscape(close: () => void, opts?: { when?: () => boolean }): void {
  const entry: Entry = { close, when: opts?.when };
  stack.push(entry);
  changes.update((n) => n + 1);
  cleanup(() => {
    const at = stack.indexOf(entry);
    if (at < 0) return;
    stack.splice(at, 1);
    changes.update((n) => n + 1);
  });
}

/** Closes the topmost overlay; false when no overlay is open. */
export function closeTopmost(): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    if (entry.when && !entry.when()) continue;
    entry.close();
    return true;
  }
  return false;
}

/** Whether an overlay is registered (reactive). */
export const overlayOpen = () => changes() > 0 && stack.length > 0;

/** Whether an overlay is open now. One that is mounted and closed does not count (reactive). */
export const overlayShown = () =>
  changes() > 0 && stack.some((entry) => !entry.when || entry.when());
