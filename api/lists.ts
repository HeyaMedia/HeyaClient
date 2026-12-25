// Named lists ("My lists"). On a Heya server the profile's `lists` section
// belongs to the server: each edit is an operation (POST
// /v1/profile/lists/ops), and the server's answer or the change feed
// replaces the local copy. The server makes IDs and applies the name rules,
// duplicates, order, counts and limits. Fixture mode keeps sample lists on
// this device. The legacy single "My list" stays in the `saved` section.
import { computed, effect, signal, Storage, untracked } from "nsh";
import {
  describe,
  failure,
  fixtures,
  onLibraryChange,
  server,
  sessionVersion,
  signedIn,
  username,
} from "./client";
import { audiobooks, type HomeItem, titles } from "./catalog";
import { useBrowseList } from "./browseList";
import type { SmartRules } from "./smart";
import {
  type ListEntry,
  type OpReply,
  ownedSection,
  ProfileConflict,
  ProfileExpired,
  type ProfileOperation,
  ProfileUncertain,
} from "./profile";
import { cover } from "../library";
import type { Art } from "../model";
import { notify } from "../components/Toast";

export interface NamedList {
  id: string;
  name: string;
  items: string[];
  /** Titles the account can see. */
  count: number;
  /** A smart list has rules in place of items. */
  rules?: SmartRules;
  /** Its place among the pinned lists, from 0. */
  pinned?: number;
}
export interface ListResult<T = NamedList> {
  ok: boolean;
  list?: T;
  error?: string;
  /** For an edit the server did not confirm: sends the same edit again, with the same operation ID. */
  again?: () => Promise<ListResult<T>>;
}

const entries = signal<Record<string, ListEntry>>(Object.create(null));
export type SavedRow = Exclude<HomeItem, { kind: "album" }>;
export const savedArt = (row?: SavedRow): Art | undefined =>
  row?.kind === "title"
    ? cover(row.title)
    : row?.kind === "audiobook"
    ? row.book.cover
    : row && cover(row.series);
/** The name of a saved row, as removing it from a list says it. */
export const savedName = (row: SavedRow) =>
  row.kind === "title"
    ? row.title.title
    : row.kind === "audiobook"
    ? row.book.title
    : row.kind === "season"
    ? row.series.title + " · " + (row.season.title ?? "Season " + row.season.number)
    : row.episode.title;

// Keep only presentation choices. A change of account never reuses media or profile data.
const choices = new Map<string, { group: string; sort: string }>();
export function savedChoices(list?: string, library?: string) {
  const key = JSON.stringify(
    untracked(fixtures)
      ? ["samples", list]
      : [untracked(server), untracked(username), list, library],
  );
  return {
    previous: choices.get(key),
    save: (group: string, sort: string) => choices.set(key, { group, sort }),
  };
}

/** The server's lists. The change feed (api/userState.ts) delivers them too. */
export const listsSection = ownedSection(
  "lists",
  (state) => entries.set(state.entries),
  () => {
    const shown = untracked(entries);
    return () => entries.set(shown);
  },
);

function reset() {
  entries.set(Object.create(null));
  fixture.loaded = false;
  fixture.touched = false;
}
onLibraryChange(reset);

const toList = (id: string, e: ListEntry): NamedList => ({
  id,
  name: e.name,
  items: e.items,
  count: e.count ?? e.items.length,
  rules: e.rules ?? undefined,
  pinned: e.pinned ?? undefined,
});
export const namedLists = computed<NamedList[]>(() =>
  Object.entries(entries()).map(([id, e]) => toList(id, e))
);
export const listsStatus = computed(() => {
  const session = sessionVersion();
  if (fixtures()) return { session, loading: false, loaded: true, error: "" };
  const loaded = listsSection.ready();
  const error = listsSection.problem();
  return { session, loading: !loaded && !error, loaded, error };
});
export const findList = (id: string) => namedLists().find((l) => l.id === id);
export const isInList = (listId: string, titleId: string) =>
  !!entries()[listId]?.items.includes(titleId);
