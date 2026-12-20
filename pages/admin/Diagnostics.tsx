// Administration › Diagnostics: the support report, which leaves out account
// names, paths, tokens, titles and raw errors, to copy. `Resources`
// draws the last hour of samples per process on the dashboard.
import { Clipboard, Text, View, computed, signal } from "nsh";
import { ink, radius, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Facts } from "../../components/Details";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import type { Process, ResourceSample } from "../../api/types";
import { Badge, Freshness, Notice, Panel, Part, Pending, Table } from "./parts";
import { bytes, count, engine, plural, when } from "./format";

/** Samples over the hour as thin bars, oldest first, scaled to `max`. A missing value draws a faint bar. */
function Trend(p: { values: (number | null | undefined)[]; max: number; label: string; id?: string }) {
  return (
    <View
      testID={p.id}
      accessible
      accessibilityLabel={p.label}
      style={[row, { height: 30, gap: 1, alignItems: "flex-end", minWidth: 90, flex: 1 }]}
    >
      <Each of={p.values.slice(-60)} key="index">
        {(v) => (
          <View
            style={{
              flex: 1,
              maxWidth: 5,
              height: v() == null ? 2 : Math.max(2, Math.round((v()! / Math.max(1, p.max)) * 30)),
              borderRadius: 1,
              backgroundColor: v() == null ? ink.track : ink.primary,
            }}
          />
        )}
      </Each>
    </View>
  );
}

/**
 * The last hour of samples per process (GET /v1/admin/resources), polled
 * every 30 seconds, the sample rate, while the dashboard shows. Processes
 * come and go with the samples; `processes` names them.
 */
export function Resources(p: { processes: () => Process[] | undefined }) {
  const samples = live(admin.resources, () => 30000);
  const instances = computed(() => {
    const by = new Map<string, ResourceSample[]>();
    for (const s of samples.data() ?? []) by.set(s.instance_id, [...(by.get(s.instance_id) ?? []), s]);
    return [...by.entries()].map(([id, list]) => {
      const sorted = [...list].sort((a, b) => a.sampled_at.localeCompare(b.sampled_at));
      return { id, list: sorted, last: sorted[sorted.length - 1] };
    });
  });
  const roles = (id: string) => {
    const x = p.processes()?.find((q) => q.id === id);
    return x ? [x.http && "HTTP", x.worker && "Worker", x.cron && "Scheduler"].filter(Boolean).join(" · ") || "No role" : "Process " + id.slice(0, 8);
  };
  const cpuMax = (list: ResourceSample[]) => Math.max(100, ...list.map((s) => s.cpu_percent ?? 0));
  const memMax = (list: ResourceSample[]) => Math.max(...list.map((s) => s.resident_bytes));
  return (
    <Part id="resources" title="Resources" note="LAST HOUR · SAMPLED EVERY 30 S">
      <Pending live={samples} id="resources" what="resource samples" />
      <Freshness live={samples} id="resources" />
      {samples.data() ? (
        <Table
          id="resource-table"
          rows={instances()}
          keyOf={(i) => i.id}
          empty="No online process has reported samples yet."
          columns={[
            { label: "Process", flex: 1, text: (i) => roles(i.id) },
            {
              label: "CPU",
              flex: 0.6,
              figure: true,
              text: (i) => (i.last.cpu_percent == null ? "—" : count(Math.round(i.last.cpu_percent)) + "%"),
            },
            {
              label: "CPU, last hour",
              flex: 1.4,
              cell: (i) => <Trend id={"cpu-" + i.id} values={i.list.map((s) => s.cpu_percent)} max={cpuMax(i.list)} label={roles(i.id) + " CPU over the last hour"} />,
            },
            { label: "Memory", flex: 0.7, figure: true, text: (i) => bytes(i.last.resident_bytes) },
            {
              label: "Memory, last hour",
              flex: 1.4,
              cell: (i) => <Trend values={i.list.map((s) => s.resident_bytes)} max={memMax(i.list)} label={roles(i.id) + " memory over the last hour"} />,
            },
            { label: "Host free", flex: 1, figure: true, text: (i) => bytes(i.last.available_bytes) + " of " + bytes(i.last.total_bytes) },
            { label: "Video jobs", flex: 0.6, figure: true, text: (i) => count(i.last.video_jobs) },
          ]}
        />
      ) : null}
      <Text style={[type.meta, { fontSize: 12 }]}>
        100% is one fully used logical processor, so a four-core host can read 400%. FFmpeg runs as its own process and is not in these figures.
      </Text>
    </Part>
  );
}

