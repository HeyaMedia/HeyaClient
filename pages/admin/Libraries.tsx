// Administration › Libraries: responsive grid of library cards, registration
// of approved folders, and a full-view detail sheet with Overview, Scan history,
// Settings and Issues tabs.
import { Text, View, computed, signal, untracked } from "nsh";
import { ink, inset, mainWidth, radius, row, type } from "../../theme";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Ledger } from "../../components/Details";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import { progress } from "../../api/libraryReview";
import { describe, failure } from "../../api/client";
import { live, type Live } from "../../api/live";
import { kinds, type AdminLibrary, type Attempt, type Job, type Kind } from "../../api/types";
import {
  Badge,
  Choices,
  Field,
  Freshness,
  Meter,
  Notice,
  Panel,
  Part,
  Pending,
  Switch,
  confirmation,
  narrow,
  outcome,
} from "./parts";
import { LibraryDetail } from "./LibraryDetail";
import { AnalyzeMusic } from "./Sonic";
import { bytes, count, finished, jobFinal, jobState, named, plural, problem, scanProgress, stage, when, type Tone } from "./format";

/** Scans started from this panel, newest first, so their progress shows on the card and detail view. */
export const started = signal<{ library: string; job: number }[]>([]);
/** Finished job IDs we already notified the parent about, so refreshes never loop. */
const notifiedJobs = new Set<number>();

export function offlineText(l: AdminLibrary) {
  return progress(l).remote
    ? "The SMB root is unreachable. Confirm the same share and folder before resuming. The last inventory stays available."
    : "The library folder is offline. Restore the folder before scanning again. The last inventory stays available.";
}

export function libraryState(l: AdminLibrary): [string, Tone] {
  if (l.last_error_code === "root_offline") return ["Offline", "poor"];
  const s = l.last_stage;
  if (!s) return ["Not scanned", "quiet"];
  if (l.last_error_code) return [problem(l.last_error_code), stage(s)[1]];
  if (s === "completed") {
    const work = progress(l);
    if (work.pending) return ["Processing · " + count(work.pending) + " left", "accent"];
    if (work.publishing) return ["Publication pending", "accent"];
    if (work.failed) return [plural(work.failed, "processing error"), "fair"];
  }
  if (finished(s)) return [stage(s)[0], stage(s)[1]];
  return ["Scanning · " + stage(s)[0].toLowerCase(), stage(s)[1]];
}

