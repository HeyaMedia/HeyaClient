// Named lists ("My lists"). On a Heya server the profile's `lists` section
// belongs to the server: each edit is an operation (POST
// /v1/profile/lists/ops), and the server's answer or the change feed
// replaces the local copy. The server makes IDs and applies the name rules,
// duplicates, order, counts and limits. Fixture mode keeps sample lists on
// this device. The legacy single "My list" stays in the `saved` section.
import { computed, effect, signal, untracked } from "nsh";
import { t } from "../i18n";
import {
  describe,
  failure,
  onLibraryChange,
  server,
  sessionVersion,
  signedIn,
  username,
} from "./client";
import { type HomeItem } from "./catalog";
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
const savedArt = (row?: SavedRow): Art | undefined =>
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
    ? row.series.title + " · " +
      (row.season.title ?? t("Season {number}", { number: row.season.number }))
    : row.episode.title;

// Keep only presentation choices. A change of account never reuses media or profile data.
const choices = new Map<string, { group: string; sort: string }>();
export function savedChoices(list?: string, library?: string) {
  const key = JSON.stringify(
    [untracked(server), untracked(username), list, library],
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
  const loaded = listsSection.ready();
  const error = listsSection.problem();
  return { session, loading: !loaded && !error, loaded, error };
});
export const findList = (id: string) => namedLists().find((l) => l.id === id);
const isInList = (listId: string, titleId: string) => !!entries()[listId]?.items.includes(titleId);
export const listsContaining = (titleId: string) =>
  namedLists().filter((l) => l.items.includes(titleId));

/** Reads the lists when this session has none yet. */
export function ensureLists(): Promise<void> {
  if (!untracked(signedIn) || untracked(listsSection.ready)) return Promise.resolve();
  return refreshLists();
}

/** Reads the lists from the server again. */
export function refreshLists(): Promise<void> {
  if (!untracked(signedIn)) return Promise.resolve();
  return listsSection.load();
}

// The server's refusals, in words.
function editError(e: unknown, name?: string) {
  const f = failure(e);
  if (e instanceof ProfileUncertain || e instanceof ProfileExpired) return e.message;
  if (f.code === "name_taken") {
    return t("A list named “{name}” already exists.", { name: (name ?? "").trim() });
  }
  if (f.code === "invalid_name") {
    return t(
      "The server refused this name. Use 1 to 80 characters with no control characters, other than “My list”.",
    );
  }
  if (f.code === "not_found") return t("This list or title is no longer available.");
  if (f.status === 400) return t("The server refused the change. A list holds up to 500 titles.");
  if (e instanceof ProfileConflict) {
    return t("This list changed on another device. Check it and try again.");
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
        action: again ? { label: t("Try again"), run: () => void again() } : undefined,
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
          ? t("Created “{name}” and added {itemTitle}", { name: list.name, itemTitle })
          : t("Created list “{name}”", { name: list.name }),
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
  const before = untracked(entries)[id];
  if (!before) return { ok: false, error: t("This list no longer exists.") };
  return edit(
    () => listsSection.run({ op: "rename", id, name: rawName }),
    (reply) => {
      const list = answered(reply, id, { ...before, name: rawName.trim() });
      if (!opts?.quiet && list.name !== before.name) {
        notify(t("Renamed list to “{name}”", { name: list.name }), {
          action: {
            label: t("Undo"),
            run: () => void renameList(id, before.name, { quiet: true }),
          },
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
  notify(
    on
      ? t("{name} is on Home", { name: list.name })
      : t("Took {name} off Home", { name: list.name }),
    { tone: "good" },
  );
}

/** Undo for Delete: a new list with the same name and titles. */
async function restoreList(entry: ListEntry) {
  const result = entry.rules
    ? await createSmartList(entry.name, entry.rules)
    : await createList(entry.name, entry.items);
  if (!result.ok) {
    notify(
      t("Could not restore “{name}”. {error}", { name: entry.name, error: result.error ?? "" }),
      {
        tone: "poor",
        action: result.again
          ? { label: t("Try again"), run: () => void result.again!() }
          : undefined,
      },
    );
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
  const seen = untracked(entries)[id];
  if (!seen) return { ok: false, error: t("This list no longer exists.") };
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
      notify(t("Deleted list “{name}”", { name: seen.name }), {
        action: { label: t("Undo"), run: () => void restoreList(seen) },
      });
      return { ok: true };
    },
    (e) => editError(e),
  );
}

async function addToList(
  listId: string,
  titleId: string,
  titleName?: string,
  opts?: { quiet?: boolean; before?: string | null },
): Promise<ListResult> {
  const seen = untracked(entries)[listId];
  if (!seen) return { ok: false, error: t("This list no longer exists.") };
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
        notify(
          titleName
            ? t("Added {titleName} to {name}", { titleName, name: list.name })
            : t("Added to {name}", { name: list.name }),
          {
            action: {
              label: t("Undo"),
              run: () => void removeFromList(listId, titleId, titleName, { quiet: true }),
            },
          },
        );
      }
      return { ok: true, list };
    },
    (e) =>
      t("Could not add {titleName} to {name}. {editError}", {
        titleName: titleName ?? t("this title"),
        name: seen.name,
        editError: editError(e),
      }),
    true,
  );
}

export async function removeFromList(
  listId: string,
  titleId: string,
  titleName?: string,
  opts?: { quiet?: boolean },
): Promise<ListResult> {
  const seen = untracked(entries)[listId];
  if (!seen) return { ok: false, error: t("This list no longer exists.") };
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
        notify(
          titleName
            ? t("Removed {titleName} from {name}", { titleName, name: list.name })
            : t("Removed from {name}", { name: list.name }),
          {
            action: {
              label: t("Undo"),
              run: () => void addToList(listId, titleId, titleName, { quiet: true, before }),
            },
          },
        );
      }
      return { ok: true, list };
    },
    (e) =>
      t("Could not remove {titleName}. {editError}", {
        titleName: titleName ?? t("this title"),
        editError: editError(e),
      }),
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
    return cards().flatMap((card) => {
      const list = card.id && findList(card.id);
      return list ? [{ ...list, name: card.title, count: card.total }] : [];
    });
  });
  const art = (list?: NamedList) => byId().get(list?.id ?? null)?.art;
  return {
    directory,
    lists,
    art,
    destination: (id?: string) => byId().get(id ?? null)?.more,
    count: () => directory.first()?.page?.total,
    savedCount: () => byId().get(null)?.total,
  };
}

/** Why a list cannot have this name, or "". A server knows the names in use and checks them itself. */
export function listNameProblem(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return t("Enter a list name.");
  if ([...trimmed].length > 80) return t("Use 80 characters or fewer.");
  return "";
}