export const listsContaining = (titleId: string) =>
  namedLists().filter((l) => l.items.includes(titleId));

/** Reads the lists when this session has none yet. */
export function ensureLists(): Promise<void> {
  if (untracked(fixtures)) {
    loadFixtures();
    return Promise.resolve();
  }
  if (!untracked(signedIn) || untracked(listsSection.ready)) return Promise.resolve();
  return refreshLists();
}

/** Reads the lists from the server again. */
export function refreshLists(): Promise<void> {
  if (untracked(fixtures)) {
    loadFixtures();
    return Promise.resolve();
  }
  if (!untracked(signedIn)) return Promise.resolve();
  return listsSection.load();
}

// The server's refusals, in words.
function editError(e: unknown, name?: string) {
  const f = failure(e);
  if (e instanceof ProfileUncertain || e instanceof ProfileExpired) return e.message;
  if (f.code === "name_taken") return "A list named “" + (name ?? "").trim() + "” already exists.";
  if (f.code === "invalid_name") {
    return "The server refused this name. Use 1 to 80 characters with no control characters, other than “My list”.";
  }
  if (f.code === "not_found") return "This list or title is no longer available.";
  if (f.status === 400) return "The server refused the change. A list holds up to 500 titles.";
  if (e instanceof ProfileConflict) {
    return "This list changed on another device. Check it and try again.";
  }
  return describe(e);
}
const unchanged = (a: ListEntry | undefined, b: ListEntry | undefined) =>
  !!a && !!b && a.name === b.name && a.items.join("\n") === b.items.join("\n") &&
  JSON.stringify(a.rules) === JSON.stringify(b.rules);
const without = (id: string) => {
  const next = { ...untracked(entries) };
  delete next[id];
  return next;
};
// A collection the answer names. Another device can delete it right after
// this edit, so the answer's entry can be empty.
const answered = (reply: OpReply<"lists">, id: string, fallback: ListEntry) =>
  toList(id, (reply.entry as ListEntry | null) ?? untracked(entries)[id] ?? fallback);
// One edit. A refusal comes back in words; an unconfirmed edit also comes
// back with `again`, which sends it unchanged. `tell` shows the failure.
async function edit<T>(
  send: () => Promise<OpReply<"lists">>,
  ok: (reply: OpReply<"lists">) => ListResult<T>,
  words: (e: unknown) => string,
  tell = false,
): Promise<ListResult<T>> {
  try {
    return ok(await send());
  } catch (e) {
    const resend = e instanceof ProfileUncertain
      ? (e.again as (() => Promise<OpReply<"lists">>) | undefined)
      : undefined;
    const again = resend ? () => edit(resend, ok, words, tell) : undefined;
    const result: ListResult<T> = { ok: false, error: words(e), again };
    if (tell) {
      notify(result.error!, {
        tone: e instanceof ProfileConflict ? "fair" : "poor",
        action: again ? { label: "Try again", run: () => void again() } : undefined,
      });
    }
    return result;
  }
}

export async function createList(
  rawName: string,
  initialItems: string[] = [],
  itemTitle?: string,
): Promise<ListResult> {
  if (untracked(fixtures)) return fixtureCreate(rawName, initialItems, itemTitle);
  return edit(
    () => listsSection.run({ op: "create", name: rawName, items: initialItems }),
    (reply) => {
      const list = answered(reply, reply.id!, {
        name: rawName.trim(),
        items: initialItems,
        count: initialItems.length,
      });
      notify(
        itemTitle
          ? "Created “" + list.name + "” and added " + itemTitle
          : "Created list “" + list.name + "”",
        {
          tone: "good",
        },
      );
      return { ok: true, list };
    },
    (e) => editError(e, rawName),
  );
}

