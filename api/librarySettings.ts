// What each library's page remembers on this device: filters, order and look.
import { batch, cleanup, signal, Storage, untracked } from "nsh";
import { current, type Entry, pushView } from "../store";
import { handOn } from "./browseWindow";
import { server, username } from "./client";
import {
  defaultLook,
  defaultQuery,
  fieldLabels,
  filterLabels,
  type LibraryLook,
  type LibraryQuery,
  readFilters,
  sortLabels,
} from "./libraryQuery";

// Each library remembers its filters, order and look on this device. A
// history entry keeps its own, so Back returns to the same results.
const settingsKey = (library: string) => "heya.library:" + library;
const queryListeners = new Set<() => void>();

/** A section's query is a plain history field, so changing it does not signal navigation. */
export function onLibraryQuerySaved(listener: () => void) {
  queryListeners.add(listener);
  cleanup(() => queryListeners.delete(listener));
}
const remembered = new Map<string, { query?: LibraryQuery; look?: LibraryLook }>();
const own = (record: object, key: unknown) => typeof key === "string" && Object.hasOwn(record, key);
function readSettings(raw: string | null): { query?: LibraryQuery; look?: LibraryLook } {
  try {
    const saved = JSON.parse(raw ?? "null") as {
      query?: Partial<LibraryQuery>;
      look?: Partial<LibraryLook>;
    } | null;
    const q = saved?.query;
    const f = q?.field;
    const l = saved?.look;
    return {
      query: q && own(sortLabels, q.sort)
        ? {
          quick: own(filterLabels, q.quick) ? q.quick! : "all",
          sort: q.sort!,
          descending: q.descending === true,
          field: f && own(fieldLabels, f.field) && typeof f.value === "string" &&
              typeof f.label === "string"
            ? { field: f.field, value: f.value, label: f.label }
            : undefined,
          filters: readFilters(q.filters),
          type: typeof q.type === "string" ? q.type : undefined,
        }
        : undefined,
      look: l && (l.mode === "posters" || l.mode === "list" || l.mode === "details") &&
          typeof l.size === "number"
        ? { mode: l.mode, size: Math.max(0, Math.min(1, l.size)) }
        : undefined,
    };
  } catch {
    return {};
  }
}
// A random order keeps its seed while its pages load; choosing it again reshuffles.
const reseed = (q: LibraryQuery, last?: LibraryQuery) =>
  q.sort === "random" && (q.seed == null || last?.sort !== "random")
    ? { ...q, seed: Math.floor(Math.random() * 2 ** 31) }
    : q;
/** `first` is how a page starts on a device that keeps nothing for it yet. */
export function useLibrarySettings(
  page: Entry,
  library: string,
  first: { query: LibraryQuery; look: LibraryLook } = {
    query: defaultQuery(),
    look: defaultLook(),
  },
) {
  const known = remembered.get(library);
  const query = signal(page.library ?? (known ? reseed(known.query ?? first.query) : undefined));
  const look = signal(page.look ?? known?.look ?? first.look);
  page.library = untracked(query);
  if (!page.library) {
    let alive = true;
    cleanup(() => (alive = false));
    void Storage.getItem(settingsKey(library))
      .catch(() => null)
      .then((raw) => {
        const stored = readSettings(raw);
        if (!remembered.has(library)) remembered.set(library, stored);
        if (!alive || untracked(query)) return;
        const q = reseed(stored.query ?? first.query);
        page.library = q;
        batch(() => {
          query.set(q);
          if (!page.look && stored.look) look.set(page.look = stored.look);
        });
      });
  }
  const save = (appearance = untracked(look)) => {
    const q = untracked(query);
    const entry = { query: q && { ...q, seed: undefined }, look: appearance };
    remembered.set(library, entry);
    void Storage.setItem(settingsKey(library), JSON.stringify(entry)).catch(() => {});
  };
  return {
    /** Undefined until this device's saved query has been read. */
    query,
    look,
    setQuery(next: LibraryQuery) {
      const last = untracked(query);
      const q = reseed(next, last);
      if (JSON.stringify(q) !== JSON.stringify(last)) {
        page.offsets.results = 0;
        page.focus = undefined;
      }
      page.library = q;
      query.set(q);
      save();
      if (page === untracked(current)) {
        for (const listener of queryListeners) listener();
      }
    },
    setLook(next: LibraryLook) {
      if (next.mode !== untracked(look).mode) {
        page.look ??= untracked(look);
        save(next);
        batch(() => {
          pushView(page, { look: next }, "library-view", true);
          handOn(page, untracked(current));
        });
        return;
      }
      page.look = next;
      look.set(next);
      save();
    },
  };
}

/** The key under which the overview of collections and every collection keep one look. */
export const collectionsLook = () => JSON.stringify([server(), username(), "collections"]);
