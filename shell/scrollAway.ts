// The slim bar of the phone layout goes away while a page scrolls down, and comes back on the
// way up. Pages report where they are; the frame moves.
import { signal, untracked } from "nsh";

/** The bar above the pages is out of the way. */
export const barAway = signal(false);
let last = 0;
/** A page scrolled to `y` of `max`. Small steps and the bounce at both ends do not count. */
export function scrolledTo(y: number, max: number) {
  const by = y - last;
  if (y < 40) {
    last = y;
    showBar();
  } else if (Math.abs(by) >= 14 && y <= max) {
    last = y;
    // A page with little to scroll keeps its bar.
    const away = by > 0 && max > 160;
    if (untracked(barAway) !== away) barAway.set(away);
  }
}
/** A new page starts with its bar. */
export function showBar() {
  if (untracked(barAway)) barAway.set(false);
}
