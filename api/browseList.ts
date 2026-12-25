/** Server lists that grow as they scroll. Each /v1/browse page appends to
 * one list in the server's order. The server keeps membership and order,
 * so a list never reads more of a library than someone scrolled to. */
import { batch, cleanup, computed, effect, type ReadonlyListSource, signal, untracked } from "nsh";
import { describe, failure, fixtures, sessionVersion } from "./client";
import {
  browse,
  browseGeneration,
  type BrowsePage,
  type BrowseQuery,
  browseRevision,
  build,
  noteProgress,
  type PageModel,
  rememberedPage,
} from "./catalog";

/** Loaded rows as an append-only snapshot. A page adds rows without copying
 * the earlier ones, and a List reads only the rows it shows. */
export class Rows<T> implements ReadonlyListSource<T> {
  readonly length: number;
  private readonly all: T[];
  constructor(all: T[] = [], length = all.length) {
    this.all = all;
    this.length = length;
  }
  at(index: number) {
    return this.all[index];
  }
  spliceFrom(
    previous: readonly T[] | ReadonlyListSource<T>,
  ): readonly [number, number, number] | undefined {
    return previous instanceof Rows && previous.all === this.all && previous.length <= this.length
      ? [previous.length, 0, this.length - previous.length]
      : undefined;
  }
  /** A copy of the rows, for a queue or a filter. */
  slice(start = 0, end = this.length) {
    return this.all.slice(start, Math.min(end, this.length));
  }
}

interface Run<T> {
  key: string;
  version: number;
  query: BrowseQuery;
  all: T[];
  ids: Set<string>;
  /** The offset of the next page, or null after the last page. */
  next: number | null;
  first?: PageModel;
  /** The catalog revision the rows came from. */
  content: number;
  busy: boolean;
  /** Ignores an answer that arrives after its request was abandoned. */
  token: number;
  /** Ends its requests when nothing waits for them. */
  stop?: AbortController;
  problem?: string;
  /** Reloads up to this offset before it shows, to return to a place whose rows were let go. */
  until?: number;
}
const blank = <T>(key: string, version: number, query: BrowseQuery, content: number): Run<T> => ({
  key,
  version,
  query,
  all: [],
  ids: new Set(),
  next: 0,
  content,
  busy: false,
  token: 0,
});

// A history entry keeps its rows, so Back shows the same rows at the same
// place without reading them again. Only the latest few lists stay.
const kept = new WeakMap<object, Run<unknown>>();
const keptOrder: object[] = [];
function keep(place: object, run: Run<unknown>) {
  kept.set(place, run);
  const at = keptOrder.indexOf(place);
  if (at >= 0) keptOrder.splice(at, 1);
  keptOrder.push(place);
  if (keptOrder.length > 6) kept.delete(keptOrder.shift()!);
}
// How far each place had loaded, for when its rows were let go. A reload
// stops at ten pages.
const reached = new WeakMap<object, { key: string; until: number }>();

export interface BrowseListOptions<T> {
  /** The browse query without an offset. Undefined loads nothing. */
  query: () => BrowseQuery | undefined;
  /** The rows of one page, in the server's order. */
  pick: (model: PageModel, query: BrowseQuery) => readonly T[];
  /** A row's stable ID. A row that a later page repeats is shown once. */
  key: (row: T) => string;
  /** The history entry that keeps the rows for Back. */
  place?: object;
  /** Clear and forget this run when the query becomes undefined. */
  resetOnClear?: boolean;
}
export type BrowseList<T> = ReturnType<typeof useBrowseList<T>>;

/** Loads the first page on mount and the next one on `loadMore`. A new
 * query or session starts again, and answers for an earlier one are ignored. */
