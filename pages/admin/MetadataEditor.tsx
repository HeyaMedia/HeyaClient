// The metadata editor as a page: every library as a tree, with a search and filters.
import { cleanup, computed, effect, signal, Text, untracked, View, windowSize } from "nsh";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import * as editor from "../../api/editor";
import type * as review from "../../api/libraryReview";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { MenuButton } from "../../components/Menu";
import { Retry } from "../../components/Retry";
import { count } from "../../library";
import { compact, ink, inset, radius, row, type } from "../../theme";
import { useDrafts } from "./editor/drafts";
import { Panel, sideBySide, useChoice } from "./editor/Editor";
import { wanted } from "./editor/open";
import { rowName, useTree } from "./editor/tree";
import { Found, TreeView } from "./editor/TreeView";
import { findMatch, MatchDialogs } from "./FixMatch";
import { Field, Notice, Pending } from "./parts";

const filters = [
  { id: "all", label: "Everything" },
  { id: "edited", label: "Changed by hand" },
  { id: "none", label: "Without a match" },
  { id: "review", label: "Match waits for review" },
  { id: "missing_picture", label: "Without a picture" },
];
/** The library that was open last, for the way back to the page. */
const last = signal("");

export function MetadataEditorPanel() {
  const libraries = live(admin.libraries);
  const library = computed(() => {
    const all = libraries.data() ?? [];
    return all.find((l) => l.id === last())?.id ?? all[0]?.id ?? "";
  });
  const drafts = useDrafts();
  // A match or a page of an item names its library first.
  const asked = untracked(wanted);
  const arriving = signal(!!asked);
  if (asked) {
    editor.itemPath(asked).then((way) => last.set(way.library_id)).catch(() => {})
      .finally(() => arriving.set(false));
  }
  return (
    <View style={{ paddingHorizontal: inset(), paddingBottom: 24, gap: 12 }}>
      <Pending live={libraries} id="editor-libraries" what="the libraries" />
      <Each of={library() && !arriving() ? [library()] : []} key={(id) => id}>
        {(id) => (
          <Workspace
            library={id()}
            libraries={(libraries.data() ?? []).map((l) => ({ id: l.id, label: l.name }))}
            drafts={drafts}
          />
        )}
      </Each>
    </View>
  );
}

