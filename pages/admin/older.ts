import { batch, signal, untracked } from "nsh";
import { describe } from "../../api/client";

/** The entries before the newest ones, a page at a time. The newest are read on their own. */
export function olderPages<T>(p: {
  size: number;
  /** Reads the entries before this one. */
  read: (last: T) => Promise<T[]>;
  /** What the page shows now, newest first. */
  shown: () => readonly T[];
  /** Whether there may be older ones before any were read. Left out: yes. */
  begins?: () => boolean;
}) {
  const rows = signal<T[]>([]);
  const full = signal<boolean | undefined>(undefined);
  const busy = signal(false);
  const error = signal("");
  // An answer to an earlier filter does not belong under the new one.
  let version = 0;
  return {
    rows,
    busy,
    error,
    more: () => full() ?? p.begins?.() ?? true,
    async load() {
      const last = untracked(p.shown).at(-1);
      if (!last || untracked(busy)) return;
      const mine = version;
      busy.set(true);
      error.set("");
      try {
        const page = await p.read(last);
        if (mine !== version) return;
        batch(() => {
          rows.update((all) => [...all, ...page]);
          full.set(page.length === p.size);
        });
      } catch (e) {
        if (mine === version) error.set(describe(e));
      } finally {
        if (mine === version) busy.set(false);
      }
    },
    /** Starts over, as after a new filter. */
    reset() {
      version++;
      batch(() => {
        rows.set([]);
        full.set(undefined);
        busy.set(false);
        error.set("");
      });
    },
  };
}
