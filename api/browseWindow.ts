/** A server library as one list as long as the library. The first page says
 * how many titles match, so the list has its full height from the start;
 * the rows of pages not read yet are holes. The list reads the pages it
 * shows and one viewport on either side, a jump reads the page it lands on
 * (never the pages before it), and pages far from view are let go again.
 * A large list may show its titles before the server has counted it. It then
 * is as long as its loaded pages until the count is there. */
import { batch, cleanup, computed, effect, type ReadonlyListSource, signal, untracked } from "nsh";
import { describe, failure, sessionVersion } from "./client";
import {
  browse,
  browseGeneration,
  type BrowseQuery,
  browseRevision,
  countPage,
  noteProgress,
  type PageModel,
  rememberedPage,
  withTotals,
} from "./catalog";
import { keptRuns } from "./kept";

/** Rows per page when the query names no `limit`. */
export const pageSize = 60;
// About 1,400 rows stay loaded; the rest of a large library are holes.
const keptPages = 24;
// Pages read at once.
const parallel = 3;
// Someone who picks one filter after the other waits for no count in between.
const countAfter = 150;

/** The rows as an immutable snapshot: loaded pages, and holes (undefined)
 * between them. A page that loads replaces only its own rows. */
export class Window<T> implements ReadonlyListSource<T | undefined> {
  constructor(
    readonly length: number,
    private readonly pages: ReadonlyMap<number, readonly T[]> = new Map(),
    readonly size = pageSize,
    private base?: Window<T>,
    private readonly span?: readonly [number, number, number],
  ) {
    // Only the snapshot just before is compared, so earlier ones can go.
    if (base) base.base = undefined;
  }
  at(index: number) {
    return this.pages.get(Math.floor(index / this.size))?.[index % this.size];
  }
  spliceFrom(
    previous: readonly (T | undefined)[] | ReadonlyListSource<T | undefined>,
  ): readonly [number, number, number] | undefined {
    return previous === this.base ? this.span : undefined;
  }
  /** The loaded rows from `start` to `end`, without the holes, for a queue. */
  slice(start = 0, end = this.length) {
    const rows: T[] = [];
    for (let i = Math.max(0, start); i < Math.min(end, this.length); i++) {
      const row = this.at(i);
      if (row !== undefined) rows.push(row);
    }
    return rows;
  }
  /** The place of the first loaded row that fits. */
  find(fits: (row: T) => boolean): number | undefined {
    for (const [page, rows] of this.pages) {
      const at = rows.findIndex(fits);
      if (at >= 0) return page * this.size + at;
    }
  }
  /** Every loaded row, in order. Quick also where the list has hundreds of thousands. */
  loaded() {
    return [...this.pages.keys()].sort((a, b) => a - b).flatMap((page) => this.pages.get(page)!);
  }
  /** The loaded rows around `index` without a hole between them, and the place of the first. */
  around(index: number): { start: number; rows: T[] } {
    let from = Math.floor(index / this.size);
    let to = from;
    if (!this.pages.has(from)) return { start: index, rows: [] };
    while (this.pages.has(from - 1)) from--;
    // A short page ends the run: what follows it would sit at the wrong place.
    while (this.pages.get(to)!.length === this.size && this.pages.has(to + 1)) to++;
    const rows: T[] = [];
    for (let page = from; page <= to; page++) rows.push(...this.pages.get(page)!);
    return { start: from * this.size, rows };
  }
}

interface Run<T> {
  key: string;
  version: number;
  query: BrowseQuery;
  size: number;
  first?: PageModel;
  /** The matches the first page counts; unknown from a server that does not count them. */
  total?: number;
  /** Without a total, the offset of the next page, or null after the last. */
  next: number | null;
  pages: Map<number, T[]>;
  /** Pages read again after the catalog changed. Their old rows show until then. */
  stale: Set<number>;
  busy: Set<number>;
  failed: Map<number, string>;
  /** The first page whose matches are being counted. */
  counting?: PageModel;
  /** Ignores an answer that arrives after its request was abandoned. */
  token: number;
  /** Ends its requests when nothing waits for them. */
  stop?: AbortController;
  /** The catalog revision the rows came from. */
  content: number;
  /** The rows the list showed last. */
  view: { first: number; last: number };
}
const blank = <T>(key: string, version: number, query: BrowseQuery, content: number): Run<T> => ({
  key,
  version,
  query,
  size: Number(query.limit) || pageSize,
  next: 0,
  pages: new Map(),
  stale: new Set(),
  busy: new Set(),
  failed: new Map(),
  token: 0,
  content,
  view: { first: 0, last: 0 },
});

