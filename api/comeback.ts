// Whether the server is back, for what failed while it was away.
import { cleanup, effect, lifecycle, untracked } from "nsh";
import { link, request } from "./client";

const every = 5000;
/** Failed views on the screen. One question serves all of them. */
let waiting = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
function ask() {
  if (timer || !waiting) return;
  timer = setTimeout(async () => {
    // Any answer sets `link`, and that wakes the views.
    if (untracked(link) === "offline" && untracked(lifecycle) !== "background") {
      await request("GET", "/v1/browse/revision").catch(() => undefined);
    }
    timer = undefined;
    ask();
  }, every);
}

/** Calls `again` when a server that was away answers again. For a view that shows a failure. */
export function useComeback(again: () => void) {
  let away = false;
  let alive = true;
  waiting++;
  ask();
  effect(() => {
    const state = link();
    const back = away && state === "online";
    away = state === "offline";
    // After the answer that brought the news, and outside this effect.
    if (back) setTimeout(() => alive && again(), 0);
  });
  cleanup(() => {
    alive = false;
    waiting--;
  });
}