export function useBrowseList<T>(p: BrowseListOptions<T>) {
  const rows = signal(new Rows<T>());
  const first = signal<PageModel | undefined>();
  const loading = signal(false);
  const problem = signal("");
  const more = signal(false);
  const failed = signal("");
  const done = signal(false);
  // A refresh publishes new objects for the same rows. A view that chooses
  // between branches reads these instead, so its list stays mounted.
  const ready = computed(() => !!first());
  const filled = computed(() => rows().length > 0);
  const criteria = computed(() => (fixtures() ? undefined : p.query()));
  let run: Run<T> | undefined;
  const content = () => browseRevision(run?.query, run?.first?.page);
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shown: T[] | undefined;
  const live = (r: Run<T>, token: number) =>
    alive && run === r && r.token === token && untracked(sessionVersion) === r.version;

  const reloading = (r: Run<T>) => r.until != null && r.next != null && r.next < r.until;
  function publish(r: Run<T>) {
    const initial = !r.first || reloading(r);
    if (p.place && !initial) reached.set(p.place, { key: r.key, until: r.next ?? r.all.length });
    batch(() => {
      if (shown !== r.all || untracked(rows).length !== r.all.length) {
        shown = r.all;
        rows.set(new Rows(r.all));
      }
      first.set(initial ? undefined : r.first);
      loading.set(initial && !r.problem);
      problem.set(initial ? (r.problem ?? "") : "");
      more.set(!initial && r.busy);
      failed.set(initial ? "" : (r.problem ?? ""));
      done.set(r.next == null);
    });
  }
  function append(r: Run<T>, model: PageModel, at: number, earlier = false) {
    // An earlier answer can hold an older place than the one reached since.
    if (!earlier) noteProgress(model);
    for (const row of p.pick(model, { ...r.query, offset: at })) {
      const id = p.key(row);
      if (r.ids.has(id)) continue;
      r.ids.add(id);
      r.all.push(row);
    }
    const next = model.page?.next_offset;
    r.next = next != null && next > at ? next : null;
    if (!at) {
      r.first = model;
      r.content = browseGeneration(model.page, r.query) ?? r.content;
    }
  }
  function load(r: Run<T>) {
    if (r.busy || reloads.run === r || r.next == null) return;
    const at = r.next;
    const token = r.token;
    r.busy = true;
    r.problem = undefined;
    publish(r);
    r.stop ??= new AbortController();
    void browse({ ...r.query, offset: at }, r.stop.signal)
      .then((model) => {
        if (live(r, token)) append(r, model, at);
      })
      .catch((e) => {
        if (!live(r, token)) return;
        r.problem = describe(e);
        // A failed reload shows the rows it has, with a retry at the end.
        if (r.first) r.until = undefined;
      })
      .finally(() => {
        if (r.token !== token) return;
        r.busy = false;
        if (!live(r, token)) return;
        publish(r);
        if (reloading(r)) load(r);
        else if (!reloads.run && (reloads.again || untracked(content) > r.content)) reload();
      });
  }
  // Read back to the loaded offset before swapping the rows. A request to
  // append or refresh while this runs shares the same reload turn.
  async function refresh(r: Run<T>, now: number) {
    const until = r.next ?? r.all.length;
    const token = r.token;
    const fresh = blank<T>(r.key, r.version, r.query, now);
    try {
      do {
        const at = fresh.next!;
        const model = await browse({ ...r.query, offset: at });
        if (!live(r, token)) return;
        append(fresh, model, at);
      } while (fresh.next != null && fresh.next < until);
    } catch (e) {
      if (!live(r, token)) return;
      if (![401, 403, 404].includes(failure(e).status)) return;
      fresh.all = [];
      fresh.ids.clear();
      fresh.first = undefined;
      fresh.next = 0;
      fresh.problem = describe(e);
    }
    if (!live(r, token)) return;
    run = fresh;
    if (p.place) keep(p.place, fresh);
    publish(fresh);
  }
  const reloads: { run?: Run<T>; target: number; again: boolean } = { target: 0, again: false };
  function reload() {
    const r = run;
    if (!r || !alive) return;
    if (reloads.run || r.busy) {
      reloads.again = true;
      return;
    }
    reloads.again = false;
    const now = untracked(content);
    if (!r.first) {
      r.content = now;
      return;
    }
    reloads.run = r;
    reloads.target = now;
    void refresh(r, now).finally(() => {
      reloads.run = undefined;
      if (reloads.again) reload();
    });
  }
  function abandon(r: Run<T>) {
    r.token++;
    r.stop?.abort();
    r.stop = undefined;
    r.busy = false;
  }
  function begin(input: BrowseQuery, version: number) {
    const key = JSON.stringify(input);
    if (run && run.key === key && run.version === version) return;
    if (run) abandon(run);
    clearTimeout(timer);
    const saved = p.place ? (kept.get(p.place) as Run<T> | undefined) : undefined;
    if (saved && saved.key === key && saved.version === version && saved.first) {
      run = saved;
      publish(saved);
      if (reloading(saved)) load(saved);
      else if (untracked(content) > saved.content) reload();
      return;
    }
    const r = blank<T>(key, version, input, untracked(() => browseRevision(input)));
    const mark = p.place ? reached.get(p.place) : undefined;
    if (mark?.key === key && mark.until > 0) {
      r.until = Math.min(mark.until, (Number(input.limit) || 60) * 10);
    }
    run = r;
    if (p.place) keep(p.place, r);
    // The answer from the last visit shows until the new one is there.
    const last = r.until ? undefined : rememberedPage(input);
    if (last) {
      append(r, last.model, 0, true);
      publish(r);
      if (last.old || untracked(content) > r.content) reload();
      return;
    }
    publish(r);
    // Search waits for typing to pause.
    timer = setTimeout(() => load(r), input.q ? 160 : 0);
  }
  function clear() {
    if (!run) return;
    abandon(run);
    clearTimeout(timer);
    run = undefined;
    shown = undefined;
    if (p.place) {
      kept.delete(p.place);
      reached.delete(p.place);
      const at = keptOrder.indexOf(p.place);
      if (at >= 0) keptOrder.splice(at, 1);
    }
    batch(() => {
      rows.set(new Rows<T>());
      first.set(undefined);
      loading.set(false);
      problem.set("");
      more.set(false);
      failed.set("");
      done.set(false);
    });
  }

  // Back restores the kept rows before the first frame, so the list opens
  // at its saved offset.
  const initial = untracked(criteria);
  if (initial) begin(initial, untracked(sessionVersion));
  effect(() => {
    const input = criteria();
    const version = sessionVersion();
    if (input) untracked(() => begin(input, version));
    else if (p.resetOnClear) untracked(clear);
  });
  effect(() => {
    const now = content();
    untracked(() => {
      if (!run?.first || now <= run.content) return;
      if (reloads.run === run && now <= reloads.target) return;
      reload();
    });
  });
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
    if (run?.busy) abandon(run);
  });
  return {
    rows,
    first,
    /** The first page has arrived. Views branch on this, never on `first`. */
    ready,
    /** There are rows. Views branch on this, never on their number. */
    filled,
    /** The first page is on its way. */
    loading,
    /** The first page failed. */
    problem,
    /** A later page is on its way. */
    more,
    /** A later page failed. */
    failed,
    /** The server has no more rows. */
    done,
    /** Loads the next page. A failed page waits for `retry`. */
    loadMore: () => {
      if (run?.first && !run.problem) load(run);
    },
    /** Also drops a request that hangs, while nothing is shown yet. */
    retry: () => {
      if (!run) return;
      if (run.busy && !run.first) abandon(run);
      load(run);
    },
    /** Reads the loaded rows again and swaps them in, after an edit the server applied. */
    reload,
  };
}

