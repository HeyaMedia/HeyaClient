// Administration › Diagnostics: the server's health, its slowest requests and
// queries, each process, database upkeep and the support report. The report
// leaves out account names, paths, tokens, titles and raw errors.
import {
  Clipboard,
  computed,
  network,
  perfStats,
  platform,
  signal,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import { ink, radius, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Facts } from "../../components/Details";
import { saveDownload } from "../../components/download";
import { notify } from "../../components/Toast";
import * as admin from "../../api/admin";
import { type Live, live } from "../../api/live";
import { describe, fixtures } from "../../api/client";
import type { Process, SupportReport } from "../../api/types";
import {
  Badge,
  Card,
  Choices,
  confirmation,
  Freshness,
  Notice,
  Pairs,
  Panel,
  Part,
  Pending,
  Table,
} from "./parts";
import { DatabaseUpkeep } from "./Database";
import { Indexes } from "./Indexes";
import { bytes, count, elapsed, engine, plural, when } from "./format";
import { Ranking } from "./charts";
import { Health, SlowRequests } from "./Health";

function Resources() {
  const samples = live(admin.resources, () => 5000);
  const overview = live(admin.overview, () => 30_000);
  const roles = (id: string) => {
    const x = overview.data()?.processes.find((q: Process) => q.id === id);
    return x
      ? [x.http && "HTTP", x.worker && "Worker", x.cron && "Scheduler"].filter(Boolean).join(
        " · ",
      ) || "No role"
      : "Process " + id.slice(0, 8);
  };
  return (
    <Part id="resources" title="Processes" note="LATEST SAMPLE">
      <Pending live={samples} id="resources" what="resource samples" />
      <Freshness live={samples} id="resources" />
      {samples.data()
        ? (
          <Table
            id="resource-table"
            rows={samples.data()!}
            keyOf={(sample) => sample.instance_id}
            empty="No online process has reported samples yet."
            columns={[
              { label: "Process", flex: 1.3, text: (sample) => roles(sample.instance_id) },
              {
                label: "CPU",
                flex: 0.6,
                figure: true,
                text: (sample) =>
                  sample.cpu_percent == null ? "—" : count(sample.cpu_percent) + "%",
              },
              {
                label: "Memory",
                flex: 0.7,
                figure: true,
                text: (sample) => bytes(sample.resident_bytes),
              },
              {
                label: "Host available",
                flex: 1.2,
                text: (sample) =>
                  bytes(sample.available_bytes) + " of " + bytes(sample.total_bytes),
              },
              {
                label: "Video jobs",
                flex: 0.7,
                figure: true,
                text: (sample) => count(sample.video_jobs),
              },
              { label: "Sampled", text: (sample) => when(sample.sampled_at) },
            ]}
          />
        )
        : null}
      <Text style={[type.meta, { fontSize: 12 }]}>
        100% is one fully used logical processor, so a four-core host can read 400%. FFmpeg runs as
        its own process and is not in these figures.
      </Text>
    </Part>
  );
}

type Database = NonNullable<SupportReport["database"]>;

function clientInfo() {
  const size = windowSize();
  const sample = perfStats();
  return {
    platform: platform.os,
    layout: platform.idiom,
    mode: fixtures() ? "Fixtures" : "Connected",
    window: `${Math.round(size.width)} × ${Math.round(size.height)}`,
    network: network().online ? network().kind : "offline",
    memory_bytes: sample?.memory ?? null,
    refresh_hz: sample?.refreshRate ?? null,
    dropped_percent: sample ? Math.round(sample.dropped * 1000) / 10 : null,
  };
}

function Systems(p: { report?: SupportReport }) {
  const db = () => p.report?.database;
  return (
    <View style={[row, { alignItems: "stretch", flexWrap: "wrap", gap: 12 }]}>
      <Card title="This client" id="diagnostics-client">
        <Pairs
          rows={[
            ["Platform", clientInfo().platform + " · " + clientInfo().layout],
            ["Window", clientInfo().window],
            ["Network", clientInfo().network],
            ["Library", clientInfo().mode],
          ]}
        />
        {perfStats()
          ? (
            <Pairs
              rows={[
                ["Memory", bytes(clientInfo().memory_bytes)],
                ["Refresh rate", clientInfo().refresh_hz ? clientInfo().refresh_hz + " Hz" : "—"],
                ["Late frames", clientInfo().dropped_percent + "%"],
              ]}
            />
          )
          : null}
      </Card>
      {p.report
        ? (
          <Card title="Media server" id="diagnostics-server">
            <Pairs
              rows={[
                ["Heya", p.report.version],
                ["System", p.report.os + " · " + p.report.architecture],
                ["Workers", count(p.report.services.workers)],
                ["Schedulers", count(p.report.services.schedulers)],
              ]}
            />
          </Card>
        )
        : null}
      {db()
        ? (
          <Card title={"PostgreSQL " + db()!.version} id="diagnostics-postgres">
            <Pairs
              rows={[
                ["pgvector", db()!.vector_version ?? "Unavailable"],
                ["pg_stat_statements", db()!.statements_version ?? "Unavailable"],
                ["Connections", count(db()!.active) + " active / " + count(db()!.connections)],
                [
                  "Lock waits",
                  count(db()!.waiting_on_lock),
                  db()!.waiting_on_lock ? "fair" : "good",
                ],
              ]}
            />
          </Card>
        )
        : null}
    </View>
  );
}

function Queries(p: { database: Database; refresh: () => unknown }) {
  const metric = signal("max");
  const table = signal(false);
  const confirm = confirmation();
  const reset = () =>
    confirm.ask({
      title: "Reset query statistics?",
      text:
        "The call counts and times of the media server's queries start again at zero. Your library does not change.",
      action: "Reset statistics",
      run: async () => {
        await admin.resetStatements();
        await p.refresh();
      },
    });
  const rows = () => metric() === "total" ? p.database.most_time : p.database.slowest;
  return (
    <Part
      id="database-queries"
      title="Database queries"
      extra={
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          {p.database.tracking === "active"
            ? <Button small id="queries-reset" label="Reset statistics" press={reset} />
            : null}
          <Choices
            id="query-ranking"
            value={metric()}
            choose={(value) => metric.set(value)}
            items={[{ id: "max", label: "Longest call" }, { id: "total", label: "Total time" }]}
          />
        </View>
      }
    >
      {confirm.view()}
      {p.database.tracking === "active"
        ? (
          <>
            <Text style={type.meta}>
              {"Top 10 for this database and server role" +
                (p.database.reset_at ? " · Stats reset " + when(p.database.reset_at) : "")}
            </Text>
            {table() || !rows().length
              ? (
                <Table
                  id="query-table"
                  rows={rows()}
                  keyOf={(q) => q.query_id}
                  empty="No queries recorded yet. Refresh after using the library."
                  columns={[
                    {
                      label: "Query / ID",
                      flex: 2.4,
                      cell: (q) => (
                        <View style={{ gap: 4 }}>
                          <Text style={[type.label, { fontSize: 13 }]}>{q.label}</Text>
                          <Text style={[type.mono, { fontSize: 10 }]}>{q.query_id}</Text>
                        </View>
                      ),
                    },
                    { label: "Calls", figure: true, text: (q) => count(q.calls) },
                    { label: "Rows", figure: true, text: (q) => count(q.rows) },
                    { label: "Average", figure: true, text: (q) => elapsed(q.mean_ms) },
                    { label: "Longest", figure: true, text: (q) => elapsed(q.max_ms) },
                    { label: "Total", figure: true, text: (q) => elapsed(q.total_ms) },
                    {
                      label: "Temp writes",
                      figure: true,
                      text: (q) => bytes(q.temp_bytes_written),
                    },
                  ]}
                />
              )
              : (
                <Ranking
                  id="query-bars"
                  say={elapsed}
                  rows={rows().map((q) => ({
                    key: q.query_id,
                    name: q.label,
                    value: metric() === "total" ? q.total_ms : q.max_ms,
                    note: plural(q.calls, "call"),
                  }))}
                />
              )}
            {rows().length
              ? (
                <View style={row}>
                  <Button
                    small
                    id="query-details"
                    label={table() ? "Hide details" : "Details"}
                    press={() => table.update((on) => !on)}
                  />
                </View>
              )
              : null}
            <Text style={[type.meta, { fontSize: 12 }]}>
              PostgreSQL measures execution time. Network transfer and client processing can add
              time. Use the query ID to find the statement in pg_stat_statements.
            </Text>
          </>
        )
        : (
          <Notice
            text={p.database.tracking === "unavailable"
              ? "Install pg_stat_statements in the media server database to see timings."
              : p.database.tracking === "disabled"
              ? "Enable pg_stat_statements in PostgreSQL and restart the database to collect timings."
              : "The server could not read query statistics. Check the database role and extension."}
          />
        )}
    </Part>
  );
}

function Report(p: { report: Live<SupportReport> }) {
  const report = p.report;
  const copied = signal<{ text: string; ok: boolean } | null>(null);
  async function copy() {
    const data = report.data();
    if (!data) return;
    const result = await Clipboard.writeText(
      JSON.stringify({ ...data, client: clientInfo() }, null, 2),
    )
      .catch(() => "failed");
    copied.set(
      result === "failed"
        ? { text: "The clipboard refused the report.", ok: false }
        : { text: "The report is on the clipboard.", ok: true },
    );
  }
  const saving = signal(false);
  async function save() {
    if (untracked(saving)) return;
    saving.set(true);
    try {
      const file = await admin.supportBundle();
      const now = new Date();
      const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
        .map((n) => String(n).padStart(2, "0")).join("-");
      const name = await saveDownload("Heya support " + day, ".zip", file).catch(() => "");
      if (name) notify("Saved " + name + " in Downloads", { tone: "good" });
      else notify("Could not write the support file to Downloads.", { tone: "poor" });
    } catch (e) {
      notify("Could not make the support file. " + describe(e), { tone: "poor" });
    } finally {
      saving.set(false);
    }
  }
  const s = () => report.data()!.services;
  return (
    <Part
      id="support-report"
      title="Support report"
      extra={
        <View style={[row, { gap: 8 }]}>
          <Button
            small
            id="report-copy"
            label="Copy report"
            disabled={!report.data()}
            press={() => void copy()}
          />
          {platform.os === "web" ? null : (
            <Button
              small
              id="report-save"
              label={saving() ? "Saving…" : "Save support file"}
              disabled={saving()}
              press={() => void save()}
            />
          )}
          <Button
            small
            id="report-refresh"
            icon="restart"
            label="Refresh"
            press={() => void report.refresh()}
          />
        </View>
      }
    >
      {platform.os === "web" ? null : (
        <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
          The support file adds settings, library names, job counts and the recent log. Secrets are
          taken out, but the log can name files, titles, servers and accounts. Read it before you
          share it.
        </Text>
      )}
      <Systems report={report.data()} />
      {copied()
        ? <Notice id="report-copied" tone={copied()!.ok ? "good" : "poor"} text={copied()!.text} />
        : null}
      {report.data()
        ? (
          <View style={{ gap: 16 }}>
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              <Badge
                id="report-ffmpeg"
                label={report.data()!.ffmpeg ? "FFmpeg found" : "FFmpeg missing"}
                tone={report.data()!.ffmpeg ? "good" : "poor"}
              />
              <Badge
                id="report-ffprobe"
                label={report.data()!.ffprobe ? "FFprobe found" : "FFprobe missing"}
                tone={report.data()!.ffprobe ? "good" : "poor"}
              />
              {report.data()!.video_candidates.map((e) => (
                <Badge
                  label={engine(e)}
                  tone="accent"
                />
              ))}
            </View>
            <View
              style={{ padding: 18, borderRadius: radius.button, backgroundColor: ink.surface }}
            >
              <Facts
                rows={[
                  [
                    "Database online",
                    report.data()!.database ? when(report.data()!.database!.started_at) : "",
                  ],
                  ["Music model", report.data()!.model_version],
                  [
                    "Processes",
                    count(s().http_processes) + " HTTP · " + plural(s().workers, "worker") + " · " +
                    plural(s().schedulers, "scheduler"),
                  ],
                  ["Database", bytes(s().database_bytes) + " · migration " + s().migration],
                  [
                    "Errors",
                    plural(s().scan_errors_24h, "failed scan") + " in 24 h · " +
                    count(s().playback_errors) + " playback · " + count(s().sonic_errors) +
                    " music analysis",
                  ],
                  [
                    "Metadata lookups",
                    count(s().pending_snapshots) + " pending · " + count(s().failed_snapshots) +
                    " failed",
                  ],
                  ["Music profiles", count(s().sonic_profiles)],
                  [
                    "Peaks",
                    (s().peak_cpu_percent != null
                      ? count(Math.round(s().peak_cpu_percent!)) + "% CPU"
                      : "CPU not sampled") +
                    (s().peak_resident_bytes != null
                      ? " · " + bytes(s().peak_resident_bytes) + " memory"
                      : ""),
                  ],
                  [
                    "Library",
                    count(report.data()!.library.files) + " files · " +
                    count(report.data()!.library.needs_review) + " need review",
                  ],
                  [
                    "Queue",
                    count(report.data()!.queue.waiting) + " waiting · " +
                    count(report.data()!.queue.running) + " running · " +
                    count(report.data()!.queue.discarded) + " failed",
                  ],
                  ["Observed", when(s().observed_at)],
                ]}
              />
            </View>
            <Text style={[type.meta, { fontSize: 12 }]}>
              The copied report includes this client and the server that answered. It leaves out
              account names, library paths, tokens, titles, SQL text and raw errors.
            </Text>
          </View>
        )
        : null}
    </Part>
  );
}

const tabs = [
  { id: "processes", label: "Processes" },
  { id: "database", label: "Database upkeep" },
  { id: "indexes", label: "Indexes" },
  { id: "report", label: "Support report" },
];

export function DiagnosticsPanel() {
  const report = live(admin.diagnostics);
  const tab = signal("processes");
  const measured = computed(() => !!report.data()?.database);
  return (
    <Panel wide>
      <Health report={report} />
      <SlowRequests />
      {measured()
        ? <Queries database={report.data()!.database!} refresh={() => report.refresh()} />
        : report.data()
        ? <Notice text="The server could not read its database statistics." />
        : null}
      <Choices id="diagnostics-tab" items={tabs} value={tab()} choose={(id) => tab.set(id)} />
      {tab() === "processes"
        ? <Resources />
        : tab() === "database"
        ? <DatabaseUpkeep />
        : tab() === "indexes"
        ? <Indexes />
        : <Report report={report} />}
    </Panel>
  );
}