export async function renameList(
  id: string,
  rawName: string,
  opts?: { quiet?: boolean },
): Promise<ListResult> {
  if (untracked(fixtures)) return fixtureRename(id, rawName, opts);
  const before = untracked(entries)[id];
  if (!before) return { ok: false, error: "This list no longer exists." };
  return edit(
    () => listsSection.run({ op: "rename", id, name: rawName }),
    (reply) => {
      const list = answered(reply, id, { ...before, name: rawName.trim() });
      if (!opts?.quiet && list.name !== before.name) {
        notify("Renamed list to “" + list.name + "”", {
          action: { label: "Undo", run: () => void renameList(id, before.name, { quiet: true }) },
        });
      }
      return { ok: true, list };
    },
    (e) => editError(e, rawName),
    opts?.quiet,
  );
}

/** Makes a list that rules fill. */
export async function createSmartList(name: string, rules: SmartRules): Promise<ListResult> {
  return edit(
    () => listsSection.run({ op: "create", name, rules }),
    (reply) => ({
      ok: true,
      list: answered(reply, reply.id!, { name: name.trim(), items: [], count: 0, rules }),
    }),
    (e) => editError(e, name),
  );
}
/** Changes the rules of a smart list. */
export async function setListRules(id: string, rules: SmartRules): Promise<ListResult> {
  return edit(
    () => listsSection.run({ op: "set_rules", id, rules }),
    () => ({ ok: true }),
    editError,
  );
}
/** Puts a list on Home as its own row, after the lists already there, or takes it off. */
export async function pinList(list: NamedList, on: boolean): Promise<void> {
  const res = await edit(
    () => listsSection.run({ op: on ? "pin" : "unpin", id: list.id }),
    () => ({ ok: true }),
    editError,
    true,
  );
  if (!res.ok) return;
  await listsSection.load();
  notify(on ? list.name + " is on Home" : "Took " + list.name + " off Home", { tone: "good" });
}

/** Undo for Delete: a new list with the same name and titles. */
async function restoreList(entry: ListEntry) {
  const result = entry.rules
    ? await createSmartList(entry.name, entry.rules)
    : await createList(entry.name, entry.items);
  if (!result.ok) {
    notify("Could not restore “" + entry.name + "”. " + result.error, {
      tone: "poor",
      action: result.again ? { label: "Try again", run: () => void result.again!() } : undefined,
    });
  } else if (entry.pinned != null && result.list) {
    await edit(
      () => listsSection.run({ op: "pin", id: result.list!.id }),
      () => ({ ok: true }),
      editError,
      true,
    );
    await listsSection.load();
  }
}

/** Deletes a list as the person saw it. After another device changed it,
 * nothing is deleted, and the error says so; the list then shows as it is. */
export async function deleteList(id: string): Promise<ListResult<void>> {
  if (untracked(fixtures)) return fixtureDelete(id);
  const seen = untracked(entries)[id];
  if (!seen) return { ok: false, error: "This list no longer exists." };
  const clicked = listsSection.latest()?.revision ?? "0";
  // The guard names the revision when the edit's turn comes, if this list
  // is still what the person saw, so this device's earlier edits pass.
  const guard = (revision: string, now?: ListEntry) => ({
    op: "delete",
    id,
    expected_revision: unchanged(seen, now) ? revision : clicked,
  } satisfies ProfileOperation);
  return edit(
    () =>
      listsSection.run(
        () => {
          const now = listsSection.latest();
          return guard(now?.revision ?? clicked, now?.entries[id]);
        },
        () => entries.set(without(id)),
        (state) => (unchanged(seen, state.entries[id])
          ? guard(state.revision, state.entries[id])
          : undefined),
      ),
    () => {
      notify("Deleted list “" + seen.name + "”", {
        action: { label: "Undo", run: () => void restoreList(seen) },
      });
      return { ok: true };
    },
    (e) => editError(e),
  );
}