function Report() {
  const report = live(admin.diagnostics);
  const copied = signal<{ text: string; ok: boolean } | null>(null);
  async function copy() {
    const data = report.data();
    if (!data) return;
    const result = await Clipboard.writeText(JSON.stringify(data, null, 2)).catch(() => "failed");
    copied.set(
      result === "failed"
        ? { text: "The clipboard refused the report.", ok: false }
        : { text: "The report is on the clipboard.", ok: true },
    );
  }
  const s = () => report.data()!.services;
  return (
    <Part
      id="support-report"
      title="Support report"
      extra={
        <View style={[row, { gap: 8 }]}>
          <Button small id="report-copy" label="Copy report" disabled={!report.data()} press={() => void copy()} />
          <Button small id="report-refresh" icon="restart" label="Refresh" press={() => void report.refresh()} />
        </View>
      }
    >
      <Pending live={report} id="report" what="the support report" />
      <Freshness live={report} id="report" />
      {copied() ? <Notice id="report-copied" tone={copied()!.ok ? "good" : "poor"} text={copied()!.text} /> : null}
      {report.data() ? (
        <View style={{ gap: 16 }}>
          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
            <Badge id="report-ffmpeg" label={report.data()!.ffmpeg ? "FFmpeg found" : "FFmpeg missing"} tone={report.data()!.ffmpeg ? "good" : "poor"} />
            <Badge id="report-ffprobe" label={report.data()!.ffprobe ? "FFprobe found" : "FFprobe missing"} tone={report.data()!.ffprobe ? "good" : "poor"} />
            {report.data()!.video_candidates.map((e) => (
              <Badge label={engine(e)} tone="accent" />
            ))}
          </View>
          <View style={{ padding: 18, borderRadius: radius.button, backgroundColor: ink.surface }}>
            <Facts
              rows={[
                ["Version", report.data()!.version],
                ["System", report.data()!.os + " · " + report.data()!.architecture],
                ["Music model", report.data()!.model_version],
                ["Processes", count(s().http_processes) + " HTTP · " + plural(s().workers, "worker") + " · " + plural(s().schedulers, "scheduler")],
                ["Database", bytes(s().database_bytes) + " · migration " + s().migration],
                [
                  "Errors",
                  plural(s().scan_errors_24h, "failed scan") + " in 24 h · " + count(s().playback_errors) + " playback · " + count(s().sonic_errors) + " music analysis",
                ],
                ["Snapshots", count(s().pending_snapshots) + " pending · " + count(s().failed_snapshots) + " failed"],
                ["Music profiles", count(s().sonic_profiles)],
                [
                  "Peaks",
                  (s().peak_cpu_percent != null ? count(Math.round(s().peak_cpu_percent!)) + "% CPU" : "CPU not sampled") +
                    (s().peak_resident_bytes != null ? " · " + bytes(s().peak_resident_bytes) + " memory" : ""),
                ],
                ["Library", count(report.data()!.library.files) + " files · " + count(report.data()!.library.needs_review) + " need review"],
                ["Queue", count(report.data()!.queue.waiting) + " waiting · " + count(report.data()!.queue.running) + " running · " + count(report.data()!.queue.discarded) + " failed"],
                ["Observed", when(s().observed_at)],
              ]}
            />
          </View>
          <Text style={[type.meta, { fontSize: 12 }]}>
            Media tool checks ran on the process that answered. The report leaves out account names, library paths, tokens, titles and raw errors.
          </Text>
        </View>
      ) : null}
    </Part>
  );
}

export function DiagnosticsPanel() {
  return (
    <Panel wide>
      <Report />
    </Panel>
  );
}
