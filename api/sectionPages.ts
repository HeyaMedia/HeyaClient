/** A Home or dashboard section past the items its page lists. Home and the
 * dashboards send each section's first items; `more` reads the section's next
 * page and appends it in the server's order until the server has no more.
 * Rows of another catalog revision never join them: a page that answers for
 * a newer revision waits until the listing page has read it too. */
import { batch, cleanup, computed, effect, signal, untracked } from "nsh";
import { fixtures, sessionVersion } from "./client";
import {
  browse,
  browseGeneration,
  type BrowsePage,
  type BrowseQuery,
  home,
  noteProgress,
  type PageModel,
  refresh,
} from "./catalog";

/** Items in each page after the first. */
export const sectionPage = 24;

interface Run<T> {
  key: string;
  /** The catalog revision of the rows. */
  content?: string;
  generation?: number;
  head: readonly T[];
  rest: T[];
  /** The offset of the next page, or null after the last. */
  next: number | null;
  busy: boolean;
  /** Ignores an answer that arrives after its request was abandoned. */
  token: number;
  failures: number;
  /** A page answered for a newer revision than the rows. */
  stale?: boolean;
}

// A history entry keeps its rails' rows, so Back shows them at the same
// place without reading them again. Only the latest few entries keep theirs.
const kept = new WeakMap<object, Map<string, Run<unknown>>>();
const keptOrder: object[] = [];
function keep(place: object, run: Run<unknown>) {
  const runs = kept.get(place) ?? new Map<string, Run<unknown>>();
  runs.set(run.key, run);
  kept.set(place, runs);
  const at = keptOrder.indexOf(place);
  if (at >= 0) keptOrder.splice(at, 1);
  keptOrder.push(place);
  if (keptOrder.length > 6) kept.delete(keptOrder.shift()!);
}
// The newer revision Home was last asked to read, so many rails ask once.
let nudged: string | undefined;

export interface SectionPagesOptions<T> {
  /** The section's browse query without an offset. Undefined reads no more. */
  query: () => BrowseQuery | undefined;
  /** The section's items on the page that lists it. */
  head: () => readonly T[];
  /** The page that supplied the head and its revision. */
  page: () => BrowsePage | undefined;
  /** How many items the section has. */
  total: () => number;
  /** The items of one section page, in the server's order. */
  pick: (model: PageModel) => readonly T[];
  /** An item's stable ID. An item a later page repeats shows once. */
  key: (row: T) => string;
  /** The history entry that keeps the rows for Back. */
  place?: object;
  /** The order follows what the listener does, as in Continue watching. */
  live?: () => boolean;
}

