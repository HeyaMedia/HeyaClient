// The top of Administration › Diagnostics: whether each part of the server works,
// in one sentence each, then the slowest requests as bars.
import { computed, Text, View } from "nsh";
import * as admin from "../../api/admin";
import type { Live } from "../../api/live";
import { live } from "../../api/live";
import type { SupportReport } from "../../api/types";
import { Icon } from "../../components/Icon";
import { ink, radius, row, type } from "../../theme";
import { Ranking } from "./charts";
import { count, elapsed, engine, plural } from "./format";
import { Freshness, Part, Pending } from "./parts";

interface Check {
  id: string;
  name: string;
  text: string;
  /** Good without a tone. */
  tone?: "fair" | "poor";
}

function checks(r: SupportReport): Check[] {
  const db = r.database;
  const s = r.services;
  const encoders = r.video_candidates.filter((e) => e !== "software");
  const errors = s.playback_errors + s.scan_errors_24h + s.sonic_errors;
  return [
    db
      ? {
        id: "database",
        name: "Database",
        text: db.waiting_on_lock
          ? plural(db.waiting_on_lock, "query", "queries") + " wait for another one to finish."
          : "Connected. " + count(db.active) + " of " + plural(db.connections, "connection") +
            " busy.",
        tone: db.waiting_on_lock ? "fair" : undefined,
      }
      : {
        id: "database",
        name: "Database",
        text: "This report has no details about the database.",
        tone: "fair",
      },
    {
      id: "worker",
      name: "Background work",
      text: s.workers
        ? count(r.queue.running) + " running, " + count(r.queue.waiting) + " waiting."
        : "No worker is running, so scans and other jobs wait.",
      tone: s.workers ? undefined : "poor",
    },
    {
      id: "scheduler",
      name: "Schedules",
      text: s.schedulers
        ? plural(s.schedulers, "scheduler") + " running. Tasks start at their times."
        : "No scheduler is running, so nothing starts by itself.",
      tone: s.schedulers ? undefined : "poor",
    },
    {
      id: "ffmpeg",
      name: "Video conversion",
      text: r.ffmpeg && r.ffprobe
        ? "FFmpeg and FFprobe are installed. " +
          (encoders.length
            ? encoders.map(engine).join(", ") + " can convert in hardware."
            : "The processor converts video.")
        : (r.ffmpeg ? "FFprobe is" : r.ffprobe ? "FFmpeg is" : "FFmpeg and FFprobe are") +
          " missing. The server cannot read or convert video.",
      tone: r.ffmpeg && r.ffprobe ? undefined : "poor",
    },
    {
      id: "metadata",
      name: "Metadata",
      text: count(s.pending_snapshots) + " lookups waiting, " + count(s.failed_snapshots) +
        " failed.",
      tone: s.failed_snapshots ? "fair" : undefined,
    },
    {
      id: "errors",
      name: "Errors",
      text: errors
        ? [
          s.scan_errors_24h ? plural(s.scan_errors_24h, "failed scan") + " in 24 hours" : "",
          s.playback_errors ? count(s.playback_errors) + " during playback" : "",
          s.sonic_errors ? count(s.sonic_errors) + " in music analysis" : "",
        ].filter(Boolean).join(", ") + "."
        : "No failed scan in 24 hours, none in playback or music analysis.",
      tone: errors ? "fair" : undefined,
    },
  ];
}

const words = { good: "Good", fair: "Look at this", poor: "Broken" };

export function Health(p: { report: Live<SupportReport> }) {
  const list = computed(() => p.report.data() ? checks(p.report.data()!) : []);
  return (
    <Part id="health" title="Health">
      <Pending live={p.report} id="report" what="the server's health" />
      <Freshness live={p.report} id="report" />
      {list().length
        ? (
          <View
            style={{
              borderRadius: radius.card,
              backgroundColor: ink.surface,
              borderWidth: 1,
              borderColor: ink.rule,
              overflow: "hidden",
            }}
          >
            <Each of={list()} key={(c) => c.id}>
              {(c, i) => (
                <View
                  testID={"health-" + c().id}
                  accessible
                  accessibilityLabel={c().name + ": " + words[c().tone ?? "good"] + ". " +
                    c().text}
                  style={[row, {
                    gap: 12,
                    minHeight: 46,
                    paddingVertical: 10,
                    paddingHorizontal: 16,
                    borderTopWidth: i() ? 1 : 0,
                    borderColor: ink.rule,
                  }]}
                >
                  <Icon
                    name={c().tone ? "info" : "check"}
                    size={16}
                    color={c().tone === "poor" ? ink.poor : c().tone ? ink.fair : ink.good}
                  />
                  <Text style={[type.label, { width: 132, fontWeight: 540 }]}>{c().name}</Text>
                  <Text style={[type.meta, { flex: 1, minWidth: 0 }]}>{c().text}</Text>
                </View>
              )}
            </Each>
          </View>
        )
        : null}
    </Part>
  );
}

const shown = 8;

/** The addresses with the longest answer times since the server started. */
export function SlowRequests() {
  const traffic = live(admin.traffic, () => 30_000);
  const rows = computed(() =>
    [...(traffic.data()?.requests.routes ?? [])]
      .filter((r) => r.route)
      .sort((a, b) => b.slow_ms - a.slow_ms)
      .slice(0, shown)
      .map((r) => ({
        key: r.method + " " + r.route,
        name: r.method + " " + r.route,
        value: r.slow_ms,
        note: plural(r.requests, "request"),
      }))
  );
  return (
    <Part id="slow-requests" title="Slowest requests" note="SINCE THE START">
      <Pending live={traffic} id="slow-requests" what="request times" />
      <Freshness live={traffic} id="slow-requests" />
      {traffic.data()
        ? rows().length
          ? (
            <>
              <Ranking id="slow-request-bars" rows={rows()} say={elapsed} />
              <Text style={[type.meta, { fontSize: 12 }]}>
                95 of 100 requests to an address got their answer within this time.
              </Text>
            </>
          )
          : <Text style={type.meta}>The server has not answered any requests yet.</Text>
        : null}
    </Part>
  );
}
