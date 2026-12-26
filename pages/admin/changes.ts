import { signal, untracked } from "nsh";
import { describe } from "../../api/client";
import type { outcome } from "./parts";

export type Say = ReturnType<typeof outcome>;

/** One change at a time. The page reports how it ended and reads the state again. */
export function changes(say: Say, refresh: () => unknown) {
  const busy = signal("");
  return {
    busy,
    run: async (id: string, work: () => Promise<string>) => {
      if (untracked(busy)) return;
      busy.set(id);
      try {
        say.say(await work());
      } catch (e) {
        say.say(describe(e), "poor");
      } finally {
        busy.set("");
        void refresh();
      }
    },
  };
}

/** The usual steps, with the current value when it is none of them. */
export const steps = (usual: number[], value: number) =>
  usual.includes(value) ? usual : [...usual, value].sort((a, b) => a - b);