// A history entry keeps its rows, so Back shows the same rows at the same
// place without reading them again. Only the latest few lists stay.
const kept = keptRuns<Run<unknown>>();

// What each library offered last: its filters and orders stand while a new list is counted.
const offered = new Map<string, PageModel["options"]>();
const scopeOf = (q: BrowseQuery) =>
  JSON.stringify([untracked(sessionVersion), q.group, q.library_id, q.genre]);
function lastOptions(q: BrowseQuery) {
  return offered.get(scopeOf(q));
}

/** Gives another history entry the rows of `from`: the same list in another look. */
export function handOn(from: object, to: object) {
  const run = kept.get(from);
  if (!run?.first || from === to) return;
  kept.keep(to, {
    ...run,
    pages: new Map(run.pages),
    stale: new Set(run.stale),
    busy: new Set(),
    failed: new Map(),
    counting: undefined,
    token: 0,
    stop: undefined,
    view: { first: 0, last: 0 },
  });
}

export interface BrowseWindowOptions<T> {
  /** The browse query without an offset; its `limit` is the page size. Undefined loads nothing. */
  query: () => BrowseQuery | undefined;
  /** The rows of one page, in the server's order, and the query that read it. */
  pick: (model: PageModel, query: BrowseQuery) => readonly T[];
  /** The history entry that keeps the rows for Back. */
  place?: object;
}
export type BrowseWindow<T> = ReturnType<typeof useBrowseWindow<T>>;

/** Loads the first page on mount, then the pages the list shows (`show`)
 * or jumps to (`jump`). A new query or session starts again, and answers
 * for an earlier one are ignored. */