export async function addToList(
  listId: string,
  titleId: string,
  titleName?: string,
  opts?: { quiet?: boolean; before?: string | null },
): Promise<ListResult> {
  if (untracked(fixtures)) return fixtureAdd(listId, titleId, titleName, opts);
  const seen = untracked(entries)[listId];
  if (!seen) return { ok: false, error: "This list no longer exists." };
  const before = opts?.before ?? null;
  return edit(
    () =>
      listsSection.run(
        { op: "add", id: listId, items: [titleId], before },
        () => {
          const items = seen.items.filter((x) => x !== titleId);
          const at = before ? items.indexOf(before) : -1;
          items.splice(at >= 0 ? at : items.length, 0, titleId);
          entries.set({
            ...untracked(entries),
            [listId]: { ...seen, items, count: seen.count + 1 },
          });
        },
        // The title that followed it is gone: an Undo still adds it, at the end.
        () => (before ? { op: "add", id: listId, items: [titleId], before: null } : undefined),
      ),
    (reply) => {
      const list = answered(reply, listId, seen);
      if (!opts?.quiet) {
        notify((titleName ? "Added " + titleName + " to " : "Added to ") + list.name, {
          action: {
            label: "Undo",
            run: () => void removeFromList(listId, titleId, titleName, { quiet: true }),
          },
        });
      }
      return { ok: true, list };
    },
    (e) =>
      "Could not add " + (titleName ?? "this title") + " to " + seen.name + ". " + editError(e),
    true,
  );
}

export async function removeFromList(
  listId: string,
  titleId: string,
  titleName?: string,
  opts?: { quiet?: boolean },
): Promise<ListResult> {
  if (untracked(fixtures)) return fixtureRemove(listId, titleId, titleName, opts);
  const seen = untracked(entries)[listId];
  if (!seen) return { ok: false, error: "This list no longer exists." };
  // Undo puts the title back before the one that follows it now.
  const before = seen.items[seen.items.indexOf(titleId) + 1] ?? null;
  return edit(
    () =>
      listsSection.run({ op: "remove", id: listId, item: titleId }, () =>
        entries.set({
          ...untracked(entries),
          [listId]: {
            ...seen,
            items: seen.items.filter((x) => x !== titleId),
            count: Math.max(0, seen.count - 1),
          },
        })),
    (reply) => {
      const list = answered(reply, listId, seen);
      if (!opts?.quiet) {
        notify((titleName ? "Removed " + titleName + " from " : "Removed from ") + list.name, {
          action: {
            label: "Undo",
            run: () => void addToList(listId, titleId, titleName, { quiet: true, before }),
          },
        });
      }
      return { ok: true, list };
    },
    (e) => "Could not remove " + (titleName ?? "this title") + ". " + editError(e),
    true,
  );
}

export function toggleListItem(
  listId: string,
  titleId: string,
  titleName?: string,
): Promise<ListResult> {
  return isInList(listId, titleId)
    ? removeFromList(listId, titleId, titleName)
    : addToList(listId, titleId, titleName);
}

export function sampleSavedRows(ids: string[]): SavedRow[] {
  const rows = new Map<string, SavedRow>();
  for (const title of titles()) rows.set(title.id, { kind: "title", id: title.id, title });
  for (const book of audiobooks()) rows.set(book.id, { kind: "audiobook", id: book.id, book });
  return ids.flatMap((id) => rows.get(id) ?? []);
}

const directoryState = new WeakMap<object, string>();