/** The section's rows so far, whether they are all, and `more` to read the next page. */
export function useSectionPages<T>(p: SectionPagesOptions<T>) {
  const rows = signal<readonly T[]>([]);
  const done = signal(true);
  let run: Run<T> | undefined;
  let alive = true;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const live = (r: Run<T>, token: number) => alive && run === r && r.token === token;
  const query = () => (untracked(fixtures) ? undefined : untracked(p.query));
  const fresh = (key: string, head: readonly T[], page?: BrowsePage): Run<T> => ({
    key,
    content: page?.revision?.content,
    generation: browseGeneration(page, query()),
    head,
    rest: [],
    next: query() && head.length < untracked(p.total) ? head.length : null,
    busy: false,
    token: 0,
    failures: 0,
  });

  // Rows keep their places while the page is open. Items that join in front
  // of them wait for the next visit, and later pages still join at the end.
  let order: { key: string; rows: readonly T[] } | undefined;
  function steady(key: string, next: readonly T[]) {
    const before = order?.key === key ? order.rows : [];
    let result = next;
    if (before.length && !untracked(() => p.live?.())) {
      const known = new Set(before.map(p.key));
      const end = next.findLastIndex((row) => known.has(p.key(row)));
      if (end >= 0) {
        const fresh = new Map(next.map((row) => [p.key(row), row]));
        // As many rows as joined can have moved past the end of the list.
        const joined = next.slice(0, end).filter((row) => !known.has(p.key(row))).length;
        result = [
          ...before.flatMap((row, i) =>
            fresh.get(p.key(row)) ?? (i >= before.length - joined ? row : [])
          ),
          ...next.slice(end + 1),
        ];
      }
    }
    order = { key, rows: result };
    return result;
  }
  function publish(r: Run<T>) {
    const shown = new Set(r.head.map(p.key));
    batch(() => {
      rows.set(steady(
        r.key,
        r.rest.length ? [...r.head, ...r.rest.filter((row) => !shown.has(p.key(row)))] : r.head,
      ));
      done.set(r.next == null);
    });
  }
  function append(r: Run<T>, model: PageModel, at: number) {
    noteProgress(model);
    const seen = new Set([...r.head, ...r.rest].map(p.key));
    for (const row of p.pick(model)) {
      const id = p.key(row);
      if (seen.has(id)) continue;
      seen.add(id);
      r.rest.push(row);
    }
    const next = model.page?.next_offset;
    r.next = next != null && next > at ? next : null;
  }
  function abandon(r: Run<T>) {
    r.token++;
    r.busy = false;
    clearTimeout(retry);
    retry = undefined;
  }
  const sameScope = (r: Run<T>, page?: BrowsePage) =>
    r.generation === browseGeneration(page, query());

  function canAppend(r: Run<T>, page?: BrowsePage) {
    const content = page?.revision?.content;
    // The global fingerprint also advances on changes outside this rail.
    // A new fingerprint is safe once Home has accounted for its scope.
    return sameScope(r, page) &&
      (content === r.content || content === untracked(home).page?.revision?.content);
  }

  function load(r: Run<T>) {
    const input = query();
    if (!input || r.busy || retry || r.stale || r.next == null) return;
    const at = r.next;
    const token = r.token;
    r.busy = true;
    void browse({ ...input, offset: at, limit: sectionPage })
      .then((model) => {
        if (!live(r, token)) return;
        r.failures = 0;
        const content = model.page?.revision?.content;
        if (canAppend(r, model.page)) return append(r, model, at);
        // The catalog changed: Home reads it, and the listing page then
        // brings this rail the new revision.
        r.stale = true;
        if (content && content !== r.content && nudged !== content) {
          nudged = content;
          void refresh();
        }
      })
      .catch(() => {
        if (!live(r, token)) return;
        // Try again quietly, waiting longer after each failure.
        r.failures++;
        retry = setTimeout(() => {
          retry = undefined;
          if (live(r, token)) load(r);
        }, Math.min(30000, 1000 * 2 ** r.failures));
      })
      .finally(() => {
        if (r.token !== token) return;
        r.busy = false;
        if (live(r, token)) untracked(() => sync(...read()));
      });
  }
  // Read the loaded pages again before swapping rows. Keep the current
  // rail in place while a later revision or a retry is on its way.
  async function reload(r: Run<T>, head: readonly T[], page?: BrowsePage) {
    abandon(r);
    const token = r.token;
    r.busy = true;
    const next = fresh(r.key, head, page);
    const input = query();
    const until = r.next ?? (r.head.length + r.rest.length);
    try {
      while (input && next.next != null && next.next < until) {
        const at = next.next;
        const model = await browse({ ...input, offset: at, limit: sectionPage });
        if (!live(r, token)) return;
        if (!canAppend(next, model.page)) throw new Error("stale_section_page");
        append(next, model, at);
      }
    } catch {
      if (!live(r, token)) return;
      r.busy = false;
      r.failures++;
      retry = setTimeout(() => {
        retry = undefined;
        if (live(r, token)) untracked(() => sync(...read()));
      }, Math.min(30000, 1000 * 2 ** r.failures));
      return;
    }
    if (!live(r, token)) return;
    const latest = untracked(read);
    if (r.key !== latest[0] || !sameScope(next, latest[2])) {
      r.busy = false;
      sync(...latest);
      return;
    }
    next.head = latest[1];
    next.content = latest[2]?.revision?.content;
    adopt(next);
  }
  function adopt(r: Run<T>) {
    run = r;
    if (p.place) keep(p.place, r as Run<unknown>);
    publish(r);
  }
  function sync(key: string, head: readonly T[], page?: BrowsePage) {
    if (run?.key !== key) {
      if (run) abandon(run);
      run = p.place ? (kept.get(p.place)?.get(key) as Run<T> | undefined) : undefined;
      if (!run) return adopt(fresh(key, head, page));
      publish(run);
    }
    const r = run;
    if (sameScope(r, page)) {
      // An unrelated catalog change updates the head without rereading pages.
      const content = page?.revision?.content;
      if (content !== r.content) {
        r.content = content;
        r.stale = false;
      }
      r.head = head;
      publish(r);
    } else if (!r.busy) {
      if (r.rest.length) void reload(r, head, page);
      else adopt(fresh(key, head, page));
    }
  }

  // Back restores the kept rows before the first frame, so the rail opens at
  // its saved offset. The head is read once per change of the listing page.
  const head = computed(() => p.head());
  const read = () => {
    const input = fixtures() ? undefined : p.query();
    return [JSON.stringify(input ?? null) + "|" + sessionVersion(), head(), p.page()] as const;
  };
  untracked(() => sync(...read()));
  effect(() => {
    const current = read();
    untracked(() => sync(...current));
  });
  cleanup(() => {
    alive = false;
    if (run) abandon(run);
  });
  return {
    rows,
    /** The server has no more items in the section. */
    done,
    /** Reads the next page, unless one is on its way. */
    more: () => {
      if (run) load(run);
    },
  };
}
