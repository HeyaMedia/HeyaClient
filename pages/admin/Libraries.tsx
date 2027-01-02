import { scanAll, stopScans } from "./ScanTracker";
import { computed, Scroll, signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import { ink, inset, mainWidth, rounding, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Page } from "../../components/Layout";
import { backToLibraries, current, type Entry, openAdminLibrary } from "../../store";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import { sized } from "../../api/artwork";
import type { AdminLibrary, LibraryPathInput } from "../../api/admin";
import { describe } from "../../api/client";
import { live, onNews, whileWork } from "../../api/live";
import { type Kind, kinds } from "../../api/types";
import { Choices, Field, Freshness, narrow, Notice, outcome, Panel, Part, Pending } from "./parts";
import {
  byKind,
  EditLibrary,
  kindIcons,
  LibraryCard,
  LibraryTotals,
  summary,
} from "./LibraryCards";
import { LibraryDetail } from "./LibraryDetail";
import { pathDraft, PathFields, pathProblem, readPath } from "./Smb";
import { AnalyzeMusic } from "./Sonic";
import { TrashPanel } from "./Trash";
import { count, named } from "./format";

function AddLibrary(p: { roots: () => string[]; close: () => void; added: (id: string) => void }) {
  let nextId = 0;
  const newPath = () => ({
    id: ++nextId === 1 ? "new-library" : "new-library-path-" + nextId,
    draft: pathDraft(untracked(p.roots)),
  });
  const drafts = signal([newPath()]);
  const name = signal("");
  const kind = signal<Kind>("movies");
  const busy = signal(false);
  const error = signal("");
  const finish = () => {
    for (const { draft } of untracked(drafts)) draft.clear();
    p.close();
  };
  const close = () => {
    if (!untracked(busy)) finish();
  };

  async function add() {
    if (untracked(busy)) return;
    const title = untracked(name).trim();
    if (!title) return error.set(t("Enter a name."));
    const paths: LibraryPathInput[] = [];
    for (const [index, { draft }] of untracked(drafts).entries()) {
      try {
        paths.push(readPath(draft));
      } catch (e) {
        return error.set(
          e instanceof Error
            ? t("Folder {index}. {message}", { index: index + 1, message: e.message })
            : t("Folder {index}. Check the folder settings.", { index: index + 1 }),
        );
      }
    }
    busy.set(true);
    error.set("");
    try {
      const { id } = await admin.addLibrary({ name: title, kind: untracked(kind), paths });
      p.added(id);
      finish();
    } catch (e) {
      const shares = paths.flatMap((path) => path.storage === "smb" ? [path] : []);
      error.set(
        pathProblem(
          e,
          shares.length === paths.length ? shares.find((s) => s.local_path) : undefined,
        ),
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      tall
      label={t("Add library")}
      title={t("Add library")}
      closeId="close-add-library"
      close={close}
      width={600}
    >
      <>
        <Scroll style={{ flex: 1 }} contentStyle={{ gap: 14, padding: 20 }}>
          <Field
            id="new-library-name"
            label={t("Name")}
            value={name()}
            change={(v) => name.set(v)}
            placeholder={t("For example, Films")}
          />
          <Choices
            id="new-library-kind"
            label={t("Kind")}
            items={kinds.map((id) => ({
              id,
              label: named(id),
              icon: kindIcons[id],
              tint: id,
            }))}
            value={kind()}
            choose={(id) => {
              const selected = kinds.find((k) => k === id);
              if (selected) kind.set(selected);
            }}
          />
          <Each of={drafts()} key={(item) => item.id}>
            {(item) => (
              <View
                style={{
                  gap: 12,
                  padding: 14,
                  ...rounding.button,
                  backgroundColor: ink.raised,
                }}
              >
                <PathFields id={item().id} draft={item().draft} roots={p.roots()} />
                {drafts().length > 1
                  ? (
                    <Button
                      small
                      quiet
                      label={t("Remove folder")}
                      id={item().id + "-remove"}
                      disabled={busy()}
                      press={() => {
                        const path = untracked(item);
                        path.draft.clear();
                        drafts.update((all) => all.filter((x) => x.id !== path.id));
                      }}
                    />
                  )
                  : null}
              </View>
            )}
          </Each>
          <Button
            small
            id="new-library-add-folder"
            icon="plus"
            label={t("Add folder")}
            disabled={busy()}
            press={() => drafts.update((all) => [...all, newPath()])}
          />
        </Scroll>
        <View style={{ padding: 16, gap: 10, borderTopWidth: 1, borderColor: ink.rule }}>
          {error() ? <Notice id="add-library-error" tone="poor" text={error()} /> : null}
          <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
            <Button quiet label={t("Cancel")} disabled={busy()} press={close} />
            <Button
              id="add-library-save"
              primary
              icon="plus"
              label={busy() ? t("Adding…") : t("Add library")}
              disabled={busy()}
              press={() => void add()}
            />
          </View>
        </View>
      </>
    </Modal>
  );
}

const contentWidth = () => Math.min(1280, mainWidth() - inset() * 2);
const gridCols = (n: number) =>
  narrow() ? 1 : Math.max(2, Math.min(n, Math.floor((contentWidth() + 16) / 316)));
const cardWidth = (n: number) => {
  const cols = gridCols(n);
  return cols === 1 ? undefined : Math.floor((contentWidth() - (cols - 1) * 16) / cols);
};

type Dialog = { kind: "add" } | { kind: "edit"; id: string } | {
  kind: "sonic";
  library: AdminLibrary;
};
function libraryActions() {
  return {
    started: signal<Record<string, number | undefined>>({}),
    say: outcome(),
    pictures: new Map<string, string>(),
  };
}
const actionsByGrid = new WeakMap<Entry, ReturnType<typeof libraryActions>>();

export function LibrariesPanel() {
  const page = untracked(current);
  const detail = page.adminLibrary;
  const grid = detail?.grid ?? page;
  const actions = actionsByGrid.get(grid) ?? libraryActions();
  actionsByGrid.set(grid, actions);
  const { started, say } = actions;
  const libraries = live(admin.libraries, whileWork(10_000));
  const roots = live(admin.roots);
  // The server measures sizes rarely, so this does not need to ask often.
  const storage = live(admin.storage, onNews);
  const sizes = computed(() => new Map(storage.data()?.libraries.map((s) => [s.id, s])));
  // Only the grid shows them, not the page of one library.
  const cards = detail ? undefined : live(admin.libraryCards, whileWork(60_000));
  const numbers = computed(() => new Map(cards?.data()?.libraries.map((c) => [c.id, c])));
  // One picture per library and visit: a later answer does not change it under the reader.
  function picture(id: string) {
    const offered = numbers().get(id)?.pictures ?? [];
    if (!actions.pictures.has(id) && offered.length) {
      actions.pictures.set(id, offered[Math.floor(Math.random() * offered.length)].url);
    }
    return sized(actions.pictures.get(id), 640) ?? undefined;
  }
  const media = computed(() => [...sizes().values()].reduce((n, s) => n + s.bytes, 0));
  const approved = () => roots.data() ?? [];
  const dialog = signal<Dialog | null>(null);
  const refresh = () => void libraries.refresh();
  const list = computed(() => [...(libraries.data() ?? [])].sort(byKind));
  const selected = computed(() => list().find((library) => library.id === detail?.id));
  const onStarted = (library: string, job: number) =>
    started.update((all) => ({ ...all, [library]: job }));
  const dismiss = (library: string) =>
    started.update((all) => {
      const next = { ...all };
      delete next[library];
      return next;
    });
  const closeDialog = () => dialog.set(null);
  const edited = computed(() => {
    const open = dialog();
    return open?.kind === "edit" ? list().find((l) => l.id === open.id) : undefined;
  });
  const starting = signal<string | null>(null);
  async function scan(library: AdminLibrary) {
    if (untracked(starting)) return;
    starting.set(library.id);
    try {
      const { job_id } = await admin.startScan(library.id, {});
      onStarted(library.id, job_id);
      refresh();
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      starting.set(null);
    }
  }
  /** A new library fills at once. If the scan does not start, the library is there all the same,
   * and its own button starts one. */
  async function begin(id: string) {
    refresh();
    try {
      onStarted(id, (await admin.startScan(id, {})).job_id);
      refresh();
    } catch (e) {
      say.say(describe(e), "poor");
    }
  }
  const scanning = signal(false);
  const active = () => list().some((l) => l.last_scan && !l.last_scan.finished_at);
  async function allScans(work: () => Promise<string>) {
    scanning.set(true);
    try {
      say.say(await work());
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      scanning.set(false);
      refresh();
    }
  }
  if (detail) {
    return (
      <>
        <If when={selected()}>
          {(library) => (
            <LibraryDetail
              library={library}
              roots={approved}
              refresh={refresh}
              removed={(message) => {
                dismiss(detail.id);
                say.say(message);
                if (untracked(current).adminLibrary === detail) backToLibraries();
                refresh();
              }}
              openSonic={(library) => dialog.set({ kind: "sonic", library })}
              job={() => started()[detail.id]}
              dismissJob={() => dismiss(detail.id)}
              onStarted={onStarted}
            />
          )}
        </If>
        {!selected()
          ? (
            <Page>
              <Panel wide>
                <Button
                  id="library-back-to-grid"
                  label={t("Back to libraries")}
                  icon="left"
                  press={backToLibraries}
                />
                <Pending live={libraries} id="libraries" what={t("the library")} />
                {libraries.data()
                  ? <Notice tone="quiet" text={t("This library is no longer available.")} />
                  : null}
              </Panel>
            </Page>
          )
          : null}
        <If when={dialog()}>
          {(open) => {
            const value = open();
            return value.kind === "sonic"
              ? (
                <AnalyzeMusic
                  library={value.library}
                  close={closeDialog}
                  done={(text) => say.say(text)}
                />
              )
              : null;
          }}
        </If>
      </>
    );
  }

  return (
    <Panel wide>
      {say.view("libraries-outcome")}
      <Part
        id="libraries"
        title={t("Libraries")}
        note={libraries.data() ? count(list().length) : undefined}
        extra={
          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
            {active()
              ? (
                <Button
                  small
                  id="cancel-scans"
                  icon="close"
                  label={t("Stop scans")}
                  disabled={scanning()}
                  press={() => void allScans(stopScans)}
                />
              )
              : null}
            {list().length
              ? (
                <Button
                  small
                  id="scan-all"
                  icon="play"
                  label={t("Scan all")}
                  disabled={scanning()}
                  press={() => void allScans(scanAll)}
                />
              )
              : null}
            <Button
              small
              primary
              id="add-library"
              icon="plus"
              label={t("Add library")}
              press={() => dialog.set({ kind: "add" })}
            />
          </View>
        }
      >
        <Pending live={libraries} id="libraries" what={t("libraries")} />
        <Freshness live={libraries} id="libraries" />
        {libraries.data() && !list().length
          ? (
            <Text style={type.body}>
              {t(
                "Add a library with a folder on the server or on your network. Heya then looks for your media there.",
              )}
            </Text>
          )
          : null}
        {list().length
          ? (
            <Text testID="libraries-summary" style={[type.body, { color: ink.secondary }]}>
              {summary(
                list(),
                (cards?.data()?.libraries ?? []).reduce((n, c) => n + c.problems, 0),
              )}
            </Text>
          )
          : null}
        {list().length
          ? (
            <LibraryTotals
              libraries={list()}
              storage={storage.data()}
              numbers={cards?.data()?.libraries}
            />
          )
          : null}
        <View
          testID="library-grid"
          style={narrow()
            ? { gap: 14 }
            : [row, { flexWrap: "wrap", gap: 16, alignItems: "stretch" }]}
        >
          <Each of={list()} key={(l) => l.id}>
            {(l) => (
              <LibraryCard
                library={l}
                width={cardWidth(list().length)}
                size={sizes().get(l().id)}
                items={numbers().get(l().id)?.items}
                problems={numbers().get(l().id)?.problems}
                picture={picture(l().id)}
                total={media()}
                busy={starting() === l().id}
                job={started()[l().id]}
                dismiss={() => dismiss(l().id)}
                refresh={refresh}
                open={(tab) => openAdminLibrary(l().id, tab)}
                scan={() => void scan(l())}
                edit={() => dialog.set({ kind: "edit", id: l().id })}
              />
            )}
          </Each>
        </View>
      </Part>
      {approved().length
        ? (
          <Part id="roots" title={t("Allowed local folders")}>
            <Each of={approved()} key={(root) => root}>
              {(root) => <Text style={type.mono}>{root()}</Text>}
            </Each>
          </Part>
        )
        : null}
      <TrashPanel changed={refresh} />
      <If when={dialog()?.kind === "add"}>
        <AddLibrary roots={approved} close={closeDialog} added={begin} />
      </If>
      <If when={edited()}>
        {(library) => (
          <EditLibrary
            library={library}
            size={sizes().get(library().id)}
            roots={approved}
            refresh={refresh}
            removed={(message) => {
              closeDialog();
              say.say(message);
              refresh();
            }}
            close={closeDialog}
          />
        )}
      </If>
    </Panel>
  );
}
