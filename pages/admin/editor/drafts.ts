// What was typed for each item and is not saved yet. It stays while another item is
// open, so a click in the tree loses nothing.
import { signal, untracked } from "nsh";
import { t } from "../../../i18n";
import * as editor from "../../../api/editor";

interface Draft {
  values: Record<string, string>;
  /** Fields that follow the catalog again. */
  resets: string[];
}
export const shown = (value: unknown) =>
  Array.isArray(value) ? value.join(", ") : value == null ? "" : String(value);
const lists = ["genres", "keywords"];

export function useDrafts() {
  const drafts = signal<Record<string, Draft>>({});
  const items = signal<Record<string, editor.ItemFields>>({});
  const draft = (id: string): Draft => drafts()[id] ?? { values: {}, resets: [] };
  const put = (id: string, change: (old: Draft) => Draft) =>
    drafts.update((all) => ({ ...all, [id]: change(all[id] ?? { values: {}, resets: [] }) }));

  async function load(id: string) {
    const item = await editor.itemFields(id);
    items.update((all) => ({ ...all, [id]: item }));
    return item;
  }
  /** The fields to send: only what differs from the server's. */
  function changes(id: string) {
    const { values, resets } = draft(id), out: Record<string, unknown> = {};
    for (const f of items()[id]?.fields ?? []) {
      if (resets.includes(f.name)) {
        out[f.name] = null;
        continue;
      }
      const text = values[f.name];
      if (text === undefined || text.trim() === shown(f.value)) continue;
      const value = text.trim();
      out[f.name] = !value
        ? null
        : lists.includes(f.name)
        ? value.split(",").map((g) => g.trim()).filter(Boolean)
        : f.name === "year"
        ? Number(value)
        : value;
    }
    return out;
  }
  function problems(id: string) {
    const { year, release_date } = changes(id), out: Record<string, string> = {};
    if (year != null && !(Number.isInteger(year) && Number(year) > 0 && Number(year) < 10000)) {
      out.year = t("Enter a year");
    }
    if (typeof release_date === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(release_date)) {
      out.release_date = t("Year, month and day: 2026-12-22");
    }
    return out;
  }
  const count = (id: string) => Object.keys(changes(id)).length;
  const unsaved = () => Object.keys(drafts()).filter((id) => count(id) > 0);
  const drop = (id: string) =>
    drafts.update((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)));

  return {
    item: (id: string) => items()[id],
    load,
    value: (id: string, f: editor.ItemField) => draft(id).values[f.name] ?? shown(f.value),
    resetting: (id: string, name: string) => draft(id).resets.includes(name),
    type: (id: string, name: string, text: string) =>
      put(id, (old) => ({
        values: { ...old.values, [name]: text },
        resets: old.resets.filter((n) => n !== name),
      })),
    reset: (id: string, f: editor.ItemField) =>
      put(id, (old) => ({
        values: { ...old.values, [f.name]: shown(f.reset_value) },
        resets: [...old.resets.filter((n) => n !== f.name), f.name],
      })),
    count,
    problems,
    unsaved,
    drop,
    clear: () => drafts.set({}),
    async save(id: string) {
      const saved = await editor.saveFields(id, untracked(() => changes(id)));
      items.update((all) => ({ ...all, [id]: saved }));
      drop(id);
    },
  };
}
export type Drafts = ReturnType<typeof useDrafts>;
