// Administration › Diagnostics › Support report: what to send when something is
// wrong. It leaves out account names, paths, tokens, titles and raw errors.
import {
  Clipboard,
  network,
  perfStats,
  platform,
  signal,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import type { SupportReport } from "../../api/types";
import { Button } from "../../components/Controls";
import { Facts } from "../../components/Details";
import { saveDownload } from "../../components/download";
import { notify } from "../../components/Toast";
import { ink, radius, row, type } from "../../theme";
import { bytes, count, engine, plural, when } from "./format";
import { Badge, Card, Notice, Pairs, Panel, Part } from "./parts";

function clientInfo() {
  const size = windowSize();
  const sample = perfStats();
  return {
    platform: platform.os,
    layout: platform.idiom,
    mode: "Connected",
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

export function SupportPanel() {
  const report = live(admin.diagnostics);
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
    <Panel wide>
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
            The support file adds settings, library names, job counts and the recent log. Secrets
            are taken out, but the log can name files, titles, servers and accounts. Read it before
            you share it.
          </Text>
        )}
        <Systems report={report.data()} />
        {copied()
          ? (
            <Notice
              id="report-copied"
              tone={copied()!.ok ? "good" : "poor"}
              text={copied()!.text}
            />
          )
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
                      count(s().http_processes) + " HTTP · " + plural(s().workers, "worker") +
                      " · " +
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
    </Panel>
  );
}
