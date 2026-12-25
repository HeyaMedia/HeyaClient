import { batch, cleanup, signal, untracked } from "nsh";
import type { FacetPage } from "../api/facets";

/** The values of a filter, page by page, for a list with a search field above it. */
export function facetValues(
  read: (words: string, offset: number) => Promise<FacetPage>,
  /** The first page, when the caller has it already. */
  initial?: FacetPage,
) {
  const values = signal(initial?.values ?? []);
  const next = signal<number | null>(initial ? initial.next : 0);
  const loading = signal(false);
  const failed = signal(false);
  const words = signal("");
  // Answers to an earlier search are dropped.
  let version = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    version++;
    clearTimeout(timer);
  });
  async function load() {
    const offset = untracked(next);
    if (offset == null) return;
    const mine = version;
    batch(() => {
      loading.set(true);
      failed.set(false);
    });
    try {
      const page = await read(untracked(words), offset);
      if (mine !== version) return;
      const known = new Map(untracked(values).map((v) => [v.id, v]));
      for (const v of page.values) if (!known.has(v.id)) known.set(v.id, v);
      batch(() => {
        values.set([...known.values()]);
        next.set(page.next != null && page.next > offset ? page.next : null);
      });
    } catch {
      if (mine === version) failed.set(true);
    } finally {
      if (mine === version) loading.set(false);
    }
  }
  return {
    values,
    next,
    loading,
    failed,
    words,
    /** Reads the next page, or the same one again after a failure. */
    more() {
      if (!untracked(loading)) void load();
    },
    search(text: string) {
      if (text === untracked(words)) return;
      version++;
      clearTimeout(timer);
      batch(() => {
        words.set(text);
        values.set([]);
        next.set(0);
        loading.set(true);
        failed.set(false);
      });
      timer = setTimeout(() => void load(), 160);
    },
  };
}
