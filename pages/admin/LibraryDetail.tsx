// Administration › Libraries › Library detail: full-view sheet over the
// Libraries grid with Overview, Scan history, Settings and Issues tabs.
// Keeping the grid mounted underneath preserves its scroll position on Back.
import { Overlay, Scroll, Text, View, computed, signal, untracked } from "nsh";
import { barHeight, ink, radius, ring, row, sideWidth, splitBar, type } from "../../theme";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import * as review from "../../api/libraryReview";
import { LibraryReview } from "./Metadata";
import { describe, failure } from "../../api/client";
import { live, type Live } from "../../api/live";
import type { AdminLibrary, Attempt, Issue, LibrarySettings } from "../../api/types";
import { Group, Knob, Row, Value } from "../settings/controls";
import {
  Badge,
  Card,
  Choices,
  Field,
  Freshness,
  Meter,
  More,
  Notice,
  Pairs,
  Panel,
  Part,
  Pending,
  Table,
  narrow,
  outcome,
} from "./parts";
import { ScanTracker, libraryState, offlineText } from "./Libraries";
import { bytes, count, duration, finished, named, plural, problem, scanProgress, stage, when } from "./format";

type TabId = "overview" | "history" | "settings" | "issues";
const tabs: { id: TabId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "history", label: "Scan history" },
  { id: "settings", label: "Settings" },
  { id: "issues", label: "Issues" },
];

const divided = {
  borderTopWidth: 1,
  get borderColor() {
    return ink.rule;
  },
};

