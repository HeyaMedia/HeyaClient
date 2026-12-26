import { cleanup, keymap, List, Text, View, type ViewRef } from "nsh";
import { later, said, t } from "../../../i18n";
import type { FoundRow, TreeRow } from "../../../api/editor";
import { Tap } from "../../../components/Controls";
import { Icon } from "../../../components/Icon";
import { Retry } from "../../../components/Retry";
import { ink, radius, row as line, type } from "../../../theme";
import { type Line, rowName, type Tree } from "./tree";

const states: Record<string, string> = {
  none: later("No match"),
  review: later("Match waits for review"),
  failed: later("Lookup failed"),
};
/** What a row's signs mean, in words. */
export const signs = (row: TreeRow, unsaved: boolean) =>
  [
    unsaved ? t("Not saved") : row.edited ? t("Changed by hand") : "",
    said(states[row.state]),
    row.missing_picture ? t("No picture") : "",
  ].filter(Boolean);

function Signs(p: { row: TreeRow; unsaved: boolean }) {
  return (
    <View style={[line, { gap: 6 }]}>
      {p.row.missing_picture ? <Icon name="image" size={13} color={ink.muted} /> : null}
      {said(states[p.row.state])
        ? <Icon name="info" size={13} color={p.row.state === "failed" ? ink.poor : ink.fair} />
        : null}
      {p.unsaved || p.row.edited
        ? (
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: p.unsaved ? ink.clear : ink.accent,
              borderWidth: 1.5,
              borderColor: ink.accent,
            }}
          />
        )
        : null}
    </View>
  );
}

function RowTap(p: {
  row: TreeRow;
  depth: number;
  chosen: boolean;
  unsaved: boolean;
  open?: boolean;
  under?: string;
  choose: () => void;
  toggle?: () => void;
}) {
  return (
    <View style={[line, { paddingLeft: p.depth * 15 }]}>
      {p.toggle && p.row.has_children
        ? (
          <Tap
            id={"tree-fold-" + p.row.id}
            label={p.open
              ? t("Close {row}", { row: rowName(p.row) })
              : t("Open {row}", { row: rowName(p.row) })}
            press={p.toggle}
            style={{
              width: 24,
              height: 34,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.button,
            }}
          >
            <View style={{ transform: [{ rotate: p.open ? "90deg" : "0deg" }] }}>
              <Icon name="right" size={12} color={ink.muted} />
            </View>
          </Tap>
        )
        : <View style={{ width: p.toggle ? 24 : 8 }} />}
      <Tap
        id={"tree-" + p.row.id}
        label={[rowName(p.row), ...signs(p.row, p.unsaved)].join(", ")}
        selected={p.chosen}
        press={p.choose}
        hover={{ backgroundColor: ink.hover }}
        style={[line, {
          flex: 1,
          minWidth: 0,
          minHeight: p.under ? 46 : 34,
          gap: 8,
          paddingHorizontal: 9,
          borderRadius: radius.button,
          backgroundColor: p.chosen ? ink.selected : ink.clear,
        }]}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text
            style={[type.label, {
              fontSize: 13,
              numberOfLines: 1,
              color: p.chosen ? ink.accent : ink.text,
            }]}
          >
            {rowName(p.row)}
          </Text>
          {p.under
            ? <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>{p.under}</Text>
            : null}
        </View>
        <Signs row={p.row} unsaved={p.unsaved} />
      </Tap>
    </View>
  );
}

/** Up and Down walk through the rows; Right and Left open and close a branch. */
function useKeys(keys: Record<string, () => void>) {
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);
  return {
    onFocus: () => {
      release();
      unbind = keymap.bind(keys, { forFocus: true });
    },
    onBlur: release,
  };
}

type RowLine = Extract<Line, { row: TreeRow }>;
type EndLine = Extract<Line, { more: string }>;
const rowsOf = (l: Line): RowLine[] => "row" in l ? [l] : [];
const endsOf = (l: Line): EndLine[] => "row" in l ? [] : [l];

