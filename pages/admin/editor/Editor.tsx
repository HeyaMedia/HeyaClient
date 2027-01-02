// The one place to correct a library: a tree of titles on the left, and the details,
// pictures and files of the chosen one on the right. It opens as a window from a title,
// and as a page in Administration.
import {
  cleanup,
  computed,
  effect,
  type JSX,
  keymap,
  signal,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import { later, plural, said, t } from "../../../i18n";
import { describe } from "../../../api/client";
import * as editor from "../../../api/editor";
import { Button } from "../../../components/Controls";
import { notify } from "../../../components/Toast";
import { ink, row, type } from "../../../theme";
import { Choices } from "../parts";
import { Artwork } from "./Artwork";
import { Details } from "./Details";
import { type Drafts } from "./drafts";
import { Files } from "./Files";
import { rowName, type Tree } from "./tree";
import { signs } from "./TreeView";

const kinds: Record<string, string> = {
  movie: later("Movie"),
  music_video: later("Music video"),
  series: later("Series"),
  season: later("Season"),
  episode: later("Episode"),
  artist: later("Artist"),
  album: later("Album"),
  track: later("Song"),
  book: later("Book"),
  audiobook: later("Audiobook"),
};
/** The part that was open last, so the next item shows the same one. */
const part = signal("details");

/** The chosen item: its name and signs, its three parts and the row that saves. */
export function Panel(p: {
  library: string;
  item: editor.TreeRow;
  /** What holds it, such as the series of an episode. */
  under?: string;
  drafts: Drafts;
  tree: Tree;
  /** Reads the item's row again after a change. */
  redraw: (id: string) => void;
  choose: (row: editor.TreeRow) => void;
  /** What Next goes to, in place of the next one in the tree. */
  after?: (id: string) => Promise<editor.TreeRow | undefined>;
  find: (id: string) => void;
  /** Beside the name, such as "Fix match". */
  extra?: JSX.Element;
  close?: () => void;
}) {
  const item = () => p.item;
  const id = computed(() => p.item.id);
  const drafts = untracked(() => p.drafts), tree = untracked(() => p.tree);
  const busy = signal(false);
  const error = signal("");
  const count = () => drafts.count(id());
  const wrong = () => Object.keys(drafts.problems(id())).length > 0;
  async function save(next = false) {
    if (untracked(busy)) return;
    const now = untracked(id);
    if (untracked(wrong)) return error.set(t("Correct the marked field first."));
    busy.set(true);
    error.set("");
    try {
      if (untracked(count)) {
        await drafts.save(now);
        p.redraw(now);
        notify(t("Saved. Scans and refreshes keep your changes."), { tone: "good" });
      }
      if (next) {
        const row = await (p.after ?? tree.after)(now);
        if (row) p.choose(row);
        else notify(t("This is the last one."));
      }
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  cleanup(keymap.bind({ "mod+s": () => void save(), "mod+enter": () => void save(true) }));
  const saves = computed(() => part() === "details" || count() > 0);
  const nexts = computed(() =>
    !!p.after || ["episode", "season", "track", "album"].includes(item().kind)
  );
  return (
    <View testID="editor-panel" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 16, gap: 12 }}>
        <View style={[row, { gap: 12 }]}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={[type.title, { fontSize: 18, numberOfLines: 1 }]}>{rowName(item())}</Text>
            <Text style={[type.meta, { fontSize: 12.5, numberOfLines: 1 }]}>
              {[
                said(kinds[item().kind]) ?? item().kind,
                p.under,
                item().year,
                ...signs(item(), count() > 0),
              ].filter(Boolean).join("  ·  ")}
            </Text>
          </View>
          {p.extra ?? null}
        </View>
        <Choices
          id="edit-tab"
          name={t("Part")}
          items={[
            { id: "details", label: t("Details") },
            { id: "artwork", label: t("Artwork") },
            { id: "files", label: t("Files") },
          ]}
          value={part()}
          choose={(v) => part.set(v)}
        />
      </View>
      <Each of={[id()]} key={(x) => x}>
        {(x) => (
          <View style={{ flex: 1, minHeight: 0 }}>
            {part() === "details"
              ? <Details id={x()} drafts={drafts} busy={busy()} save={() => void save()} />
              : part() === "artwork"
              ? <Artwork id={x()} kind={item().kind} changed={() => p.redraw(x())} />
              : <Files id={x()} library={p.library} kind={item().kind} choose={p.find} />}
          </View>
        )}
      </Each>
      <View
        style={[row, {
          gap: 10,
          minHeight: 64,
          paddingVertical: 12,
          paddingHorizontal: 20,
          borderTopWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Text
          testID="edit-note"
          style={[type.meta, {
            flex: 1,
            numberOfLines: 2,
            color: error() ? ink.poor : ink.secondary,
          }]}
        >
          {error() || (count()
            ? plural(count(), "{n} change not saved", "{n} changes not saved")
            : part() === "artwork"
            ? t("A chosen picture counts at once.")
            : part() === "details"
            ? t("Only this server uses your changes.")
            : "")}
        </Text>
        {count()
          ? (
            <Button
              small
              quiet
              id="edit-undo"
              label={t("Undo the changes")}
              disabled={busy()}
              press={() => drafts.drop(untracked(id))}
            />
          )
          : null}
        {nexts()
          ? (
            <Button
              small
              id="save-next"
              label={count() ? t("Save and next") : t("Next")}
              disabled={busy()}
              press={() => void save(true)}
            />
          )
          : null}
        {saves()
          ? (
            <Button
              small
              primary
              id="save-edit"
              label={busy() ? t("Saving…") : t("Save")}
              disabled={busy() || !count() || wrong()}
              press={() => void save()}
            />
          )
          : null}
      </View>
    </View>
  );
}

/** A window too narrow for the tree and the item side by side shows one of them. */
export const sideBySide = () => windowSize().width >= 820;

/** The state both editors share: what is chosen, and the way to it. */
export function useChoice(tree: Tree) {
  const chosen = signal<editor.TreeRow | undefined>(undefined);
  const under = signal("");
  const shown = signal<editor.TreeRow | undefined>(undefined);
  // Holding an arrow key passes many rows. Only the one it rests on loads.
  effect(() => {
    const row = chosen();
    const timer = setTimeout(() => shown.set(row), 120);
    cleanup(() => clearTimeout(timer));
  });
  /** Opens the branches down to an item and chooses it. */
  async function find(id: string) {
    const { path, row } = await editor.itemPath(id);
    const top = path[0];
    if (top) {
      // The way to an item only names its parents. Their signs come with their own row.
      tree.pin(
        top.id === row.id
          ? row
          : { ...top, has_children: true, edited: false, missing_picture: false, state: "" },
      );
      if (top.id !== row.id) void tree.redraw(top.id);
    }
    for (const step of path.slice(0, -1)) await tree.unfold(step.id);
    under.set(path.slice(0, -1).map(rowName).join(" › "));
    chosen.set(row);
    shown.set(row);
    return { path, row };
  }
  function choose(row: editor.TreeRow, passing = false) {
    const line = untracked(tree.lines).find((l) => l.key === row.id);
    const names: string[] = [];
    let at = line && "row" in line ? line.under : undefined;
    while (at) {
      const parent = untracked(tree.lines).find((l) => l.key === at);
      if (!parent || !("row" in parent)) break;
      names.unshift(rowName(parent.row));
      at = parent.under;
    }
    under.set(names.join(" › "));
    chosen.set(row);
    if (!passing) shown.set(row);
  }
  /** Reads a changed item's row again, for the tree and for the heading. */
  async function redraw(id: string) {
    const row = await tree.redraw(id);
    if (!row) return undefined;
    if (untracked(chosen)?.id === id) chosen.set(row);
    if (untracked(shown)?.id === id) shown.set(row);
    return row;
  }
  return { chosen, shown, under, find, choose, redraw };
}