export function useBrowseWindow<T>(p: BrowseWindowOptions<T>) {
  const rows = signal(new Window<T>(0));
  const first = signal<PageModel | undefined>();
  const loading = signal(false);
  const problem = signal("");
  const failed = signal("");
  const more = signal(false);
  // A refresh publishes new objects for the same rows. A view that chooses
  // between branches reads these instead, so its list stays mounted.
  const ready = computed(() => !!first());
  const filled = computed(() => rows().length > 0);
  const criteria = computed(() => p.query());
  let run: Run<T> | undefined;
  const content = () => browseRevision(run?.query, run?.first?.page);
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Where the list was when pages were last read.
  let settled: number | undefined;
  const live = (r: Run<T>, token: number) =>
    alive && run === r && r.token === token && untracked(sessionVersion) === r.version;

  // Without a total the list grows a page at a time, as useBrowseList's does.
  function length(r: Run<T>) {
    if (r.total != null) return r.total;
    let n = 0;
    for (let page = 0; r.pages.has(page); page++) n += r.pages.get(page)!.length;
    return n;
  }
  /** Shows the run's rows. `span` names the only rows that changed since the last snapshot. */
  function publish(r: Run<T>, span?: readonly [number, number, number] | false) {
    const shown = untracked(rows);
    const n = length(r);
    if (r.first?.options) offered.set(scopeOf(r.query), r.first.options);
    batch(() => {
      if (span !== false) {
        const base = span && shown.length === n && shown.size === r.size ? shown : undefined;
        rows.set(new Window(n, new Map(r.pages), r.size, base, base && span));
      }
      first.set(r.first);
      loading.set(!r.first && !r.failed.has(0));
      problem.set(r.first ? "" : r.failed.get(0) ?? "");
      failed.set(r.first ? [...r.failed.values()][0] ?? "" : "");
      more.set(!!r.first && r.total == null && r.busy.size > 0);
    });
  }
  /** The pages in view and a viewport either side, the nearest first. */
  function wanted(r: Run<T>) {
    if (!r.first) return [0];
    const n = length(r);
    const { first: top, last } = r.view;
    const reach = Math.max(1, last - top + 1);
    const from = Math.floor(Math.max(0, top - reach) / r.size);
    const to = Math.floor(Math.max(0, Math.min(n - 1, last + reach)) / r.size);
    const middle = (top + last) / 2;
    const away = (page: number) => Math.abs(page * r.size + r.size / 2 - middle);
    const pages: number[] = [];
    for (let page = from; page <= to && page * r.size < n; page++) pages.push(page);
    return pages.sort((a, b) => away(a) - away(b));
  }
  function pump(r: Run<T>) {
    const now = untracked(content);
    if (r.first && now > r.content && !r.failed.has(0)) {
      if (!r.busy.size) load(r, 0, true);
      return;
    }
    if (r.first?.page?.totals_pending && !r.counting && !r.failed.has(0)) count(r, r.first);
    for (const page of wanted(r)) {
      if (r.busy.size >= parallel) return;
      if ((r.pages.has(page) && !r.stale.has(page)) || r.busy.has(page) || r.failed.has(page)) {
        continue;
      }
      load(r, page);
    }
  }
  function count(r: Run<T>, model: PageModel) {
    const token = r.token;
    const current = () => live(r, token) && r.counting === model;
    r.counting = model;
    r.stop ??= new AbortController();
    const { signal } = r.stop;
    setTimeout(() => {
      if (!current()) return;
      void countPage(r.query, model, signal)
        .then((counted) => {
          if (!current() || r.first !== model) return;
          r.first = counted;
          r.total = counted.total ?? undefined;
          publish(r);
        })
        .catch((e) => {
          if (!current() || r.first !== model) return;
          r.failed.set(0, describe(e));
          publish(r, false);
        })
        .finally(() => {
          if (!current()) return;
          r.counting = undefined;
          pump(r);
        });
    }, countAfter);
  }
  // Lets the far pages go; the first page stays for its counts and letters.
  function evict(r: Run<T>) {
    if (r.pages.size <= keptPages) return false;
    const middle = (r.view.first + r.view.last) / 2 / r.size;
    const far = [...r.pages.keys()].filter((page) => page > 0).sort((a, b) =>
      Math.abs(b - middle) - Math.abs(a - middle)
    );
    for (const page of far.slice(0, r.pages.size - keptPages)) r.pages.delete(page);
    return true;
  }
  function load(r: Run<T>, page: number, refreshing = false) {
    const token = r.token;
    const at = page * r.size;
    r.busy.add(page);
    r.failed.delete(page);
    if (r.first && r.total == null) publish(r, false);
    const query: BrowseQuery = { ...r.query, offset: at, limit: r.size };
    if (!page && query.view === "library") query.later = true;
    r.stop ??= new AbortController();
    void browse(query, r.stop.signal)
      .then((model) => {
        if (!live(r, token)) return;
        noteProgress(model);
        const before = length(r);
        const got = [...p.pick(model, query)];
        r.pages.set(page, got);
        r.stale.delete(page);
        if (!page) {
          const shown = refreshing ? r.first : undefined;
          // The filters of the list before this one stay in reach until its own are there.
          r.first = !model.page?.totals_pending
            ? model
            : withTotals(model, shown?.page ?? { options: lastOptions(r.query) }, false);
          r.total = r.first.total ?? undefined;
          r.content = browseGeneration(model.page, r.query) ?? r.content;
          if (refreshing) {
            // Every page keeps its rows until the list shows it again.
            r.stale = new Set([...r.pages.keys()].filter((p) => p > 0));
            r.failed.clear();
          }
        }
        if (r.total == null) {
          const next = model.page?.next_offset;
          r.next = next != null && next > at ? next : null;
        }
        r.busy.delete(page);
        const span = Math.min(r.size, length(r) - at);
        const same = page > 0 && before === length(r) && !evict(r);
        publish(r, same && span > 0 ? [at, span, span] : undefined);
      })
      .catch((e) => {
        if (!live(r, token)) return;
        if (refreshing && [401, 403, 404].includes(failure(e).status)) {
          r.first = undefined;
          r.total = undefined;
          r.next = 0;
          r.pages.clear();
          publish(r);
        }
        r.failed.set(page, describe(e));
      })
      .finally(() => {
        if (r.token !== token) return;
        if (!r.busy.delete(page) || !live(r, token)) return;
        publish(r, false);
      })
      .finally(() => {
        if (live(r, token)) pump(r);
      });
  }
  function abandon(r: Run<T>) {
    r.token++;
    r.stop?.abort();
    r.stop = undefined;
    r.busy.clear();
    r.counting = undefined;
  }
  function begin(input: BrowseQuery, version: number) {
    const key = JSON.stringify(input);
    if (run && run.key === key && run.version === version) return;
    if (run) abandon(run);
    clearTimeout(timer);
    timer = undefined;
    settled = undefined;
    const saved = p.place ? (kept.get(p.place) as Run<T> | undefined) : undefined;
    if (saved && saved.key === key && saved.version === version && saved.first) {
      run = saved;
      saved.failed.clear();
      publish(saved);
      if (untracked(content) > saved.content || saved.first.page?.totals_pending) pump(saved);
      return;
    }
    const r = blank<T>(key, version, input, untracked(() => browseRevision(input)));
    run = r;
    if (p.place) kept.keep(p.place, r);
    // The answer from the last visit shows until the new one is there.
    const last = rememberedPage(input);
    if (last) {
      r.first = last.model;
      r.total = last.model.page?.total ?? undefined;
      r.content = browseGeneration(last.model.page, input) ?? r.content;
      r.pages.set(0, [...p.pick(last.model, input)]);
      if (r.total == null) r.next = last.model.page?.next_offset ?? null;
      publish(r);
      if (last.old || untracked(content) > r.content) load(r, 0, true);
      return;
    }
    publish(r);
    load(r, 0);
  }
  // A list that moves a long way at once (a dragged scroll bar, a fling)
  // waits until it slows down, so it reads only where it stops.
  function settle() {
    timer = undefined;
    const r = run;
    if (!r?.first) return;
    const moved = Math.abs(r.view.first - (settled ?? r.view.first));
    settled = r.view.first;
    if (moved > r.size * 2) timer = setTimeout(settle, 100);
    else pump(r);
  }

  // Back restores the kept rows before the first frame, so the list opens
  // at its saved offset.
  const initial = untracked(criteria);
  if (initial) begin(initial, untracked(sessionVersion));
  effect(() => {
    const input = criteria();
    const version = sessionVersion();
    if (input) untracked(() => begin(input, version));
  });
  effect(() => {
    const now = content();
    untracked(() => {
      if (run?.first && now > run.content) {
        run.failed.delete(0);
        pump(run);
      }
    });
  });
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
    if (run?.busy.size || run?.counting) abandon(run);
  });
  return {
    /** One row per match; undefined for a row whose page has not loaded. */
    rows,
    first,
    /** The first page has arrived. Views branch on this, never on `first`. */
    ready,
    /** There are rows. Views branch on this, never on their number. */
    filled,
    /** The titles are there and their number is not. Every loaded row is then not every row. */
    uncounted: computed(() => !!first()?.page?.totals_pending),
    /** The first page is on its way. */
    loading,
    /** The first page failed. */
    problem,
    /** A later page failed; `retry` reads it again. */
    failed,
    /** A server without counts is reading its next page. */
    more,
    /** The list shows rows `top` to `last`: reads their pages and those a viewport away. */
    show: (top: number, last: number) => {
      const r = run;
      if (!r?.first) return;
      r.view = { first: top, last: Math.max(top, last) };
      if (timer) return;
      if (settled === undefined || Math.abs(top - settled) <= r.size) {
        settled = top;
        pump(r);
      } else timer = setTimeout(settle, 100);
    },
    /** The list jumps to row `index`: reads its page at once. */
    jump: (index: number) => {
      const r = run;
      if (!r?.first) return;
      const shown = r.view.last - r.view.first;
      r.view = { first: index, last: index + shown };
      settled = index;
      clearTimeout(timer);
      timer = undefined;
      pump(r);
    },
    /** A server without counts: reads the next page at the end of the list. */
    loadMore: () => {
      const r = run;
      if (!r?.first || r.total != null || r.next == null || r.busy.size || r.failed.size) return;
      if (untracked(content) > r.content) pump(r);
      else load(r, Math.floor(r.next / r.size));
    },
    retry: () => {
      const r = run;
      if (!r) return;
      if (!r.first) {
        // Also drops a request that hangs.
        abandon(r);
        r.failed.delete(0);
        publish(r, false);
        load(r, 0);
        return;
      }
      r.failed.clear();
      publish(r, false);
      pump(r);
    },
  };
}