/** Read the page's cover records with the same grants as its counts. */
export function useListDirectory(
  saved: () => string[],
  library_id?: string,
  place?: object,
  limit = 60,
) {
  const directory = useBrowseList({
    query: () => ({ view: "lists", limit, library_id }),
    place,
    pick: (model) => {
      const byId = new Map(model.homeItemsOn("covers").map((row) => [row.id, row]));
      return (model.page?.lists ?? []).map((card) => {
        const row = card.cover_item_id ? byId.get(card.cover_item_id) : undefined;
        return {
          ...card,
          art: row && row.kind !== "album" ? savedArt(row) : undefined,
        };
      });
    },
    key: (card) => card.id ?? ":saved",
  });
  let seen = place ? directoryState.get(place) : undefined;
  effect(() => {
    if (fixtures()) return;
    const state = JSON.stringify([listsSection.revision(), saved()]);
    if (seen && seen !== state) {
      if (!directory.first()) return;
      directory.reload();
    }
    seen = state;
    if (place) directoryState.set(place, state);
  });
  const cards = computed(() => directory.rows().slice());
  const byId = computed(() => new Map(cards().map((card) => [card.id, card])));
  const lists = computed(() => {
    if (fixtures()) return namedLists();
    return cards().flatMap((card) => {
      const list = card.id && findList(card.id);
      return list ? [{ ...list, name: card.title, count: card.total }] : [];
    });
  });
  const art = (list?: NamedList) =>
    fixtures()
      ? savedArt(sampleSavedRows((list?.items ?? saved()).slice(0, 1))[0])
      : byId().get(list?.id ?? null)?.art;
  return {
    directory,
    lists,
    art,
    destination: (id?: string) => byId().get(id ?? null)?.more,
    count: () => fixtures() ? namedLists().length + 1 : directory.first()?.page?.total,
    savedCount: () => fixtures() ? saved().length : byId().get(null)?.total,
  };
}

// Fixture mode only: sample lists on this device, with the client's own
// IDs and rules. The server path never uses these.
const STORAGE_KEY = "heya.fixture.lists";
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const fixture = { loaded: false, touched: false };

/** Why a list cannot have this name, or "". A server knows the names in use and checks them itself. */
export function listNameProblem(raw: string, excludeId?: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Enter a list name.";
  if ([...trimmed].length > 80) return "Use 80 characters or fewer.";
  if (!untracked(fixtures)) return "";
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return "Remove control characters from the list name.";
  if (trimmed.toLowerCase() === "my list") return "“My list” is reserved for your default list.";
  const lower = trimmed.toLowerCase();
  if (
    untracked(namedLists).some((l) => l.id !== excludeId && l.name.trim().toLowerCase() === lower)
  ) {
    return "A list named “" + trimmed + "” already exists.";
  }
  return "";
}

function fixtureKey(name: string, existing: Record<string, ListEntry>): string {
  const base = "list-" +
    (name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "untitled");
  if (!Object.prototype.hasOwnProperty.call(existing, base) && !RESERVED_KEYS.has(base)) {
    return base;
  }
  for (let n = 2; n < 1000; n++) {
    const candidate = base + "-" + n;
    if (!Object.prototype.hasOwnProperty.call(existing, candidate)) return candidate;
  }
  return "list-" + Date.now().toString(36);
}

function loadFixtures() {
  if (fixture.loaded) return;
  fixture.loaded = true;
  void Storage.getItem(STORAGE_KEY)
    .catch(() => null)
    .then((raw) => {
      if (!raw || fixture.touched || !untracked(fixtures)) return;
      try {
        const parsed = JSON.parse(raw) as Record<string, { name?: unknown; items?: unknown }>;
        const out: Record<string, ListEntry> = Object.create(null);
        for (const [key, value] of Object.entries(parsed ?? {})) {
          if (
            !key || key.length > 128 || RESERVED_KEYS.has(key) || typeof value?.name !== "string"
          ) continue;
          const items = Array.isArray(value.items)
            ? value.items.filter((id): id is string => typeof id === "string")
            : [];
          out[key] = { name: value.name, items, count: items.length };
        }
        entries.set(out);
      } catch {
        /* Ignore unreadable local fixture lists. */
      }
    });
}

function fixtureSave(next: Record<string, ListEntry>) {
  fixture.loaded = true;
  fixture.touched = true;
  entries.set(next);
  void Storage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
}
const sample = (items: string[], name: string): ListEntry => ({ name, items, count: items.length });