function Workspace(p: {
  library: string;
  libraries: { id: string; label: string }[];
  drafts: ReturnType<typeof useDrafts>;
}) {
  const library = untracked(() => p.library), drafts = untracked(() => p.drafts);
  const tree = useTree(() => library);
  const choice = useChoice(tree);
  const query = signal("");
  const only = signal("all");
  const searching = computed(() => !!query().trim() || only() !== "all");
  const rows = signal<editor.FoundRow[]>([]);
  const total = signal<number | undefined>(undefined);
  const next = signal<string | undefined>(undefined);
  const busy = signal(false);
  const error = signal("");
  /** A narrow window shows the tree or the item. */
  const listed = signal(true);
  const match = signal<review.ReviewRow[]>([]);
  let turn = 0;

  async function search(more = false) {
    if (more && (untracked(busy) || !untracked(next))) return;
    const mine = ++turn;
    busy.set(true);
    error.set("");
    try {
      const page = await editor.searchTree(
        library,
        { q: untracked(query).trim(), only: untracked(only) },
        more ? untracked(next) : undefined,
      );
      if (mine !== turn) return;
      rows.update((had) => more ? [...had, ...page.rows] : page.rows);
      next.set(page.next ?? undefined);
      if (!more) total.set(page.total ?? undefined);
    } catch (e) {
      if (mine === turn) error.set(describe(e));
    } finally {
      if (mine === turn) busy.set(false);
    }
  }
  effect(() => {
    query();
    only();
    if (!untracked(searching)) return;
    const timer = setTimeout(() => void search(), 250);
    cleanup(() => clearTimeout(timer));
  });
  async function redraw(id: string) {
    const row = await choice.redraw(id);
    if (row) rows.update((had) => had.map((r) => r.id === id ? { ...row, under: r.under } : r));
  }
  /** Next in a search is the next one that was found. */
  async function after(id: string) {
    const at = untracked(rows).findIndex((r) => r.id === id);
    if (at < 0) return undefined;
    if (at === untracked(rows).length - 1) await search(true);
    return untracked(rows)[at + 1];
  }
  // At the end of a search, the tree opens at the item that was chosen in it.
  let searched = false;
  effect(() => {
    const now = searching();
    const row = untracked(choice.chosen);
    if (searched && !now && row) void choice.find(row.id).catch(() => {});
    searched = now;
  });
  void tree.load();
  const start = untracked(wanted);
  if (start) {
    queueMicrotask(() => wanted.set(undefined));
    listed.set(false);
    void choice.find(start).catch((e) => error.set(describe(e)));
  }
  const choose = (row: editor.TreeRow, under?: string, passing?: boolean) => {
    choice.choose(row, passing);
    if (under !== undefined) choice.under.set(under);
    listed.set(false);
  };
  const showTree = computed(() => sideBySide() || listed());
  const showItem = computed(() => sideBySide() || !listed());
  const shown = computed(() => !!choice.shown());
  const matchable = computed(() =>
    ["movie", "series", "artist", "album"].includes(choice.shown()?.kind ?? "")
  );
  const waiting = computed(() => drafts.unsaved().length);
  const left = () => (
    <View
      style={{
        width: sideBySide() ? 330 : "100%",
        borderRightWidth: sideBySide() ? 1 : 0,
        borderColor: ink.rule,
        backgroundColor: ink.mutedGlass,
      }}
    >
      <View style={{ padding: 12, gap: 10 }}>
        <View style={[row, { gap: 8 }]}>
          <Pick
            id="editor-library"
            label="Library"
            items={p.libraries}
            value={library}
            choose={(id) => last.set(id)}
          />
          <Pick
            id="editor-filter"
            label="Show"
            items={filters}
            value={only()}
            choose={(id) => only.set(id)}
          />
        </View>
        <Field
          id="editor-search"
          label="Search this library"
          value={query()}
          change={(text) => query.set(text)}
          submit={() => void search()}
        />
        {searching()
          ? (
            <Text testID="editor-total" style={[type.meta, { fontSize: 12 }]}>
              {error() || (busy() && !rows().length
                ? "Searching…"
                : total() !== undefined
                ? count(total()!) + " found"
                : rows().length
                ? "Many found"
                : "Nothing found")}
            </Text>
          )
          : null}
      </View>
      {searching()
        ? (
          <Found
            rows={rows()}
            chosen={choice.chosen()?.id}
            unsaved={(id) => drafts.count(id) > 0}
            choose={choose}
            end={() => void search(true)}
          />
        )
        : (
          <TreeView
            tree={tree}
            chosen={choice.chosen()?.id}
            unsaved={(id) => drafts.count(id) > 0}
            choose={(row, passing) => choose(row, undefined, passing)}
          />
        )}
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      <View
        testID="metadata-editor"
        style={{
          flexDirection: "row",
          height: Math.max(440, windowSize().height - (compact() ? 250 : 300)),
          borderRadius: radius.card,
          borderWidth: 1,
          borderColor: ink.rule,
          backgroundColor: ink.surface,
          overflow: "hidden",
        }}
      >
        {showTree() ? left() : null}
        {showItem()
          ? shown()
            ? (
              <Panel
                library={library}
                item={choice.shown()!}
                under={choice.under()}
                drafts={drafts}
                tree={tree}
                redraw={(id) => void redraw(id)}
                choose={searching()
                  ? (row) =>
                    choose(
                      row,
                      untracked(rows).find((r) => r.id === row.id)?.under.map(rowName)
                        .join(" › "),
                    )
                  : choice.choose}
                after={searching() ? after : undefined}
                find={(id) => void choice.find(id)}
                extra={
                  <View style={[row, { gap: 8 }]}>
                    {sideBySide() ? null : (
                      <Button
                        small
                        id="editor-list"
                        icon="libraryList"
                        label="All titles"
                        press={() => listed.set(true)}
                      />
                    )}
                    {matchable()
                      ? (
                        <Button
                          small
                          id="editor-match"
                          label="Fix match"
                          press={() => {
                            const item = untracked(choice.shown)!;
                            void findMatch({ id: item.id, library, title: item.name })
                              .then((found) => found && match.set([found]));
                          }}
                        />
                      )
                      : null}
                  </View>
                }
              />
            )
            : (
              <View style={{ flex: 1, padding: 28, gap: 10 }}>
                {error()
                  ? (
                    <Notice
                      tone="poor"
                      text={error()}
                      action={<Retry small label="Retry" press={() => void tree.load()} />}
                    />
                  )
                  : null}
                <Text style={type.section}>Choose a title</Text>
                <Text style={[type.meta, { lineHeight: 19 }]}>
                  Open a title for its seasons and episodes, or its albums and songs. The arrow keys
                  walk through the list.
                </Text>
              </View>
            )
          : null}
      </View>
      {waiting() > 1
        ? (
          <Text style={type.meta}>
            {count(waiting()) + " items have changes that are not saved."}
          </Text>
        )
        : null}
      <MatchDialogs library={library} open={match} />
    </View>
  );
}

function Pick(p: {
  id: string;
  label: string;
  items: { id: string; label: string }[];
  value: string;
  choose: (id: string) => void;
}) {
  const now = () => p.items.find((i) => i.id === p.value)?.label ?? p.label;
  return (
    <MenuButton
      testID={p.id}
      accessibilityLabel={p.label + ": " + now()}
      items={p.items.map((i) => ({ ...i, checked: i.id === p.value }))}
      onSelect={(e) => p.choose(e.id)}
      boxStyle={{ flex: 1, minWidth: 0 }}
      style={[row, {
        gap: 8,
        height: 36,
        paddingHorizontal: 12,
        borderRadius: radius.button,
        backgroundColor: ink.glass,
      }]}
      hoverStyle={{ backgroundColor: ink.raised }}
    >
      <Text style={[type.label, { fontSize: 13, flex: 1, numberOfLines: 1 }]}>{now()}</Text>
      <Icon name="sort" size={13} color={ink.muted} />
    </MenuButton>
  );
}
