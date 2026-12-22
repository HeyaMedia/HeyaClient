import { computed, Scroll, signal, Text, untracked, View } from "nsh";
import { ink, inset, mainWidth, radius, row, type } from "../../theme";
import { Button, Tap } from "../../components/Controls";
import { Page } from "../../components/Layout";
import { backToLibraries, current, type Entry, openAdminLibrary } from "../../store";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import type { AdminLibrary, LibraryPathInput } from "../../api/admin";
import { describe } from "../../api/client";
import { type Live, live } from "../../api/live";
import { type Kind, kinds } from "../../api/types";
import {
  Badge,
  Choices,
  confirmation,
  Field,
  Freshness,
  Meter,
  narrow,
  Notice,
  outcome,
  Panel,
  Part,
  Pending,
  Switch,
} from "./parts";
import { LibraryDetail } from "./LibraryDetail";
import { pathDraft, PathFields, pathLabel, pathProblem, readPath, storageLabel } from "./Smb";
import { AnalyzeMusic } from "./Sonic";
import {
  count,
  jobFinal,
  jobState,
  named,
  plural,
  problem,
  scanState,
  stage,
  type Tone,
  when,
} from "./format";

export function libraryState(library: AdminLibrary): [string, Tone] {
  const scan = library.last_scan;
  if (!scan) return ["Not scanned", "quiet"];
  if (scan.outcome === "failed" && scan.summary === "root_offline") {
    return ["Folder offline", "poor"];
  }
  return stage(scanState(scan));
}

export function ScanTracker(
  p: { library: () => AdminLibrary; job: number; changed: () => void; dismiss: () => void },
) {
  const confirm = confirmation();
  const status: Live<{ job: Awaited<ReturnType<typeof admin.job>> }> = live(
    async () => ({ job: await admin.job(p.job) }),
    () => {
      const current = untracked(status.data);
      return current && (!current.job || jobFinal(current.job.state)) ? 0 : 1000;
    },
  );
  let notified = false;
  const view = computed(() => {
    const current = status.data();
    if (!current) return undefined;
    const job = current.job;
    const done = !job || jobFinal(job.state);
    if (done && !notified) {
      notified = true;
      queueMicrotask(p.changed);
    }
    return { job, done, state: job ? jobState(job.state) : stage("expired") };
  });
  return (
    <View
      testID={"tracker-" + p.job}
      style={{ gap: 8, padding: 12, borderRadius: radius.button, backgroundColor: ink.raised }}
    >
      <Pending live={status} id={"tracker-" + p.job} what="the scan job" />
      <If when={view()}>
        {(current) => (
          <>
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Text style={type.mono}>{"SCAN JOB " + p.job}</Text>
              <Badge
                id={"tracker-stage-" + p.job}
                label={current().state[0]}
                tone={current().state[1]}
              />
            </View>
            {current().job?.state === "running"
              ? <Meter label={p.library().name + " scan in progress"} fraction={undefined} />
              : null}
            {current().job?.error_code
              ? <Notice tone="poor" text={problem(current().job!.error_code)} />
              : null}
            <View style={[row, { gap: 8 }]}>
              {current().done
                ? (
                  <Button
                    small
                    quiet
                    id={"dismiss-scan-" + p.job}
                    label="Dismiss"
                    press={p.dismiss}
                  />
                )
                : (
                  <Button
                    small
                    id={"cancel-scan-" + p.job}
                    label="Cancel scan"
                    press={() =>
                      confirm.ask({
                        title: "Cancel scan?",
                        text: "Stop the scan of " + p.library().name + "?",
                        action: "Cancel scan",
                        run: async () => {
                          await admin.jobAction(p.job, "cancel");
                          await status.refresh();
                        },
                      })}
                  />
                )}
            </View>
          </>
        )}
      </If>
      <Freshness live={status} id={"tracker-" + p.job} />
      {confirm.view()}
    </View>
  );
}

export function StartScan(p: { library: () => AdminLibrary; started: (job: number) => void }) {
  const reprobe = signal(false);
  const verify = signal(false);
  const busy = signal(false);
  const error = signal("");
  async function go() {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const { job_id } = await admin.startScan(untracked(p.library).id, {
        reprobe: untracked(reprobe),
        verify: untracked(verify),
      });
      p.started(job_id);
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Part id="library-scan-options" title="Scan options">
      <Text style={type.body}>
        The scan finds new, changed and missing files across this library's folders.
      </Text>
      <Switch
        id="scan-reprobe"
        name="Inspect every file again"
        description="Read the container, streams and chapters of unchanged files too."
        on={reprobe()}
        change={(v) => reprobe.set(v)}
      />
      <Switch
        id="scan-verify"
        name="Check that media decodes"
        description="Decode a short sample of each audio and video file to find damaged files."
        on={verify()}
        change={(v) => verify.set(v)}
      />
      {error() ? <Notice id="scan-error" tone="poor" text={error()} /> : null}
      <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
        <Button
          id="scan-start"
          primary
          icon="play"
          label={busy() ? "Starting…" : "Start scan"}
          disabled={busy()}
          press={() => void go()}
        />
      </View>
    </Part>
  );
}

