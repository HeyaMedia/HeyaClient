import { cleanup, computed, effect, signal, untracked } from "nsh";
import { current } from "../store";

/**
 * The rows of a front page: the ones in sight at once, and the others one after the
 * other right behind them. Building all rows in one go holds the window for a second
 * or more. A page that opens further down needs its full height, so it gets them all.
 */
export function rowsInTurn<T>(rows: () => readonly T[], first = 2) {
  const count = signal((untracked(current).offsets.page ?? 0) > 0 ? Infinity : first);
  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const built = count();
    if (built === Infinity || rows().length === 0) return;
    const all = rows().length;
    clearTimeout(timer);
    timer = setTimeout(() => count.set(built >= all ? Infinity : built + 1), 16);
  });
  cleanup(() => clearTimeout(timer));
  return computed(() => count() >= rows().length ? rows() : rows().slice(0, count()));
}
