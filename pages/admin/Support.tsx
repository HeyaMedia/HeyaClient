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
import { plural, t } from "../../i18n";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import type { SupportReport } from "../../api/types";
import { Button } from "../../components/Controls";
import { Facts } from "../../components/Details";
import { saveDownload } from "../../components/download";
import { notify } from "../../components/Toast";
import { ink, radius, row, type } from "../../theme";
import { bytes, count, engine, when } from "./format";
import { Badge, Card, Notice, Pairs, Panel, Part } from "./parts";

function clientInfo() {
  const size = windowSize();
  const sample = perfStats();
  return {
    platform: platform.os,
    layout: platform.idiom,
    mode: t("Connected"),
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
      <Card title={t("This client")} id="diagnostics-client">
        <Pairs
          rows={[
            [t("Platform"), clientInfo().platform + " · " + clientInfo().layout],
            [t("Window"), clientInfo().window],
            [t("Network"), clientInfo().network],
            [t("Library"), clientInfo().mode],
          ]}
        />
        {perfStats()
          ? (
            <Pairs
              rows={[
                [t("Memory"), bytes(clientInfo().memory_bytes)],
                [
                  t("Refresh rate"),
                  clientInfo().refresh_hz ? t("{n} Hz", { n: clientInfo().refresh_hz! }) : "—",
                ],
                [t("Late frames"), clientInfo().dropped_percent + "%"],
              ]}
            />
          )
          : null}
      </Card>
      {p.report
        ? (
          <Card title={t("Media server")} id="diagnostics-server">
            <Pairs
              rows={[
                ["Heya", p.report.version],
                [t("System"), p.report.os + " · " + p.report.architecture],
                [t("Workers"), count(p.report.services.workers)],
                [t("Schedulers"), count(p.report.services.schedulers)],
              ]}
            />
          </Card>
        )
        : null}
      {db()
        ? (
          <Card
            title={t("PostgreSQL {version}", { version: db()!.version })}
            id="diagnostics-postgres"
          >
            <Pairs
              rows={[
                ["pgvector", db()!.vector_version ?? t("Unavailable")],
                ["pg_stat_statements", db()!.statements_version ?? t("Unavailable")],
                [
                  t("Connections"),
                  plural(db()!.active, "{n} active / {connections}", "{n} active / {connections}", {
                    connections: count(db()!.connections),
                  }),
                ],
                [
                  t("Lock waits"),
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
        ? { text: t("The clipboard refused the report."), ok: false }
        : { text: t("The report is on the clipboard."), ok: true },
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
      const name = await saveDownload(t("Heya support {day}", { day }), ".zip", file).catch(() =>
        ""
      );
      if (name) notify(t("Saved {name} in Downloads", { name }), { tone: "good" });
      else notify(t("Could not write the support file to Downloads."), { tone: "poor" });
    } catch (e) {
      notify(t("Could not make the support file. {describe}", { describe: describe(e) }), {
        tone: "poor",
      });
    } finally {
      saving.set(false);
    }
  }
  const s = () => report.data()!.services;
  return (
    <Panel wide>
      <Part
        id="support-report"
        title={t("Support report")}
        extra={
          <View style={[row, { gap: 8 }]}>
            <Button
              small
              id="report-copy"
              label={t("Copy report")}
              disabled={!report.data()}
              press={() => void copy()}
            />
            {platform.os === "web" ? null : (
              <Button
                small
                id="report-save"
                label={saving() ? t("Saving…") : t("Save support file")}
                disabled={saving()}
                press={() => void save()}
              />
            )}
            <Button
              small
              id="report-refresh"
              icon="restart"
              label={t("Refresh")}
              press={() => void report.refresh()}
            />
          </View>
        }
      >
        {platform.os === "web" ? null : (
          <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
            {t(
              "The support file adds settings, library names, job counts and the recent log. Secrets are taken out, but the log can name files, titles, servers and accounts. Read it before you share it.",
            )}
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
                  label={report.data()!.ffmpeg ? t("FFmpeg found") : t("FFmpeg missing")}
                  tone={report.data()!.ffmpeg ? "good" : "poor"}
                />
                <Badge
                  id="report-ffprobe"
                  label={report.data()!.ffprobe ? t("FFprobe found") : t("FFprobe missing")}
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
                      t("Database online"),
                      report.data()!.database ? when(report.data()!.database!.started_at) : "",
                    ],
                    [t("Music model"), report.data()!.model_version],
                    [
                      t("Processes"),
                      plural(
                        s().workers,
                        "{httpProcesses} HTTP · {n} worker · {schedulers}",
                        "{httpProcesses} HTTP · {n} workers · {schedulers}",
                        {
                          httpProcesses: count(s().http_processes),
                          schedulers: plural(s().schedulers, "{n} scheduler", "{n} schedulers"),
                        },
                      ),
                    ],
                    [
                      t("Database"),
                      t("{database} · migration {migration}", {
                        database: bytes(s().database_bytes),
                        migration: s().migration,
                      }),
                    ],
                    [
                      t("Errors"),
                      plural(
                        s().scan_errors_24h,
                        "{n} failed scan in 24 h · {playbackErrors} playback · {sonicErrors} music analysis",
                        "{n} failed scans in 24 h · {playbackErrors} playback · {sonicErrors} music analysis",
                        {
                          playbackErrors: count(s().playback_errors),
                          sonicErrors: count(s().sonic_errors),
                        },
                      ),
                    ],
                    [
                      t("Metadata lookups"),
                      plural(
                        s().pending_snapshots,
                        "{n} pending · {failedSnapshots} failed",
                        "{n} pending · {failedSnapshots} failed",
                        { failedSnapshots: count(s().failed_snapshots) },
                      ),
                    ],
                    [t("Music profiles"), count(s().sonic_profiles)],
                    [
                      t("Peaks"),
                      [
                        s().peak_cpu_percent != null
                          ? t("{percent}% CPU", { percent: Math.round(s().peak_cpu_percent!) })
                          : t("CPU not sampled"),
                        s().peak_resident_bytes != null &&
                        t("{size} memory", { size: bytes(s().peak_resident_bytes) }),
                      ].filter(Boolean).join(" · "),
                    ],
                    [
                      t("Library"),
                      t("{files} files · {needsReview} need review", {
                        files: count(report.data()!.library.files),
                        needsReview: count(report.data()!.library.needs_review),
                      }),
                    ],
                    [
                      t("Queue"),
                      t("{waiting} waiting · {running} running · {discarded} failed", {
                        waiting: count(report.data()!.queue.waiting),
                        running: count(report.data()!.queue.running),
                        discarded: count(report.data()!.queue.discarded),
                      }),
                    ],
                    [t("Observed"), when(s().observed_at)],
                  ]}
                />
              </View>
              <Text style={[type.meta, { fontSize: 12 }]}>
                {t(
                  "The copied report includes this client and the server that answered. It leaves out account names, library paths, tokens, titles, SQL text and raw errors.",
                )}
              </Text>
            </View>
          )
          : null}
      </Part>
    </Panel>
  );
}