function AddLibrary(p: { roots: () => string[]; close: () => void; added: () => void }) {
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
    if (!title) return error.set("Enter a name.");
    const paths: LibraryPathInput[] = [];
    for (const [index, { draft }] of untracked(drafts).entries()) {
      try {
        paths.push(readPath(draft));
      } catch (e) {
        return error.set(
          "Folder " + (index + 1) + ". " +
            (e instanceof Error ? e.message : "Check the folder settings."),
        );
      }
    }
    busy.set(true);
    error.set("");
    try {
      await admin.addLibrary({ name: title, kind: untracked(kind), paths });
      p.added();
      finish();
    } catch (e) {
      error.set(pathProblem(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      tall
      label="Add library"
      title="Add library"
      closeId="close-add-library"
      close={close}
      width={600}
    >
      <>
        <Scroll style={{ flex: 1 }} contentStyle={{ gap: 14, padding: 20 }}>
          <Field
            id="new-library-name"
            label="Name"
            value={name()}
            change={(v) => name.set(v)}
            placeholder="Films"
          />
          <Choices
            id="new-library-kind"
            label="Kind"
            items={kinds.map((id) => ({ id, label: named(id) }))}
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
                  borderRadius: radius.button,
                  backgroundColor: ink.raised,
                }}
              >
                <PathFields id={item().id} draft={item().draft} roots={p.roots()} />
                {drafts().length > 1
                  ? (
                    <Button
                      small
                      quiet
                      label="Remove folder"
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
            label="Add folder"
            disabled={busy()}
            press={() => drafts.update((all) => [...all, newPath()])}
          />
        </Scroll>
        <View style={{ padding: 16, gap: 10, borderTopWidth: 1, borderColor: ink.rule }}>
          {error() ? <Notice id="add-library-error" tone="poor" text={error()} /> : null}
          <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
            <Button quiet label="Cancel" disabled={busy()} press={close} />
            <Button
              id="add-library-save"
              primary
              icon="plus"
              label={busy() ? "Adding…" : "Add library"}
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
const gridCols = (n: number) => (narrow() ? 1 : n >= 3 && contentWidth() >= 1060 ? 3 : 2);
const cardWidth = (n: number) => {
  const cols = gridCols(n);
  return cols === 1 ? undefined : Math.floor((contentWidth() - (cols - 1) * 16) / cols);
};

function LibraryCard(
  p: {
    library: () => AdminLibrary;
    width?: number;
    openDetail: () => void;
    openScan: () => void;
    job?: number;
    dismiss: () => void;
    refresh: () => void;
  },
) {
  const l = p.library;
  const state = () => libraryState(l());
  return (
    <View
      testID={"library-" + l().id}
      style={{
        width: p.width ?? "100%",
        borderRadius: radius.card,
        backgroundColor: ink.surface,
        borderWidth: 1,
        borderColor: ink.rule,
        overflow: "hidden",
      }}
    >
      <Tap
        id={"open-library-" + l().id}
        label={"Open " + l().name + " details"}
        press={p.openDetail}
        hover={{ backgroundColor: ink.hover }}
        style={{ flex: 1, padding: 16, gap: 10 }}
      >
        <View style={[row, { gap: 10 }]}>
          <Text style={[type.section, { fontSize: 19, flex: 1, numberOfLines: 1 }]}>
            {l().name}
          </Text>
          <Icon name="right" size={15} color={ink.muted} />
        </View>
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Badge label={named(l().kind)} tone="accent" />
          <Badge id={"library-state-" + l().id} label={state()[0]} tone={state()[1]} />
          <Badge id={"library-storage-" + l().id} label={storageLabel(l())} tone="quiet" />
        </View>
        <Text style={[type.mono, { numberOfLines: 1 }]}>
          {l().paths.length === 1 ? pathLabel(l().paths[0]) : plural(l().paths.length, "folder")}
        </Text>
        <Text style={type.meta}>
          {l().scanned_at ? "Scanned " + when(l().scanned_at) : "Never completed a scan"}
        </Text>
      </Tap>
      <Each of={p.job === undefined ? [] : [p.job]} key={String}>
        {(job) => (
          <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
            <ScanTracker library={l} job={job()} changed={p.refresh} dismiss={p.dismiss} />
          </View>
        )}
      </Each>
      <View
        style={[row, {
          gap: 10,
          padding: 12,
          borderTopWidth: 1,
          borderColor: ink.rule,
          justifyContent: "space-between",
        }]}
      >
        <Button small primary id={"scan-" + l().id} icon="play" label="Scan" press={p.openScan} />
        <View style={[row, { gap: 8 }]}>
          {l().watch
            ? (
              <Badge
                id={"library-watch-" + l().id}
                label={l().watch_status.state === "watching" ? "Watching" : "Not watching"}
                tone={l().watch_status.state === "watching" ? "good" : "fair"}
              />
            )
            : null}
          <Text style={type.meta}>{l().scheduled ? "Scheduled scans" : "Manual scans"}</Text>
        </View>
      </View>
    </View>
  );
}

type Dialog = { kind: "add" } | { kind: "sonic"; library: AdminLibrary };
function libraryActions() {
  return { started: signal<Record<string, number | undefined>>({}), say: outcome() };
}
const actionsByGrid = new WeakMap<Entry, ReturnType<typeof libraryActions>>();

export function LibrariesPanel() {
  const page = untracked(current);
  const detail = page.adminLibrary;
  const grid = detail?.grid ?? page;
  const actions = actionsByGrid.get(grid) ?? libraryActions();
  actionsByGrid.set(grid, actions);
  const { started, say } = actions;
  const libraries = live(admin.libraries, () => 10000);
  const roots = live(admin.roots);
  const approved = () => roots.data() ?? [];
  const dialog = signal<Dialog | null>(null);
  const refresh = () => void libraries.refresh();
  const list = () => libraries.data() ?? [];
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
  const scanAll = () =>
    allScans(async () => {
      const { job_ids } = await admin.scanAll();
      return job_ids.length
        ? "Queued " + plural(job_ids.length, "library scan") + "."
        : "Every library is queued or being scanned already.";
    });
  const cancelScans = () =>
    allScans(async () => {
      const r = await admin.cancelScans();
      return r.stopping
        ? "Cancelled " + plural(r.cancelled, "waiting scan") + ". " +
          plural(r.stopping, "running scan") + " stop at the next file."
        : "Cancelled " + plural(r.cancelled, "scan") + ".";
    });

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
                  label="Back to libraries"
                  icon="left"
                  press={backToLibraries}
                />
                <Pending live={libraries} id="libraries" what="the library" />
                {libraries.data()
                  ? <Notice tone="quiet" text="This library is no longer available." />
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
        title="Libraries"
        note={libraries.data() ? count(list().length) : undefined}
        extra={
          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
            {active()
              ? (
                <Button
                  small
                  id="cancel-scans"
                  icon="close"
                  label="Stop scans"
                  disabled={scanning()}
                  press={() => void cancelScans()}
                />
              )
              : null}
            {list().length
              ? (
                <Button
                  small
                  id="scan-all"
                  icon="play"
                  label="Scan all"
                  disabled={scanning()}
                  press={() => void scanAll()}
                />
              )
              : null}
            <Button
              small
              primary
              id="add-library"
              icon="plus"
              label="Add library"
              press={() => dialog.set({ kind: "add" })}
            />
          </View>
        }
      >
        <Pending live={libraries} id="libraries" what="libraries" />
        <Freshness live={libraries} id="libraries" />
        {libraries.data() && !list().length
          ? (
            <Text style={type.body}>
              Add a library with a local folder or SMB share to start indexing media.
            </Text>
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
                job={started()[l().id]}
                dismiss={() => dismiss(l().id)}
                refresh={refresh}
                openDetail={() => openAdminLibrary(l().id)}
                openScan={() => openAdminLibrary(l().id, "settings")}
              />
            )}
          </Each>
        </View>
      </Part>
      {approved().length
        ? (
          <Part id="roots" title="Allowed local folders">
            <Each of={approved()} key={(root) => root}>
              {(root) => <Text style={type.mono}>{root()}</Text>}
            </Each>
          </Part>
        )
        : null}
      <If when={dialog()?.kind === "add"}>
        <AddLibrary roots={approved} close={closeDialog} added={refresh} />
      </If>
    </Panel>
  );
}