/** An on/off switch row matching settings/controls.tsx, with disabled support. */
function ToggleRow(p: {
  id: string;
  name: string;
  description: string;
  on: boolean;
  change: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View
      role="switch"
      testID={p.id}
      focusable={!p.disabled}
      disabled={p.disabled}
      accessibilityLabel={p.name}
      accessibilityState={{ checked: p.on, disabled: p.disabled }}
      onPress={() => {
        if (!p.disabled) p.change(!p.on);
      }}
      hoverStyle={p.disabled ? undefined : { backgroundColor: ink.hover }}
      focusVisibleStyle={ring()}
      style={[
        row,
        divided,
        {
          gap: 16,
          paddingHorizontal: 18,
          paddingVertical: 14,
          minHeight: 64,
          cursor: p.disabled ? "default" : "pointer",
          opacity: p.disabled ? 0.45 : 1,
        },
      ]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={[type.title, { fontSize: 15 }]}>{p.name}</Text>
        <Text style={[type.meta, { fontSize: 13, lineHeight: 19 }]}>{p.description}</Text>
      </View>
      <Knob on={p.on} />
    </View>
  );
}

function OverviewTab(p: {
  library: () => AdminLibrary;
  say: ReturnType<typeof outcome>;
  refresh: () => void;
  openScanOptions: (l: AdminLibrary) => void;
  openSonic: (l: AdminLibrary) => void;
  openSettings: () => void;
  started: () => { library: string; job: number }[];
  onStarted: (libraryId: string, job: number) => void;
}) {
  const l = p.library;
  const scanBusy = signal(false);
  const markerBusy = signal(false);
  const recheckBusy = signal(false);
  const markerResult = outcome();

  async function quickScan() {
    if (untracked(scanBusy)) return;
    scanBusy.set(true);
    try {
      const lib = untracked(l);
      const { job_id } = await admin.startScan(lib.id, {});
      p.onStarted(lib.id, job_id);
      p.say.say("Scan queued as job " + job_id + ".");
    } catch (e) {
      p.say.say(describe(e), "poor");
    } finally {
      scanBusy.set(false);
    }
  }

  async function detectMarkers() {
    if (untracked(markerBusy)) return;
    markerBusy.set(true);
    try {
      const job = await admin.detectMarkers(untracked(l).id);
      markerResult.say("Job " + job.job_id + " compares episodes for shared introductions and credits. Follow its progress in Jobs.");
    } catch (e) {
      markerResult.say(describe(e), "poor");
    } finally {
      markerBusy.set(false);
    }
  }

  async function recheckMetadata() {
    if (untracked(recheckBusy)) return;
    recheckBusy.set(true);
    try {
      const { queued } = await admin.refreshLibrary(untracked(l).id);
      p.say.say(
        queued
          ? "Queued " + plural(queued, "metadata check") + "."
          : "No new checks needed. The worker keeps any pending requests.",
      );
    } catch (e) {
      p.say.say(describe(e), "poor");
    } finally {
      recheckBusy.set(false);
    }
  }

  const report = () => l().last_report;
  const missingCount = () => l().missing;
  const work = () => review.progress(l());

  return (
    <View style={{ gap: 26 }}>
      {l().last_error_code === "root_offline" ? (
        <Notice id={"detail-offline-" + l().id} tone="poor" text={offlineText(l())} />
      ) : null}

      {l().last_error_code === "changed_during_scan" || l().last_stage === "interrupted" ? (
        <Notice tone="fair" text={work().remote
          ? "Check the share and wait for transfers to finish. Scan again to revalidate saved branches. The last successful inventory stays available."
          : "Wait for transfers to finish, then scan again. The last successful inventory stays available."} />
      ) : null}
      {work().processed != null && l().last_stage && !finished(l().last_stage!) ? (
        <View style={{ gap: 8 }}>
          <Text style={type.meta}>{stage(l().last_stage!)[0] + " · " + count(work().processed ?? 0) +
            (work().total != null ? " of " + count(work().total ?? 0) : "") +
            (l().last_stage === "walking" ? " entries" : " files")}</Text>
          <Meter label="Inventory progress" fraction={work().total ? (work().processed ?? 0) / work().total! : undefined} />
        </View>
      ) : null}
      <Each of={p.started().filter((s) => s.library === l().id)} key={(s) => String(s.job)}>
        {(s) => <ScanTracker library={l} job={s().job} changed={p.refresh} />}
      </Each>

      <Part id="detail-actions" title="Actions">
        <View style={{ gap: 12 }}>
          <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
            <Button
              primary
              id="detail-scan"
              icon="play"
              label={scanBusy() ? "Starting…" : "Scan"}
              disabled={scanBusy()}
              press={() => void quickScan()}
            />
            <Button
              id="detail-rescan"
              icon="restart"
              label="Rescan options…"
              press={() => p.openScanOptions(l())}
            />
            {l().kind === "tv" || l().kind === "anime" ? (
              <Button
                id={"markers-" + l().id}
                label={markerBusy() ? "Starting…" : "Find intros and credits"}
                disabled={markerBusy()}
                press={() => void detectMarkers()}
              />
            ) : null}
            {l().kind === "music" ? (
              <Button
                id={"sonic-" + l().id}
                icon="equalizer"
                label="Analyze music"
                press={() => p.openSonic(l())}
              />
            ) : null}
            <Button
              id="detail-recheck-metadata"
              icon="globe"
              label={recheckBusy() ? "Checking…" : "Recheck metadata"}
              disabled={!l().enrich || recheckBusy()}
              press={() => void recheckMetadata()}
            />
          </View>
          {!l().enrich ? (
            <Text style={[type.meta, { fontSize: 12.5 }]}>
              Turn on Metadata lookups in Settings to recheck matched metadata.
            </Text>
          ) : null}
          {markerResult.view("markers-outcome-" + l().id)}
        </View>
      </Part>

      <Part
        id="detail-report"
        title="Last successful scan"
        note={l().scanned_at ? when(l().scanned_at) : "NEVER SCANNED"}
      >
        {report() ? (
          <View style={[row, { flexWrap: "wrap", gap: narrow() ? 12 : 16, alignItems: "stretch" }]}>
            <Card id="detail-card-inventory" title="Inventory" icon="folder">
              <Pairs
                rows={[
                  ["Files", count(report()!.files)],
                  ["Identified", count(report()!.identified)],
                  ["Items", count(l().items)],
                  ["Indexed size", bytes(l().indexed_bytes)],
                ]}
              />
            </Card>
            <Card
              id="detail-card-review"
              title="Review and errors"
              icon="info"
              tone={report()!.invalid_media || missingCount() ? "poor" : report()!.needs_review || report()!.invalid_sidecars ? "fair" : undefined}
            >
              <Pairs
                rows={[
                  ["Needs review", count(report()!.needs_review), report()!.needs_review ? "fair" : undefined],
                  ["Invalid media", count(report()!.invalid_media), report()!.invalid_media ? "poor" : undefined],
                  ["Invalid sidecars", count(report()!.invalid_sidecars), report()!.invalid_sidecars ? "fair" : undefined],
                  ["Missing", count(missingCount()), missingCount() ? "poor" : undefined],
                ]}
              />
            </Card>
            <Card id="detail-processing" title={work().publishing ? "Publication pending" : "Processing"} icon="activity">
              <Pairs rows={[
                ["Pending", count(work().pending)],
                ["Retrying", count(work().retrying)],
                ["Failed", count(work().failed), work().failed ? "poor" : undefined],
                ["Pending probes", count(work().probes)],
              ]} />
            </Card>
            <Card id="detail-card-changes" title="Last scan changes" icon="activity">
              <Pairs
                rows={[
                  ["Added", count(report()!.added)],
                  ["Updated", count(report()!.updated)],
                  ["Unchanged", count(report()!.unchanged)],
                  ["Moved", count(work().moved)],
                  ["Restored", count(work().restored)],
                  ["Skipped names", count(work().skipped)],
                ]}
              />
            </Card>
          </View>
        ) : (
          <View style={{ gap: 12, alignItems: "flex-start" }}>
            <Text style={type.body}>No completed scan yet. Start a scan to index this folder.</Text>
            <Button
              small
              primary
              id="detail-empty-scan"
              icon="play"
              label={scanBusy() ? "Starting…" : "Scan now"}
              disabled={scanBusy()}
              press={() => void quickScan()}
            />
          </View>
        )}
      </Part>

      <Part
        id="detail-configuration"
        title="Configuration"
        extra={
          <Button
            small
            quiet
            id="detail-open-settings"
            icon="settings"
            label="Edit in Settings"
            press={p.openSettings}
          />
        }
      >
        <Group>
          <Row name="Folder">
            <Value text={l().root_path} />
          </Row>
          <Row name="Watch for changes">
            <Value text={l().watch ? "On" : "Off"} tone={l().watch ? "good" : "quiet"} />
          </Row>
          <Row name="Scheduled scans">
            <Value text={l().scheduled ? "Included" : "Manual only"} tone={l().scheduled ? "good" : "quiet"} />
          </Row>
          <Row name="Metadata lookups">
            <Value text={l().enrich ? "On" : "Off"} tone={l().enrich ? "good" : "quiet"} />
          </Row>
          <Row name="Recheck matched metadata">
            <Value
              text={l().enrich ? (l().refresh_metadata ? "On" : "Off") : "Off (lookups off)"}
              tone={l().enrich && l().refresh_metadata ? "good" : "quiet"}
            />
          </Row>
          <Row name="Search providers by title">
            <Value
              text={l().enrich ? (l().upstream ? "On" : "Off") : "Off (lookups off)"}
              tone={l().enrich && l().upstream ? "good" : "quiet"}
            />
          </Row>
        </Group>
      </Part>
    </View>
  );
}

function HistoryTab(p: { library: () => AdminLibrary }) {
  const libraryId = untracked(p.library).id;
  const older = signal<Attempt[]>([]);
  const paging = signal(false);
  const pageError = signal("");
  const moreOverride = signal<boolean | null>(null);

  const first: Live<Attempt[]> = live(
    () => admin.scans({ library_id: libraryId, limit: 50 }),
    () => (untracked(first.data)?.some((a) => !finished(a.stage)) ? 1000 : 10000),
  );

  const rows = computed(() => {
    const all = new Map<number, Attempt>();
    for (const a of older()) all.set(a.id, a);
    for (const a of first.data() ?? []) all.set(a.id, a);
    return [...all.values()].sort((a, b) => b.id - a.id);
  });

  const hasMore = () => moreOverride() ?? ((first.data()?.length ?? 0) >= 50);

  async function loadOlder() {
    const list = untracked(rows);
    if (!list.length || untracked(paging)) return;
    paging.set(true);
    pageError.set("");
    try {
      const oldest = list[list.length - 1];
      const page = await admin.scans({ library_id: libraryId, before: oldest.id, limit: 50 });
      older.update((all) => [...all, ...page]);
      moreOverride.set(page.length === 50);
    } catch (e) {
      pageError.set(describe(e));
    } finally {
      paging.set(false);
    }
  }

  return (
    <Part
      id="scan-history-part"
      title="Scan history"
      note="LAST 30 DAYS"
      extra={
        <Button
          small
          id="history-refresh"
          icon="restart"
          label="Refresh"
          press={() => void first.refresh()}
        />
      }
    >
      <Pending live={first} id="history" what="scan history" />
      <Freshness live={first} id="history" />
      {pageError() ? (
        <Notice
          id="history-error"
          tone="poor"
          text={"Could not load older scans. " + pageError()}
          action={<Button small icon="restart" label="Retry" press={() => void loadOlder()} />}
        />
      ) : null}
      <View testID="scan-history" style={{ gap: 10 }}>
        {first.data() && !rows().length ? (
          <Text style={[type.meta, { paddingVertical: 14 }]}>
            No scans in the last 30 days. Start a scan from Overview to index this folder.
          </Text>
        ) : (
          <Each of={rows()} key={(a) => String(a.id)}>
            {(a) => {
              const running = () => !finished(a().stage);
              const reportSummary = () => {
                const r = a().report;
                if (!r) return "";
                return [
                  plural(r.files ?? 0, "file"),
                  count(r.added ?? 0) + " added",
                  count(r.updated ?? 0) + " updated",
                  count(r.missing ?? 0) + " missing",
                ].join(" · ");
              };
              return (
                <View
                  testID={"scan-attempt-" + a().id}
                  style={{
                    gap: 10,
                    padding: 16,
                    borderRadius: radius.card,
                    backgroundColor: ink.surface,
                    borderWidth: 1,
                    borderColor: running() ? ink.selected : a().error_code ? ink.poorWash : ink.rule,
                  }}
                >
                  <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                    <Badge
                      id={"attempt-stage-" + a().id}
                      label={stage(a().stage)[0]}
                      tone={stage(a().stage)[1]}
                    />
                    <Text style={[type.label, { fontSize: 13.5, color: ink.text }]}>
                      {when(a().started_at)}
                    </Text>
                    <Text style={[type.meta, { fontSize: 12.5 }]}>
                      {duration(a().started_at, a().finished_at)}
                    </Text>
                    <View style={{ flex: 1 }} />
                    {a().job_id != null ? (
                      <Text style={[type.mono, { fontSize: 11, color: ink.secondary }]}>
                        {"JOB #" + count(a().job_id)}
                      </Text>
                    ) : null}
                  </View>

                  {a().total != null ? (
                    <View style={{ gap: 6 }}>
                      <View style={[row, { gap: 8, justifyContent: "space-between", flexWrap: "wrap" }]}>
                        <Text style={[type.time, { fontSize: 12.5, color: ink.secondary }]}>
                          {scanProgress(a())}
                        </Text>
                        <Text style={[type.mono, { fontSize: 10 }]}>
                          {a().total! > 0 ? Math.min(100, Math.round((a().processed / a().total!) * 100)) + "%" : "100%"}
                        </Text>
                      </View>
                      <Meter
                        label={"Scan #" + a().id + " progress"}
                        fraction={a().total! > 0 ? a().processed / a().total! : 1}
                      />
                    </View>
                  ) : running() ? (
                    <View style={{ gap: 6 }}>
                      <Text style={[type.meta, { fontSize: 12.5 }]}>{scanProgress(a())}</Text>
                      <Meter label={"Scan #" + a().id + " progress"} fraction={undefined} />
                    </View>
                  ) : null}

                  {a().error_code ? (
                    <Notice tone="poor" text={problem(a().error_code)} />
                  ) : null}

                  {a().stage === "completed" && a().report ? (
                    <Text style={[type.meta, { fontSize: 12.5 }]}>{reportSummary()}</Text>
                  ) : null}
                </View>
              );
            }}
          </Each>
        )}
      </View>
      {rows().length ? (
        <More id="history-more" more={hasMore()} busy={paging()} label="Show older" press={() => void loadOlder()} />
      ) : null}
    </Part>
  );
}

function ChangeFolderModal(p: {
  library: AdminLibrary;
  roots: string[];
  close: () => void;
  changed: (message?: string) => void;
}) {
  const folder = signal(p.library.root_path);
  const confirming = signal(false);
  const busy = signal(false);
  const error = signal("");

  function next() {
    const trimmed = untracked(folder).trim();
    if (!trimmed) return error.set("Enter a folder.");
    if (trimmed === p.library.root_path) return error.set("Enter a different folder.");
    error.set("");
    confirming.set(true);
  }

  async function apply() {
    if (untracked(busy)) return;
    const trimmed = untracked(folder).trim();
    busy.set(true);
    error.set("");
    try {
      await admin.configureLibrary(p.library.id, { root_path: trimmed });
      p.changed("Folder changed. A new scan is queued.");
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(f.code === "already_exists" ? "Another library already uses that folder." : f.message);
      if (f.kind === "conflict" || f.kind === "missing") p.changed();
    } finally {
      busy.set(false);
    }
  }

  return (
    <Modal
      form
      label={"Change folder for " + p.library.name}
      title={confirming() ? "Change the library folder?" : "Change folder"}
      eyebrow={p.library.name}
      closeId="close-change-folder"
      close={() => {
        if (!untracked(busy)) p.close();
      }}
      width={540}
    >
      <View>
        {confirming() ? (
          <View style={{ gap: 16 }}>
            <Text style={type.body}>
              Everyone with access to this library will see the new folder after the scan. Current playback links will expire. Heya will stop following links outside the new folder.
            </Text>
            <View style={{ gap: 6, padding: 12, borderRadius: radius.button, backgroundColor: ink.raised }}>
              <Text style={[type.mono, { fontSize: 10 }]}>CURRENT FOLDER</Text>
              <Text style={[type.meta, { color: ink.secondary }]}>{p.library.root_path}</Text>
              <Text style={[type.mono, { fontSize: 10, marginTop: 6 }]}>NEW FOLDER</Text>
              <Text style={[type.label, { color: ink.text }]}>{folder().trim()}</Text>
            </View>
            {error() ? <Notice id="library-error" tone="poor" text={error()} /> : null}
            <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
              <Button
                quiet
                id="library-back"
                label="Back"
                disabled={busy()}
                press={() => {
                  error.set("");
                  confirming.set(false);
                }}
              />
              <Button
                primary
                id="library-confirm"
                label={busy() ? "Working…" : "Change folder and scan"}
                disabled={busy()}
                press={() => void apply()}
              />
            </View>
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <Field
              id="library-folder"
              label="Folder"
              value={folder()}
              change={(v) => folder.set(v)}
              hint={"Approved folders  " + p.roots.join(" · ")}
              submit={next}
            />
            {error() ? <Notice id="library-error" tone="poor" text={error()} /> : null}
            <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
              <Button quiet label="Cancel" disabled={busy()} press={p.close} />
              <Button primary id="library-folder-next" label="Continue" press={next} />
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

function RemoveLibraryModal(p: {
  library: AdminLibrary;
  close: () => void;
  removed: (message: string) => void;
}) {
  const busy = signal(false);
  const error = signal("");

  async function remove() {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await admin.removeLibrary(p.library.id);
      p.removed("Removed “" + p.library.name + "” from Heya. Media files are still on disk.");
      p.close();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }

  return (
    <Modal
      label={"Remove " + p.library.name}
      title="Remove this library?"
      eyebrow="Confirm"
      closeId="close-remove-library"
      close={() => {
        if (!untracked(busy)) p.close();
      }}
      width={480}
    >
      <View style={{ gap: 16 }}>
        <Text style={[type.body, { color: ink.text }]}>
          {"Heya will permanently remove the index, local metadata edits, saved progress, and grants for “" + p.library.name + "”. Media files stay on disk."}
        </Text>
        <Text style={[type.mono, { fontSize: 11, color: ink.muted }]}>{p.library.root_path}</Text>
        {error() ? <Notice id="library-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button quiet id="library-back" label="Keep" disabled={busy()} press={p.close} />
          <Button
            primary
            id="library-confirm"
            label={busy() ? "Removing…" : "Remove library"}
            disabled={busy()}
            press={() => void remove()}
          />
        </View>
      </View>
    </Modal>
  );
}

function MaintenanceOptions(p: { library: () => AdminLibrary }) {
  const initial = untracked(p.library);
  const settings = live(() => review.maintenance(initial.id));
  const saving = signal(false);
  const result = outcome();
  const options: { key: Exclude<keyof review.Maintenance, "version">; name: string; caption: string }[] = [
    { key: "artwork", name: "Stale artwork", caption: "Check matched records after seven days." },
    { key: "cast_members", name: "Cast", caption: "Check movie and series credits after 14 days." },
    { key: "ratings", name: "Ratings", caption: "Check matched records after one day." },
  ];
  if (initial.kind === "tv" || initial.kind === "anime") {
    options.push({ key: "missing_episodes", name: "Missing episode matches", caption: "Retry unmatched local episodes against a known season or series." });
  }
  async function change(key: typeof options[number]["key"], value: boolean) {
    const saved = untracked(settings.data);
    if (!saved || untracked(saving)) return;
    saving.set(true);
    try {
      await review.saveMaintenance(initial.id, { ...saved, [key]: value });
      result.say("Saved the schedule choice. The server checks eligible items on the next Metadata refresh run.");
    } catch (e) {
      result.say(describe(e), failure(e).kind === "conflict" ? "fair" : "poor");
    } finally {
      await settings.refresh();
      saving.set(false);
    }
  }
  return (
    <View style={{ gap: 10 }}>
      <Pending live={settings} id="library-maintenance" what="maintenance settings" />
      <Freshness live={settings} id="library-maintenance" />
      {settings.data() ? (
        <>
          <Group title="Scheduled metadata checks">
            <Each of={options} key={(option) => option.key}>
              {(option) => (
                <ToggleRow id={"maintenance-" + option().key} name={option().name} description={option().caption}
                  on={!!settings.data()?.[option().key]} disabled={saving() || !!settings.error()}
                  change={(v) => void change(option().key, v)} />
              )}
            </Each>
          </Group>
          <Text style={type.meta}>Each choice saves immediately. Checks share one record request. They require Metadata lookups and the Metadata refresh schedule.</Text>
          {result.view("library-maintenance-result")}
        </>
      ) : null}
    </View>
  );
}

function SettingsTab(p: {
  library: () => AdminLibrary;
  roots: () => string[];
  say: ReturnType<typeof outcome>;
  refresh: () => void;
  removed: (message: string) => void;
}) {
  const initial = untracked(p.library);
  const name = signal(initial.name);
  const watch = signal(initial.watch);
  const scheduled = signal(initial.scheduled);
  const enrich = signal(initial.enrich);
  const recheck = signal(!!initial.refresh_metadata);
  const upstream = signal(initial.upstream);
  const busy = signal(false);
  const error = signal("");
  const moveOpen = signal(false);
  const removeOpen = signal(false);

  const dirty = computed(() => {
    const l = p.library();
    return (
      name().trim() !== l.name ||
      watch() !== l.watch ||
      scheduled() !== l.scheduled ||
      enrich() !== l.enrich ||
      recheck() !== !!l.refresh_metadata ||
      upstream() !== l.upstream
    );
  });

  function reset() {
    const l = untracked(p.library);
    name.set(l.name);
    watch.set(l.watch);
    scheduled.set(l.scheduled);
    enrich.set(l.enrich);
    recheck.set(!!l.refresh_metadata);
    upstream.set(l.upstream);
    error.set("");
  }

  async function save() {
    if (untracked(busy)) return;
    const l = untracked(p.library);
    const changes: LibrarySettings = {};
    const trimmedName = untracked(name).trim();
    if (trimmedName !== l.name) changes.name = trimmedName;
    if (untracked(watch) !== l.watch) changes.watch = untracked(watch);
    if (untracked(scheduled) !== l.scheduled) changes.scheduled = untracked(scheduled);
    if (untracked(enrich) !== l.enrich) changes.enrich = untracked(enrich);
    if (untracked(recheck) !== !!l.refresh_metadata) changes.refresh_metadata = untracked(recheck);
    if (untracked(upstream) !== l.upstream) changes.upstream = untracked(upstream);
    if (!Object.keys(changes).length) return;
    if (changes.name !== undefined && !changes.name) {
      error.set("Enter a name.");
      return;
    }
    busy.set(true);
    error.set("");
    try {
      await admin.configureLibrary(l.id, changes);
      p.say.say("Library settings saved.");
      p.refresh();
    } catch (e) {
      const f = failure(e);
      error.set(f.code === "already_exists" ? "Another library already uses that name." : f.message);
      if (f.kind === "conflict" || f.kind === "missing") p.refresh();
    } finally {
      busy.set(false);
    }
  }

  return (
    <View style={{ gap: 26, maxWidth: 820 }}>
      <Group title="General">
        <View style={[divided, { paddingHorizontal: 18, paddingVertical: 14 }]}>
          <Field id="library-name" label="Name" value={name()} change={(v) => name.set(v)} />
        </View>
        <Row
          name="Folder"
          description="To move this library to another approved folder, use Change folder in the danger zone below."
        >
          <Value text={p.library().root_path} />
        </Row>
      </Group>

      <Group title="Scanning">
        <ToggleRow
          id="library-watch"
          name="Watch for changes"
          description={review.progress(initial).remote ? "SMB libraries use scheduled or manual scans." : "Queue a scan two quiet seconds after files change in the folder."}
          disabled={review.progress(initial).remote}
          on={watch()}
          change={(v) => watch.set(v)}
        />
        <ToggleRow
          id="library-scheduled"
          name="Scheduled scans"
          description="Include this library in the library scan schedule. It finds changes that notifications miss, such as on network shares."
          on={scheduled()}
          change={(v) => scheduled.set(v)}
        />
      </Group>

      <Group title="Metadata">
        <ToggleRow
          id="library-enrich"
          name="Metadata lookups"
          description="Send title and provider evidence to Heya Metadata to match artwork, credits and descriptions."
          on={enrich()}
          change={(v) => enrich.set(v)}
        />
        <ToggleRow
          id="library-refresh"
          name="Recheck matched metadata"
          description="Include records older than seven days when the Metadata refresh schedule runs. Existing matches and local edits stay in place."
          on={recheck()}
          change={(v) => recheck.set(v)}
          disabled={!enrich()}
        />
        <ToggleRow
          id="library-upstream"
          name="Search providers by title"
          description="Let Heya Metadata search providers by title when a file has no known ID."
          on={upstream()}
          change={(v) => upstream.set(v)}
          disabled={!enrich()}
        />
      </Group>

      {error() ? <Notice id="library-error" tone="poor" text={error()} /> : null}

      <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
        <Button quiet id="library-reset" label="Reset" disabled={!dirty() || busy()} press={reset} />
        <Button
          primary
          id="library-save"
          label={busy() ? "Saving…" : "Save changes"}
          disabled={!dirty() || busy()}
          press={() => void save()}
        />
      </View>

      <MaintenanceOptions library={p.library} />

      <View testID="library-danger-zone" style={{ gap: 10, marginTop: 12 }}>
        <Text role="header" style={[type.mono, { fontSize: 12, letterSpacing: 2.4, fontWeight: 650, color: ink.poor, paddingHorizontal: 2 }]}>
          DANGER ZONE
        </Text>
        <View
          style={{
            borderRadius: radius.card,
            backgroundColor: ink.surface,
            borderWidth: 1,
            borderColor: ink.poorWash,
            overflow: "hidden",
          }}
        >
          <View style={{ marginTop: -1 }}>
            <Row
              name="Change folder"
              description={
                p.roots().length
                  ? "Move this library to another approved folder. Playback links expire and a new scan runs."
                  : "Set HEYA_LIBRARY_ROOTS on the server to approve folders for relocating this library."
              }
            >
              <Button
                small
                id="library-change-folder"
                label="Change folder…"
                disabled={!p.roots().length || busy()}
                press={() => moveOpen.set(true)}
              />
            </Row>
            <Row
              name="Remove library"
              description="Remove the index, local metadata edits, saved progress, and grants. Media files stay on disk."
            >
              <Button
                small
                id="library-remove"
                label="Remove library…"
                disabled={busy()}
                press={() => removeOpen.set(true)}
              />
            </Row>
          </View>
        </View>
      </View>

      {moveOpen() ? (
        <ChangeFolderModal
          library={p.library()}
          roots={p.roots()}
          close={() => moveOpen.set(false)}
          changed={(message) => {
            if (message) p.say.say(message);
            p.refresh();
          }}
        />
      ) : null}
      {removeOpen() ? (
        <RemoveLibraryModal
          library={p.library()}
          close={() => removeOpen.set(false)}
          removed={p.removed}
        />
      ) : null}
    </View>
  );
}

type IssueFilter = "all" | "missing" | "unresolved" | "inspection" | "sidecars";
const issueReason = (i: Issue) =>
  i.missing ? "Missing file" : i.probe_error ? problem(i.probe_error) : i.issue ? problem(i.issue) : "Needs attention";

function IssuesTab(p: { library: () => AdminLibrary }) {
  const libraryId = untracked(p.library).id;
  const rows = signal<Issue[]>([]);
  const more = signal(true);
  const busy = signal(false);
  const error = signal("");
  const filter = signal<IssueFilter>("all");
  const query = signal("");
  let term = "";
  let request = 0;

  async function load(reset = false) {
    if (!reset && untracked(busy)) return;
    if (reset) {
      term = untracked(query).trim();
      rows.set([]);
      more.set(false);
    }
    const mine = ++request;
    busy.set(true);
    error.set("");
    try {
      const page = await review.issues(libraryId, untracked(filter), term, untracked(rows).length);
      if (mine !== request) return;
      rows.update((all) => [...all, ...page]);
      more.set(page.length === 50);
    } catch (e) {
      if (mine === request) error.set(describe(e));
    } finally {
      if (mine === request) busy.set(false);
    }
  }
  void load();

  const clearFilters = () => {
    filter.set("all");
    query.set("");
    void load(true);
  };

  return (
    <View style={{ gap: 26 }}>
    <LibraryReview library={libraryId} />
    <Part
      id="issues-part"
      title="Issues"
      note={rows().length ? count(rows().length) + (more() ? "+ loaded" : " loaded") : undefined}
    >
      <Text style={type.meta}>
        Files that are missing, have names the scanner could not read, or failed inspection. Paths are relative to the library folder.
      </Text>
      <View style={{ gap: 12 }}>
        <Choices
          id="issues-filter"
          items={[
            { id: "all", label: "All files" },
            { id: "missing", label: "Missing" },
            { id: "unresolved", label: "Unresolved" },
            { id: "inspection", label: "Inspection error" },
            { id: "sidecars", label: "Sidecars" },
          ]}
          value={filter()}
          choose={(v) => { filter.set(v as IssueFilter); void load(true); }}
        />
        <View style={[row, { gap: 10, alignItems: "flex-end", flexWrap: "wrap", maxWidth: 520 }]}>
          <Field
            id="issues-search"
            label="Filter by path"
            value={query()}
            change={(v) => query.set(v)}
            placeholder="Search relative path…"
            submit={() => void load(true)}
          />
          <Button small id="issues-apply" label="Search" press={() => void load(true)} />
          {query() ? (
            <Button small quiet id="issues-search-clear" label="Clear" press={clearFilters} />
          ) : null}
        </View>
      </View>
      {error() ? (
        <Notice
          id="issues-error"
          tone="poor"
          text={"Could not load issues. " + error()}
          action={<Button small id="issues-retry" icon="restart" label="Retry" press={() => void load()} />}
        />
      ) : null}
      <Table
        id="issues"
        long
        rows={rows()}
        keyOf={(i) => i.id}
        empty={busy() ? "Loading issues…" : error() ? "Issues unavailable." : "No issues match this filter in the last published inventory."}
        emptyAction={
          !rows().length && (filter() !== "all" || !!query()) ? (
            <Button small id="issues-clear-filters" label="Clear filters" press={clearFilters} />
          ) : undefined
        }
        columns={[
          { label: "Path", flex: 2.6, text: (i) => i.path },
          { label: "Class", flex: 0.8, text: (i) => named(i.class) },
          {
            label: "Reason",
            flex: 1.4,
            cell: (i) => <Badge label={issueReason(i)} tone={i.missing || i.probe_error ? "poor" : "fair"} />,
          },
        ]}
      />
      {rows().length ? <More id="issues-more" more={more()} busy={busy()} press={() => void load()} /> : null}
    </Part>
    </View>
  );
}

export function LibraryDetail(p: {
  library: () => AdminLibrary;
  roots: () => string[];
  close: () => void;
  refresh: () => void;
  removed: (message: string) => void;
  openScanOptions: (l: AdminLibrary) => void;
  openSonic: (l: AdminLibrary) => void;
  started: () => { library: string; job: number }[];
  onStarted: (libraryId: string, job: number) => void;
}) {
  const tab = signal<TabId>("overview");
  const say = outcome();
  const topOffset = () => barHeight + (splitBar() ? 48 : 0) + 1;
  const l = p.library;
  const state = () => libraryState(l());

  return (
    <Overlay
      testID="library-detail"
      onCancel={p.close}
      style={{
        position: "absolute",
        top: topOffset(),
        bottom: 0,
        left: sideWidth(),
        right: 0,
        backgroundColor: ink.page,
      }}
    >
      <View style={{ flex: 1, backgroundColor: ink.page }}>
        <Scroll
          testID="library-detail-scroll"
          style={{ flex: 1 }}
          contentStyle={{ paddingTop: 18, paddingBottom: 48 }}
        >
          <Panel wide gap={22}>
            <View style={{ gap: 14 }}>
              <Tap
                id="library-back-to-grid"
                label="Back to libraries"
                press={p.close}
                style={[
                  row,
                  {
                    gap: 5,
                    alignSelf: "flex-start",
                    paddingHorizontal: 8,
                    marginLeft: -8,
                    minHeight: 40,
                    borderRadius: radius.button,
                  },
                ]}
              >
                <Icon name="left" size={16} color={ink.accent} />
                <Text style={[type.label, { color: ink.accent }]}>Libraries</Text>
              </Tap>

              <View style={{ gap: 8 }}>
                <Text style={[type.mono, { color: ink.accent }]}>
                  {named(l().kind).toUpperCase() + " LIBRARY"}
                </Text>
                <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
                  <Text role="header" style={type.page}>{l().name}</Text>
                  <Badge label={named(l().kind)} tone="accent" />
                  <Badge id={"detail-state-" + l().id} label={state()[0]} tone={state()[1]} />
                </View>
                <Text style={[type.mono, { fontSize: 11, letterSpacing: 0.5 }]}>{l().root_path}</Text>
              </View>

              <Scroll
                horizontal
                scrollbar={false}
                style={{ borderBottomWidth: 1, borderColor: ink.rule }}
                contentStyle={{ flexDirection: "row", gap: 4 }}
              >
                <View role="tablist" accessibilityLabel="Library sections" style={[row, { gap: 4 }]}>
                  <Each of={tabs} key={(t) => t.id}>
                    {(t) => {
                      const active = () => tab() === t().id;
                      return (
                        <Tap
                          id={"library-tab-" + t().id}
                          label={t().label}
                          selected={active()}
                          press={() => tab.set(t().id)}
                          style={[
                            row,
                            {
                              minHeight: 44,
                              paddingHorizontal: 14,
                              borderRadius: radius.button,
                              position: "relative",
                            },
                          ]}
                        >
                          <Text
                            style={[
                              type.label,
                              { fontSize: 14, color: active() ? ink.text : ink.secondary },
                            ]}
                          >
                            {t().label}
                          </Text>
                          {active() ? (
                            <View
                              style={{
                                position: "absolute",
                                bottom: 0,
                                left: 12,
                                right: 12,
                                height: 2,
                                borderRadius: 2,
                                backgroundColor: ink.accent,
                              }}
                            />
                          ) : null}
                        </Tap>
                      );
                    }}
                  </Each>
                </View>
              </Scroll>
            </View>

            {say.view("library-detail-outcome")}

            {tab() === "overview" ? (
              <OverviewTab
                library={l}
                say={say}
                refresh={p.refresh}
                openScanOptions={p.openScanOptions}
                openSonic={p.openSonic}
                openSettings={() => tab.set("settings")}
                started={p.started}
                onStarted={p.onStarted}
              />
            ) : tab() === "history" ? (
              <HistoryTab library={l} />
            ) : tab() === "settings" ? (
              <SettingsTab
                library={l}
                roots={p.roots}
                say={say}
                refresh={p.refresh}
                removed={p.removed}
              />
            ) : (
              <IssuesTab library={l} />
            )}
          </Panel>
        </Scroll>
      </View>
    </Overlay>
  );
}
