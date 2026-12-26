// The branches of the editor's tree. Each loads when it opens, a hundred rows at a time,
// so a library of any size starts quickly.
import { computed, signal, untracked } from "nsh";
import { t } from "../../../i18n";
import { describe } from "../../../api/client";
import * as editor from "../../../api/editor";

export interface Branch {
  rows: editor.TreeRow[];
  next?: string | null;
  loading: boolean;
  error: string;
}
/** A line of the tree: a row, or what stands at the end of a branch. */
export type Line =
  | { key: string; depth: number; row: editor.TreeRow; under?: string }
  | { key: string; depth: number; more: string; branch: Branch };

const TOP = "";

/** What a row is called in a list: "Season 2", "3. Killing Magic". */
export function rowName(row: Pick<editor.TreeRow, "kind" | "name" | "number">) {
  const n = row.number;
  if (row.kind === "season") {
    const plain = n.season ? t("Season {season}", { season: n.season }) : t("Specials");
    return row.name && row.name !== plain ? plain + " · " + row.name : plain;
  }
  const place = row.kind === "episode" ? n.episode : row.kind === "track" ? n.track : undefined;
  return (place == null ? "" : place + ". ") + row.name;
}

export function useTree(library: () => string, top?: editor.TreeRow) {
  const branches = signal<Record<string, Branch>>({});
  const open = signal<string[]>([]);
  // The title that was found far down the list stands on top until its page is here.
  const pinned = signal<editor.TreeRow | undefined>(undefined);
  // One title is the whole tree of its own window.
  if (top) {
    branches.set({ [TOP]: { rows: [top], loading: false, error: "" } });
  }
  const put = (id: string, change: Partial<Branch>) =>
    branches.update((all) => ({
      ...all,
      [id]: { ...(all[id] ?? { rows: [], loading: false, error: "" }), ...change },
    }));

  /** Reads a branch, or the rows after those it has. */
  async function load(id = TOP, more = false) {
    const had = untracked(branches)[id];
    if (had?.loading || (had && !more && !had.error)) return;
    put(id, { loading: true, error: "" });
    const from = untracked(library);
    try {
      const page = await editor.treeLevel(
        from,
        id || undefined,
        more ? had?.next ?? undefined : undefined,
      );
      if (from !== untracked(library)) return;
      put(id, {
        rows: more ? [...had?.rows ?? [], ...page.rows] : page.rows,
        next: page.next,
        loading: false,
      });
    } catch (e) {
      put(id, { loading: false, error: describe(e) });
    }
  }
  function unfold(id: string) {
    if (!untracked(open).includes(id)) open.update((all) => [...all, id]);
    return load(id);
  }
  const fold = (id: string) => open.update((all) => all.filter((x) => x !== id));
  function reset() {
    branches.set({});
    open.set([]);
    pinned.set(undefined);
  }

  const lines = computed(() => {
    const all = branches(), shown = open(), out: Line[] = [];
    const add = (row: editor.TreeRow, depth: number, under?: string) => {
      out.push({ key: row.id, depth, row, under });
      if (shown.includes(row.id)) walk(row.id, depth + 1);
    };
    const walk = (id: string, depth: number) => {
      const branch = all[id];
      if (!branch) return;
      for (const row of branch.rows) add(row, depth, id || undefined);
      if (branch.next || branch.loading || branch.error) {
        out.push({ key: "more-" + id, depth, more: id, branch });
      }
    };
    const far = pinned();
    if (far && all[TOP] && !all[TOP].rows.some((r) => r.id === far.id)) add(far, 0);
    walk(TOP, 0);
    return out;
  });

  /** A changed item gives its row anew, wherever the tree shows it. */
  async function redraw(id: string) {
    try {
      const { row } = await editor.itemPath(id);
      branches.update((all) =>
        Object.fromEntries(
          Object.entries(all).map(([key, branch]) => [
            key,
            branch.rows.some((r) => r.id === id)
              ? { ...branch, rows: branch.rows.map((r) => (r.id === id ? row : r)) }
              : branch,
          ]),
        )
      );
      if (untracked(pinned)?.id === id) pinned.set(row);
      return row;
    } catch {
      // The row keeps its old signs until the branch loads again.
      return undefined;
    }
  }

  /** The next item of the same kind: the next episode, also over the end of a season. */
  async function after(id: string): Promise<editor.TreeRow | undefined> {
    const all = untracked(branches);
    const under = Object.keys(all).find((key) => all[key].rows.some((r) => r.id === id));
    if (under === undefined) return undefined;
    const rows = all[under].rows;
    const at = rows.findIndex((r) => r.id === id);
    if (rows[at + 1]) return rows[at + 1];
    if (all[under].next) {
      await load(under, true);
      return untracked(branches)[under].rows[at + 1];
    }
    if (!under) return undefined;
    const parent = await after(under);
    if (!parent?.has_children) return undefined;
    await unfold(parent.id);
    return untracked(branches)[parent.id]?.rows[0];
  }

  return { lines, open, pin: pinned.set, load, unfold, fold, reset, redraw, after };
}
export type Tree = ReturnType<typeof useTree>;