export function TreeView(p: {
  tree: Tree;
  chosen: string | undefined;
  unsaved: (id: string) => boolean;
  /** `passing`: an arrow key went there and may go on. */
  choose: (row: TreeRow, passing?: boolean) => void;
}) {
  let box: ViewRef | undefined;
  const tree = p.tree;
  const at = () => tree.lines().findIndex((l) => l.key === p.chosen);
  const step = (by: number) => {
    const lines = tree.lines();
    for (let i = at() + by; i >= 0 && i < lines.length; i += by) {
      const next = lines[i];
      if ("row" in next) return p.choose(next.row, true);
    }
  };
  const keys = useKeys({
    down: () => step(1),
    up: () => step(-1),
    right: () => {
      const now = tree.lines()[at()];
      if (!now || !("row" in now) || !now.row.has_children) return;
      if (tree.open().includes(now.row.id)) step(1);
      else void tree.unfold(now.row.id);
    },
    left: () => {
      const now = tree.lines()[at()];
      if (!now || !("row" in now)) return;
      if (tree.open().includes(now.row.id)) return tree.fold(now.row.id);
      const parent = tree.lines().find((l) => l.key === now.under);
      if (parent && "row" in parent) p.choose(parent.row, true);
    },
  });
  return (
    <View
      ref={(node) => {
        box = node;
      }}
      testID="editor-tree"
      role="tree"
      accessibilityLabel={t("Titles")}
      style={{ flex: 1, minHeight: 0 }}
      {...keys}
    >
      <List
        each={tree.lines()}
        keyExtractor={(l: Line) => l.key}
        estimatedItemSize={34}
        style={{ flex: 1 }}
        contentStyle={{ padding: 8 }}
      >
        {(l) => (
          // The list uses a line again for another row, so each kind has its own branch.
          <View>
            <Each of={rowsOf(l())} key={(x) => x.key}>
              {(x) => (
                <RowTap
                  row={x().row}
                  depth={x().depth}
                  chosen={p.chosen === x().key}
                  unsaved={p.unsaved(x().key)}
                  open={tree.open().includes(x().key)}
                  choose={() => {
                    box?.focus?.();
                    p.choose(x().row);
                  }}
                  toggle={() =>
                    tree.open().includes(x().key) ? tree.fold(x().key) : void tree.unfold(x().key)}
                />
              )}
            </Each>
            <Each of={endsOf(l())} key={(x) => x.key}>
              {(x) => <End line={x()} tree={tree} />}
            </Each>
          </View>
        )}
      </List>
    </View>
  );
}

function End(p: { line: EndLine; tree: Tree }) {
  const more = () => void p.tree.load(p.line.more, !!p.line.branch.rows.length);
  return (
    <View style={{ paddingLeft: 24 + p.line.depth * 15, paddingVertical: 4, gap: 6 }}>
      {p.line.branch.error
        ? (
          <>
            <Text style={[type.meta, { color: ink.poor }]}>{p.line.branch.error}</Text>
            <Retry small label={t("Retry")} press={more} />
          </>
        )
        : p.line.branch.loading
        ? <Text style={[type.meta, { fontSize: 12 }]}>{t("Loading…")}</Text>
        : (
          <Tap id={"tree-more-" + p.line.more} label={t("Show more")} press={more}>
            <Text style={[type.label, { fontSize: 13, color: ink.accent }]}>{t("Show more")}</Text>
          </Tap>
        )}
    </View>
  );
}

/** What a search or a filter found, each with the title that holds it. */
export function Found(p: {
  rows: FoundRow[];
  chosen: string | undefined;
  unsaved: (id: string) => boolean;
  choose: (row: TreeRow, under: string) => void;
  end: () => void;
}) {
  return (
    <List
      each={p.rows}
      keyExtractor={(r) => r.id}
      estimatedItemSize={46}
      onLoadMore={p.end}
      style={{ flex: 1 }}
      contentStyle={{ padding: 8 }}
    >
      {(r) => (
        <RowTap
          row={r()}
          depth={0}
          under={r().under.map(rowName).join(" › ") || String(r().year ?? "") || r().kind}
          chosen={p.chosen === r().id}
          unsaved={p.unsaved(r().id)}
          choose={() => p.choose(r(), r().under.map(rowName).join(" › "))}
        />
      )}
    </List>
  );
}
