import { computed, signal, Text, untracked, View } from "nsh";
import { describe } from "../../../api/client";
import * as editor from "../../../api/editor";
import { Button } from "../../../components/Controls";
import { Modal } from "../../../components/Modal";
import { Retry } from "../../../components/Retry";
import { ink, type } from "../../../theme";
import { Notice } from "../parts";
import { useDrafts } from "./drafts";
import { Panel, sideBySide, useChoice } from "./Editor";
import { useTree } from "./tree";
import { TreeView } from "./TreeView";

/**
 * Edits a title, a season or an episode over the page it is on. The tree has the whole
 * title, so the rest of a show is one click away.
 */
export function EditorWindow(p: { id: string; title: string; close: () => void }) {
  const id = untracked(() => p.id);
  const start = signal<{ library: string; top: editor.TreeRow } | undefined>(undefined);
  const error = signal("");
  const drafts = useDrafts();
  async function load() {
    error.set("");
    try {
      const { path, library_id, row } = await editor.itemPath(id);
      const top = path.length > 1 ? (await editor.itemPath(path[0].id)).row : row;
      start.set({ library: library_id, top });
    } catch (e) {
      error.set(describe(e));
    }
  }
  void load();
  const ready = computed(() => !!start());
  return (
    <Modal
      label={"Edit " + p.title}
      eyebrow="Edit"
      title={start()?.top.name ?? p.title}
      closeId="close-edit"
      close={p.close}
      form
      unsaved={() => drafts.unsaved().length > 0}
      width={1180}
      height="90%"
    >
      {error()
        ? (
          <View style={{ padding: 20 }}>
            <Notice
              tone="poor"
              text={"Could not open the editor. " + error()}
              action={<Retry small label="Retry" press={() => void load()} />}
            />
          </View>
        )
        : null}
      {ready()
        ? <Body {...untracked(start)!} id={id} drafts={drafts} />
        : error()
        ? null
        : <Text style={[type.meta, { padding: 20 }]}>Loading…</Text>}
    </Modal>
  );
}

function Body(p: {
  id: string;
  library: string;
  top: editor.TreeRow;
  drafts: ReturnType<typeof useDrafts>;
}) {
  const { library, top, id, drafts } = untracked(() => ({ ...p }));
  const tree = useTree(() => library, top);
  const choice = useChoice(tree);
  /** A narrow window shows the tree or the item. */
  const listed = signal(false);
  const branched = top.has_children;
  if (id === top.id) {
    choice.choose(top);
    choice.shown.set(top);
    if (branched) void tree.unfold(top.id);
  } else void choice.find(id).catch(() => choice.choose(top));
  const showTree = computed(() => branched && (sideBySide() || listed()));
  const showItem = computed(() => !branched || sideBySide() || !listed());
  const shown = computed(() => !!choice.shown());
  return (
    <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
      {showTree()
        ? (
          <View
            style={{
              width: sideBySide() ? 300 : "100%",
              borderRightWidth: sideBySide() ? 1 : 0,
              borderColor: ink.rule,
              backgroundColor: ink.mutedGlass,
            }}
          >
            <TreeView
              tree={tree}
              chosen={choice.chosen()?.id}
              unsaved={(x) => drafts.count(x) > 0}
              choose={(row, passing) => {
                choice.choose(row, passing);
                listed.set(false);
              }}
            />
          </View>
        )
        : null}
      {showItem() && shown()
        ? (
          <Panel
            library={library}
            item={choice.shown()!}
            under={choice.under()}
            drafts={drafts}
            tree={tree}
            redraw={(x) => void choice.redraw(x)}
            choose={choice.choose}
            find={(x) => void choice.find(x)}
            extra={branched && !sideBySide()
              ? (
                <Button
                  small
                  id="edit-list"
                  icon="libraryList"
                  label="All parts"
                  press={() => listed.set(true)}
                />
              )
              : undefined}
          />
        )
        : null}
    </View>
  );
}
