// One question at a time whose answer comes as a whole, and that can be stopped.
import { cleanup, computed, signal, untracked } from "nsh";
import { failure } from "../api/client";

export function asking<T>(
  ask: (signal: AbortSignal) => Promise<T>,
  /** What to say for the code of a failure. */
  trouble: (code: string | undefined) => string,
) {
  const answer = signal<T | undefined>(undefined);
  const problem = signal("");
  const now = signal<AbortController | undefined>(undefined);
  const stop = () => {
    untracked(now)?.abort();
    now.set(undefined);
  };
  cleanup(stop);
  const run = async () => {
    if (untracked(now)) return;
    const mine = new AbortController();
    now.set(mine);
    problem.set("");
    answer.set(undefined);
    try {
      const value = await ask(mine.signal);
      if (untracked(now) === mine) answer.set(value);
    } catch (e) {
      if (untracked(now) === mine) problem.set(trouble(failure(e).code));
    } finally {
      if (untracked(now) === mine) now.set(undefined);
    }
  };
  return { busy: computed(() => !!now()), answer, problem, run, stop };
}