export function ScanTracker(p: { library: () => AdminLibrary; job: number; changed: () => void }) {
  const confirm = confirmation();
  const status: Live<{ attempt: Attempt | undefined; job: Job | undefined }> = live(
    async () => {
      const [attempts, job] = await Promise.all([admin.scans({ job_id: p.job, limit: 5 }), admin.job(p.job)]);
      return { attempt: attempts[0] as Attempt | undefined, job };
    },
    () => {
      const current = untracked(status.data);
      return current && (!current.job || jobFinal(current.job.state)) ? 0 : 1000;
    },
  );
  const view = computed(() => {
    const s = status.data();
    if (!s) return undefined;
    const a = s.attempt;
    const jobDone = !s.job || jobFinal(s.job.state);
    const name = a ? a.stage : !s.job ? "expired" : s.job.state === "cancelled" ? "cancelled" : s.job?.state === "discarded" ? "failed" : "queued";
    if (jobDone && !notifiedJobs.has(p.job)) {
      notifiedJobs.add(p.job);
      queueMicrotask(p.changed);
    }
    return { attempt: a, job: s.job, stage: name, done: jobDone };
  });
  return (
    <View testID={"tracker-" + p.job} style={{ gap: 8, padding: 12, borderRadius: radius.button, backgroundColor: ink.raised }}>
      {view() ? (
        <>
          <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
            <Text style={[type.mono, { fontSize: 10.5 }]}>{"SCAN · JOB " + p.job}</Text>
            <Badge id={"tracker-stage-" + p.job} label={stage(view()!.stage)[0]} tone={stage(view()!.stage)[1]} />
            {view()!.job && !jobFinal(view()!.job!.state) && view()!.job!.state !== "running" ? (
              <Text style={type.meta}>{"Job " + jobState(view()!.job!.state)[0].toLowerCase()}</Text>
            ) : null}
            <View style={{ flex: 1 }} />
            {view()!.attempt && !view()!.done ? (
              <Text style={[type.time, { color: ink.secondary }]}>
                {scanProgress(view()!.attempt!)}
              </Text>
            ) : null}
          </View>
          {view()!.done ? null : (
            <Meter
              label={p.library().name + " scan progress"}
              fraction={
                view()!.stage === "publishing"
                  ? 1
                  : view()!.attempt?.total
                    ? view()!.attempt!.processed / view()!.attempt!.total!
                    : undefined
              }
            />
          )}
          {view()!.stage === "queued" ? (
            <Text style={type.meta}>The scan starts when a worker takes the job. The library queue runs one scan at a time.</Text>
          ) : null}
          {view()!.attempt?.error_code === "root_offline" ? (
            <Notice id={"tracker-offline-" + p.job} tone="poor" text={offlineText(p.library())} />
          ) : view()!.attempt?.error_code ? (
            <Notice tone="poor" text={"The scan failed: " + problem(view()!.attempt!.error_code) + ". The last good inventory stays in place."} />
          ) : null}
          {view()!.stage === "completed" && view()!.attempt?.report ? (
            <Text style={type.meta}>
              {[
                plural(view()!.attempt!.report!.files ?? 0, "file"),
                count(view()!.attempt!.report!.added ?? 0) + " added",
                count(view()!.attempt!.report!.updated ?? 0) + " updated",
                count(view()!.attempt!.report!.missing ?? 0) + " missing",
              ].join(" · ")}
            </Text>
          ) : null}
          <View style={[row, { gap: 8 }]}>
            {view()!.job && !jobFinal(view()!.job!.state) ? (
              <Button
                small
                id={"cancel-scan-" + p.job}
                icon="close"
                label="Cancel scan"
                press={() =>
                  confirm.ask({
                    title: "Cancel scan",
                    text:
                      "Stop the scan of " + p.library().name + " (job " + p.job + ")? Files already inspected are not published, and the last good inventory stays in place.",
                    action: "Cancel scan",
                    run: async () => {
                      await admin.jobAction(p.job, "cancel");
                      await status.refresh();
                    },
                  })
                }
              />
            ) : (
              <Button
                small
                quiet
                id={"dismiss-scan-" + p.job}
                label="Dismiss"
                press={() => {
                  notifiedJobs.delete(p.job);
                  started.update((all) => all.filter((s) => s.job !== p.job));
                }}
              />
            )}
          </View>
        </>
      ) : (
        <Pending live={status} id={"tracker-" + p.job} what="the scan" />
      )}
      <Freshness live={status} id={"tracker-" + p.job} />
      {confirm.view()}
    </View>
  );
}

