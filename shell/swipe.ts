import type { WheelEvent } from "nsh";

// Postroom's precise two-finger gesture. Ignore mouse notches and count
// momentum with the same gesture. Horizontal media rails own their scroll.
export const swipePause = 250;
export function swipeHistory(back: () => void, forward: () => void, now = Date.now) {
  let x = 0,
    y = 0,
    last = 0,
    done = false;
  return (e: Pick<WheelEvent, "delta" | "deltaMode">, overRail = false) => {
    if (e.deltaMode !== "points") return;
    const at = now();
    if (at - last > swipePause) {
      x = 0;
      y = 0;
      done = false;
    }
    last = at;
    if (overRail) done = true;
    if (done) return;
    x += e.delta.x;
    y += e.delta.y;
    if (Math.abs(x) < 120 || Math.abs(x) < 3 * Math.abs(y)) return;
    done = true;
    if (x < 0) back();
    else forward();
  };
}