function fixtureCreate(rawName: string, initialItems: string[], itemTitle?: string): ListResult {
  const error = listNameProblem(rawName);
  if (error) return { ok: false, error };
  const name = rawName.trim();
  const items = [...new Set(initialItems.filter(Boolean))].slice(0, 500);
  const current = untracked(entries);
  const id = fixtureKey(name, current);
  fixtureSave({ ...current, [id]: sample(items, name) });
  notify(
    itemTitle ? "Created “" + name + "” and added " + itemTitle : "Created list “" + name + "”",
    { tone: "good" },
  );
  return { ok: true, list: { id, name, items, count: items.length } };
}

function fixtureRename(id: string, rawName: string, opts?: { quiet?: boolean }): ListResult {
  const existing = untracked(entries)[id];
  if (!existing) return { ok: false, error: "This list no longer exists." };
  const error = listNameProblem(rawName, id);
  if (error) return { ok: false, error };
  const name = rawName.trim();
  if (name !== existing.name) {
    fixtureSave({ ...untracked(entries), [id]: { ...existing, name } });
    if (!opts?.quiet) {
      notify("Renamed list to “" + name + "”", {
        action: {
          label: "Undo",
          run: () => void fixtureRename(id, existing.name, { quiet: true }),
        },
      });
    }
  }
  return { ok: true, list: toList(id, { ...existing, name }) };
}

function fixtureDelete(id: string): ListResult<void> {
  const existing = untracked(entries)[id];
  if (!existing) return { ok: false, error: "This list no longer exists." };
  fixtureSave(without(id));
  notify("Deleted list “" + existing.name + "”", {
    action: {
      label: "Undo",
      run: () => {
        fixtureSave({ ...untracked(entries), [id]: existing });
        notify("Restored list “" + existing.name + "”");
      },
    },
  });
  return { ok: true };
}

function fixtureAdd(
  listId: string,
  titleId: string,
  titleName?: string,
  opts?: { quiet?: boolean; before?: string | null },
): ListResult {
  const existing = untracked(entries)[listId];
  if (!existing) return { ok: false, error: "This list no longer exists." };
  if (existing.items.includes(titleId)) return { ok: true, list: toList(listId, existing) };
  if (existing.items.length >= 500) {
    const error = "A list can hold at most 500 titles.";
    notify(error, { tone: "poor" });
    return { ok: false, error };
  }
  const items = existing.items.slice();
  const at = opts?.before ? items.indexOf(opts.before) : -1;
  items.splice(at >= 0 ? at : items.length, 0, titleId);
  fixtureSave({ ...untracked(entries), [listId]: sample(items, existing.name) });
  if (!opts?.quiet) {
    notify((titleName ? "Added " + titleName + " to " : "Added to ") + existing.name, {
      action: {
        label: "Undo",
        run: () => void fixtureRemove(listId, titleId, titleName, { quiet: true }),
      },
    });
  }
  return { ok: true, list: toList(listId, sample(items, existing.name)) };
}

function fixtureRemove(
  listId: string,
  titleId: string,
  titleName?: string,
  opts?: { quiet?: boolean },
): ListResult {
  const existing = untracked(entries)[listId];
  if (!existing) return { ok: false, error: "This list no longer exists." };
  const at = existing.items.indexOf(titleId);
  if (at < 0) return { ok: true, list: toList(listId, existing) };
  const before = existing.items[at + 1] ?? null;
  const items = existing.items.filter((x) => x !== titleId);
  fixtureSave({ ...untracked(entries), [listId]: sample(items, existing.name) });
  if (!opts?.quiet) {
    notify((titleName ? "Removed " + titleName + " from " : "Removed from ") + existing.name, {
      action: {
        label: "Undo",
        run: () => void fixtureAdd(listId, titleId, titleName, { quiet: true, before }),
      },
    });
  }
  return { ok: true, list: toList(listId, sample(items, existing.name)) };
}
