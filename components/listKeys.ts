import { effect, keymap, untracked } from "nsh";
import { overlayOpen } from "./Escape";

/** Home and End lead to the first and the last row of the page's list, wherever the focus is.
 * A text field and an open dialog keep the keys. */
export function useEndKeys(length: () => number, go: (index: number) => void) {
  const to = (last: boolean) => () => {
    const rows = untracked(length);
    if (rows && !untracked(overlayOpen)) go(last ? rows - 1 : 0);
  };
  effect(() => keymap.bind({ home: to(false), end: to(true) }, { when: "notEditing" }));
}