const detailPages = new WeakMap<BrowsePage["items"][number], BrowsePage>();

/** A detail or person page. Each page of records joins the earlier ones in one model. */
export function useBrowseRecords(query: () => BrowseQuery | undefined, place?: object) {
  const list = useBrowseList({
    query,
    pick: ({ page }) => {
      if (page?.detail) { for (const item of page.items) detailPages.set(item, page); }
      return page?.items ?? [];
    },
    key: (item) => item.id,
    place,
  });
  const model = computed(() => {
    const first = list.first();
    if (!first || list.rows().length === first.page?.items.length) return first;
    const items = list.rows().slice();
    const page = first.page;
    const detail = page?.detail;
    const children = detail?.sections.find((section) => section.more?.view === "detail");
    if (!page || !detail || !children?.shelf) return build(first.libs, items, page);

    // The row order in items and the shelf order are separate contracts.
    // Keep the first page's other sections and append only the paged shelf.
    const shelf = children.shelf;
    const pages = new Set([page]);
    for (const item of items) {
      const source = detailPages.get(item);
      if (source) pages.add(source);
    }
    const ids = new Set<string>();
    let more = children.more;
    let nextOffset = page.next_offset;
    for (const source of pages) {
      for (const id of source.shelves[shelf] ?? []) ids.add(id);
      more = source.detail?.sections.find((section) => section.id === children.id)?.more ?? null;
      nextOffset = source.next_offset;
    }
    return build(first.libs, items, {
      ...page,
      items,
      shelves: { ...page.shelves, [shelf]: [...ids] },
      detail: {
        ...detail,
        sections: detail.sections.map((
          section,
        ) => (section.id === children.id ? { ...section, more } : section)),
      },
      next_offset: nextOffset,
    });
  });
  return { ...list, model };
}

const partsKept = new WeakMap<object, Map<string, PageModel>>();

/** One row of a page, read by itself and kept with the page for Back. Rows are
 * made inside a list, where writing a signal would make all of them again, so
 * nothing is written until the answer arrives. */
export function useBrowsePart(query: BrowseQuery, place: object) {
  const key = JSON.stringify(query);
  const version = untracked(sessionVersion);
  const parts = partsKept.get(place) ?? new Map<string, PageModel>();
  partsKept.set(place, parts);
  const last = parts.has(key) ? undefined : rememberedPage(query);
  const model = signal<PageModel | undefined>(parts.get(key) ?? last?.model);
  const problem = signal("");
  let alive = true;
  let turn = 0;
  async function load() {
    const mine = ++turn;
    const live = () => alive && mine === turn && untracked(sessionVersion) === version;
    try {
      const next = await browse(query);
      if (!live()) return;
      noteProgress(next);
      parts.set(key, next);
      batch(() => {
        model.set(next);
        problem.set("");
      });
    } catch (e) {
      // A row that was read before stays as it is.
      if (live() && !untracked(model)) problem.set(describe(e));
    }
  }
  const timer = untracked(model) && !last?.old ? undefined : setTimeout(() => void load(), 0);
  effect(() => {
    const page = model()?.page;
    const read = browseGeneration(page, query);
    if (read !== undefined && browseRevision(query, page) > read) untracked(() => void load());
  });
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
  });
  return {
    model,
    problem,
    retry: () => {
      problem.set("");
      void load();
    },
  };
}