export function StartScan(p: { library: AdminLibrary; close: () => void; started: (job: number) => void }) {
  const reprobe = signal(false);
  const verify = signal(false);
  const busy = signal(false);
  const error = signal("");
  async function go() {
    busy.set(true);
    error.set("");
    try {
      const { job_id } = await admin.startScan(p.library.id, { reprobe: untracked(reprobe), verify: untracked(verify) });
      p.started(job_id);
      p.close();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal label={"Scan " + p.library.name} title={"Scan " + p.library.name} eyebrow="Library scan" closeId="close-scan" close={p.close}>
      <View style={{ gap: 12 }}>
        <Text style={type.body}>
          The scan finds new, changed, moved and missing files. Unchanged files keep their earlier inspection.
        </Text>
        <Switch
          id="scan-reprobe"
          name="Inspect every file again"
          description="Read the container, streams and chapters of unchanged files too. Slower on large libraries."
          on={reprobe()}
          change={(v) => reprobe.set(v)}
        />
        <Switch
          id="scan-verify"
          name="Check that media decodes"
          description="Decode a short sample of each audio and video file with FFmpeg to find damaged files."
          on={verify()}
          change={(v) => verify.set(v)}
        />
        {error() ? <Notice id="scan-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Close" press={p.close} />
          <Button id="scan-start" primary icon="play" label={busy() ? "Starting…" : "Start scan"} disabled={busy()} press={() => void go()} />
        </View>
      </View>
    </Modal>
  );
}

function AddLibrary(p: { roots: string[]; close: () => void; added: () => void }) {
  const name = signal("");
  const kind = signal<Kind>("movies");
  const root = signal(p.roots[0] ?? "");
  const folder = signal(p.roots[0] ?? "");
  const busy = signal(false);
  const error = signal("");
  async function add() {
    const path = untracked(folder).trim();
    if (!untracked(name).trim()) return error.set("Enter a name.");
    if (!path.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(path)) return error.set("Enter an absolute folder path.");
    if (!p.roots.some((r) => path === r || path.startsWith(r.replace(/[\\/]+$/, "") + "/") || path.startsWith(r.replace(/[\\/]+$/, "") + "\\")))
      return error.set("Choose a folder inside one of the approved folders.");
    busy.set(true);
    error.set("");
    try {
      await admin.addLibrary({ name: untracked(name).trim(), kind: untracked(kind), root_path: path });
      p.added();
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(
        f.kind === "forbidden"
          ? "The server does not allow this folder (HTTP 403). It must exist and be inside an approved folder."
          : f.kind === "conflict"
            ? "A library with this name or folder already exists (HTTP 409)."
            : f.message,
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal form label="Add library" title="Add library" eyebrow="Register a folder" closeId="close-add-library" close={p.close} width={600}>
      <View style={{ gap: 14 }}>
        <Field id="new-library-name" label="Name" value={name()} change={(v) => name.set(v)} placeholder="Films" />
        <Choices id="new-library-kind" label="Kind" items={kinds.map((k) => ({ id: k, label: named(k) }))} value={kind()} choose={(k) => kind.set(k as Kind)} />
        <Choices
          id="new-library-root"
          label="Approved folder"
          items={p.roots.map((r) => ({ id: r, label: r }))}
          value={root()}
          choose={(r) => {
            root.set(r);
            folder.set(r);
          }}
        />
        <Field
          id="new-library-folder"
          label="Folder"
          value={folder()}
          change={(v) => folder.set(v)}
          hint="The approved folder itself, or a folder inside it. The server checks that it exists."
        />
        {error() ? <Notice id="add-library-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button id="add-library-save" primary icon="plus" label={busy() ? "Adding…" : "Add library"} disabled={busy()} press={() => void add()} />
        </View>
      </View>
    </Modal>
  );
}

const contentWidth = () => Math.min(1280, mainWidth() - inset() * 2);
const gridCols = (n: number) => (narrow() ? 1 : n >= 3 && contentWidth() >= 1060 ? 3 : 2);
const cardWidth = (n: number) => {
  const cols = gridCols(n);
  return cols === 1 ? undefined : Math.floor((contentWidth() - (cols - 1) * 16) / cols);
};

function LibraryCard(p: {
  library: () => AdminLibrary;
  width?: number;
  refresh: () => void;
  openDetail: (id: string) => void;
  openScan: (l: AdminLibrary) => void;
}) {
  const l = p.library;
  const state = () => libraryState(l());
  const offline = () => l().last_error_code === "root_offline";
  const activeScans = () => started().filter((s) => s.library === l().id);
  const footerNote = () => {
    const work = progress(l());
    if (work.processed != null && l().last_stage && !finished(l().last_stage!)) {
      return count(work.processed) + (work.total == null ? "" : " of " + count(work.total)) +
        (l().last_stage === "walking" ? " entries" : " files");
    }
    if (work.failed || work.retrying) return count(work.retrying) + " retrying · " + count(work.failed) + " failed";
    if (l().missing > 0) return plural(l().missing, "missing file");
    const flags = [l().watch && "Watching", l().scheduled && "Scheduled"].filter(Boolean) as string[];
    return flags.length ? flags.join(" · ") : "Manual scans";
  };
  const metricRows = (): [[string, string, boolean], [string, string, boolean]][] => [
    [
      ["Items", count(l().items), false],
      ["Files", count(l().last_report?.files), false],
    ],
    [
      ["Missing", count(l().missing), l().missing > 0],
      ["Indexed", bytes(l().indexed_bytes), false],
    ],
  ];

  return (
    <View
      testID={"library-" + l().id}
      style={{
        width: p.width ?? "100%",
        borderRadius: radius.card,
        backgroundColor: ink.surface,
        borderWidth: 1,
        borderColor: offline() ? ink.poorWash : ink.rule,
        overflow: "hidden",
        justifyContent: "space-between",
      }}
    >
      <Tap
        id={"open-library-" + l().id}
        label={"Open " + l().name + " details"}
        press={() => p.openDetail(l().id)}
        hover={{ backgroundColor: ink.hover }}
        style={{ flex: 1, padding: 16, gap: 14 }}
      >
        <View style={[row, { gap: 10, alignItems: "flex-start" }]}>
          <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              <Text style={[type.section, { fontSize: 19, flexShrink: 1, numberOfLines: 1 }]}>{l().name}</Text>
              <Badge label={named(l().kind)} tone="accent" />
              <Badge id={"library-state-" + l().id} label={state()[0]} tone={state()[1]} />
            </View>
            <Text style={[type.mono, { fontSize: 10.5, letterSpacing: 0.5, numberOfLines: 1 }]}>{l().root_path}</Text>
          </View>
          <View style={{ paddingTop: 4, flexShrink: 0 }}>
            <Icon name="right" size={15} color={ink.muted} />
          </View>
        </View>

        <View style={{ gap: 12 }}>
          <Each of={metricRows()} key={(pair) => pair[0][0]}>
            {(pair) => (
              <View style={[row, { gap: 16, alignItems: "flex-start" }]}>
                <Each of={pair()} key={(m) => m[0]}>
                  {(m) => (
                    <View
                      style={{ flex: 1, minWidth: 0, gap: 3 }}
                      accessible
                      accessibilityLabel={m()[0] + ": " + m()[1]}
                    >
                      <Text style={[type.mono, { fontSize: 9.5 }]}>{m()[0].toUpperCase()}</Text>
                      <Text style={[type.figure, { fontSize: 17, color: m()[2] ? ink.poor : ink.text }]}>{m()[1]}</Text>
                    </View>
                  )}
                </Each>
              </View>
            )}
          </Each>
        </View>

        <Text style={[type.meta, { fontSize: 12.5 }]}>
          {l().scanned_at ? "Scanned " + when(l().scanned_at) : "Never scanned"}
        </Text>

        {offline() ? <Notice id={"library-offline-" + l().id} tone="poor" text={offlineText(l())} /> : null}
      </Tap>

      {activeScans().length ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 12, gap: 8 }}>
          <Each of={activeScans()} key={(s) => String(s.job)}>
            {(s) => <ScanTracker library={l} job={s().job} changed={p.refresh} />}
          </Each>
        </View>
      ) : null}

      <View
        style={[
          row,
          {
            gap: 10,
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderTopWidth: 1,
            borderColor: ink.rule,
            justifyContent: "space-between",
          },
        ]}
      >
        <Button small primary id={"scan-" + l().id} icon="play" label="Scan" press={() => p.openScan(l())} />
        <Text style={[type.meta, { fontSize: 12, color: l().missing > 0 ? ink.poor : ink.muted, numberOfLines: 1, flexShrink: 1 }]}>
          {footerNote()}
        </Text>
      </View>
    </View>
  );
}

export function LibrariesPanel() {
  const libraries = live(admin.libraries, () => 10000);
  const roots = live(admin.roots);
  const selectedId = signal<string | null>(null);
  const dialog = signal<{ kind: "scan" | "sonic" | "add"; library?: AdminLibrary } | null>(null);
  const say = outcome();
  const refresh = () => {
    void libraries.refresh();
  };
  const selectedLib = computed(() => {
    const id = selectedId();
    if (!id) return undefined;
    return libraries.data()?.find((l) => l.id === id);
  });
  // Track boolean presence so refreshing libraries.data() updates props in place
  // without remounting LibraryDetail (which would reset the active tab and message).
  const detailOpen = computed(() => !!selectedLib());
  let lastLib: AdminLibrary | undefined;
  const activeLib = () => {
    const cur = selectedLib();
    if (cur) lastLib = cur;
    return cur ?? lastLib!;
  };
  const totals = () => {
    const all = libraries.data() ?? [];
    return [
      { label: "Libraries", value: count(all.length) },
      { label: "Items", value: count(all.reduce((n, l) => n + l.items, 0)) },
      { label: "Missing files", value: count(all.reduce((n, l) => n + l.missing, 0)), color: all.some((l) => l.missing) ? ink.poor : undefined },
      { label: "Indexed", value: bytes(all.reduce((n, l) => n + l.indexed_bytes, 0)) },
    ];
  };
  const list = () => libraries.data() ?? [];

  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger cells={totals()} />
      </View>
      <Panel wide>
        {say.view("libraries-outcome")}
        <Part
          id="libraries"
          title="Libraries"
          note={libraries.data() ? count(libraries.data()!.length) : undefined}
          extra={
            <Button
              small
              primary
              id="add-library"
              icon="plus"
              label="Add library"
              disabled={!roots.data()?.length}
              press={() => dialog.set({ kind: "add" })}
            />
          }
        >
          <Pending live={libraries} id="libraries" what="libraries" />
          <Freshness live={libraries} id="libraries" />
          {libraries.data() && !list().length ? (
            <View style={{ gap: 12, alignItems: "flex-start", paddingVertical: 8 }}>
              <Text style={type.body}>
                {roots.data()?.length
                  ? "No library is registered yet. Add an approved folder to start indexing media."
                  : "No library is registered yet. Approve folders with HEYA_LIBRARY_ROOTS on the server before adding one."}
              </Text>
              {roots.data()?.length ? (
                <Button small primary icon="plus" label="Add library" press={() => dialog.set({ kind: "add" })} />
              ) : null}
            </View>
          ) : null}
          {list().length ? (
            <View
              testID="library-grid"
              style={narrow() ? { gap: 14 } : [row, { flexWrap: "wrap", gap: 16, alignItems: "stretch" }]}
            >
              <Each of={list()} key={(l) => l.id}>
                {(l) => (
                  <LibraryCard
                    library={l}
                    width={cardWidth(list().length)}
                    refresh={refresh}
                    openDetail={(id) => selectedId.set(id)}
                    openScan={(library) => dialog.set({ kind: "scan", library })}
                  />
                )}
              </Each>
            </View>
          ) : null}
        </Part>
        <Part id="roots" title="Approved folders" note={roots.data() ? count(roots.data()!.length) : undefined}>
          <Pending live={roots} id="roots" what="approved folders" />
          {roots.data() ? (
            roots.data()!.length ? (
              <View style={{ gap: 6 }}>
                <Text style={type.meta}>New libraries must be inside one of these folders. The server's HEYA_LIBRARY_ROOTS setting lists them.</Text>
                <Each of={roots.data()!}>
                  {(r) => <Text style={[type.mono, { color: ink.text, letterSpacing: 0.6 }]}>{r()}</Text>}
                </Each>
              </View>
            ) : (
              <Notice
                id="registration-disabled"
                tone="quiet"
                text="Registration is disabled on this server: it approves no folders. Set HEYA_LIBRARY_ROOTS on the server to allow it. Existing libraries stay manageable."
              />
            )
          ) : null}
        </Part>
      </Panel>

      {detailOpen() ? (
        <LibraryDetail
          library={activeLib}
          roots={() => roots.data() ?? []}
          close={() => selectedId.set(null)}
          refresh={refresh}
          removed={(message) => {
            const id = untracked(selectedId);
            if (id) started.update((all) => all.filter((s) => s.library !== id));
            selectedId.set(null);
            say.say(message);
            refresh();
          }}
          openScanOptions={(library) => dialog.set({ kind: "scan", library })}
          openSonic={(library) => dialog.set({ kind: "sonic", library })}
          started={started}
          onStarted={(libraryId, job) =>
            started.update((all) => [{ library: libraryId, job }, ...all.filter((s) => s.library !== libraryId)])
          }
        />
      ) : null}

      {dialog()?.kind === "add" ? (
        <AddLibrary roots={roots.data() ?? []} close={() => dialog.set(null)} added={refresh} />
      ) : dialog()?.kind === "scan" ? (
        <StartScan
          library={dialog()!.library!}
          close={() => dialog.set(null)}
          started={(job) => {
            const id = untracked(dialog)!.library!.id;
            started.update((all) => [{ library: id, job }, ...all.filter((s) => s.library !== id)]);
          }}
        />
      ) : dialog()?.kind === "sonic" ? (
        <AnalyzeMusic library={dialog()!.library!} close={() => dialog.set(null)} done={(text) => say.say(text)} />
      ) : null}
    </View>
  );
}
