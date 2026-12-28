// Administration › Diagnostics: whether each part of the server works, in one
// sentence each, and the slowest requests as bars.
import { computed, type JSX, Text, View } from "nsh";
import { capitals, ended, later, listed, plural, said, sentences, t } from "../../i18n";
import * as admin from "../../api/admin";
import type { Live } from "../../api/live";
import { live, onNews } from "../../api/live";
import { silentDisks, type SilentFolder } from "../../api/disks";
import type { SupportReport } from "../../api/types";
import { Icon } from "../../components/Icon";
import { curve, ink, rounding, row, slab, type } from "../../theme";
import { Ranking } from "./charts";
import type { Schema } from "../../api/client";
import { count, elapsed, engine, when } from "./format";
import { Freshness, Part, Pending, tones } from "./parts";
import { providerName } from "./providers";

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
        name: t("Database"),
        text: db.waiting_on_lock
          ? plural(
            db.waiting_on_lock,
            "{n} query wait for another one to finish.",
            "{n} queries wait for another one to finish.",
          )
          : plural(
            db.connections,
            "Connected. {active} of {n} connection busy.",
            "Connected. {active} of {n} connections busy.",
            { active: count(db.active) },
          ),
        tone: db.waiting_on_lock ? "fair" : undefined,
      }
      : {
        id: "database",
        name: t("Database"),
        text: t("This report has no details about the database."),
        tone: "fair",
      },
    {
      id: "worker",
      name: t("Background work"),
      text: s.workers
        ? plural(
          r.queue.running,
          "{n} running, {waiting} waiting.",
          "{n} running, {waiting} waiting.",
          { waiting: count(r.queue.waiting) },
        )
        : t("Heya's background work has stopped. Scans and other jobs wait until it runs again."),
      tone: s.workers ? undefined : "poor",
    },
    {
      id: "scheduler",
      name: t("Schedules"),
      text: s.schedulers
        ? t("Automatic tasks start at their times.")
        : t("Automatic tasks have stopped, such as the nightly cleanup."),
      tone: s.schedulers ? undefined : "poor",
    },
    {
      id: "ffmpeg",
      name: t("Video conversion"),
      text: r.ffmpeg && r.ffprobe
        ? (encoders.length
          ? t("FFmpeg and FFprobe are installed. {encoders} can convert in hardware.", {
            encoders: encoders.map(engine).join(", "),
          })
          : t("FFmpeg and FFprobe are installed. The processor converts video."))
        : (r.ffmpeg || r.ffprobe
          ? t("{program} is missing. The server cannot read or convert video.", {
            program: r.ffmpeg ? "FFprobe" : "FFmpeg",
          })
          : t("FFmpeg and FFprobe are missing. The server cannot read or convert video.")),
      tone: r.ffmpeg && r.ffprobe ? undefined : "poor",
    },
    {
      id: "metadata",
      name: t("Metadata"),
      text: plural(
        s.pending_snapshots,
        "{n} lookups waiting, {failedSnapshots} failed.",
        "{n} lookups waiting, {failedSnapshots} failed.",
        { failedSnapshots: count(s.failed_snapshots) },
      ),
      tone: s.failed_snapshots ? "fair" : undefined,
    },
    {
      id: "errors",
      name: t("Errors"),
      text: errors
        ? ended(listed(
          s.scan_errors_24h
            ? plural(
              s.scan_errors_24h,
              "{n} failed scan in 24 hours",
              "{n} failed scans in 24 hours",
            )
            : "",
          s.playback_errors
            ? plural(s.playback_errors, "{n} during playback", "{n} during playback")
            : "",
          s.sonic_errors
            ? plural(s.sonic_errors, "{n} in music analysis", "{n} in music analysis")
            : "",
        ))
        : t("No failed scan in 24 hours, none in playback or music analysis."),
      tone: errors ? "fair" : undefined,
    },
  ];
}

const reasons: Record<string, string> = {
  key_rejected: later("it does not accept the key"),
  operator: later("someone paused it in the metadata service"),
  requests_refused: later("it refused several requests in a row"),
  rate_limited: later("it got too many requests"),
  provider_quota: later("the requests it allows are used up"),
  mapping_unavailable: later("the list that links its titles is not available"),
  banned: later("it does not answer this server for a while"),
};
/** A paused provider goes on by itself at `until`. Without that time a person has to act. */
function pausedProvider(p: Schema["StoppedProvider"]): Check {
  const name = providerName(p.provider);
  const why = said(reasons[p.reason ?? ""]);
  return {
    id: "provider-" + p.provider,
    name,
    text: sentences(
      why
        ? p.since
          ? t("Paused since {since}: {reason}.", { since: when(p.since), reason: why })
          : t("Paused: {reason}.", { reason: why })
        : p.since
        ? t("Paused since {since}.", { since: when(p.since) })
        : t("Paused."),
      p.until
        ? t("Heya asks again on {time}. Titles that need it wait and go on by themselves.", {
          time: when(p.until),
        })
        : p.reason === "key_rejected"
        ? t("Titles that need it wait until the metadata service has a new key.")
        : t("Titles that need it wait until someone starts it again."),
    ),
    tone: p.until ? "fair" : "poor",
  };
}

/** Work on such a folder waits by itself. One that is well again stays a day, to tell of it. */
function silentFolder(f: SilentFolder): Check {
  return {
    id: "disks-" + f.path_id,
    name: t("Disks of {library}", { library: f.library }),
    text: f.until
      ? t("{folder} did not answer from {since} to {until}. It is well again.", {
        folder: f.path,
        since: when(f.since),
        until: when(f.until),
      })
      : t(
        "{folder} does not answer since {since}. Its files do not play, and work on them waits. Heya goes on by itself.",
        { folder: f.path, since: when(f.since) },
      ),
    tone: f.until ? "fair" : "poor",
  };
}

const words = { good: later("Good"), fair: later("Look at this"), poor: later("Broken") };

/** The checks of the report, with what the metadata service says about its sources. */
export function healthOf(report: Live<SupportReport>) {
  const stopped = live(admin.stoppedProviders, onNews);
  const silent = live(silentDisks, () => 30_000);
  return computed(() => {
    const data = report.data();
    if (!data) return [];
    const all = checks(data);
    const at = all.findIndex((c) => c.id === "metadata");
    // A 503 comes from the metadata service itself.
    if (stopped.error()?.status === 503) {
      all[at] = {
        ...all[at],
        text: t("The metadata service does not answer. New titles wait until it is back."),
        tone: "poor",
      };
    } else all.splice(at + 1, 0, ...(stopped.data() ?? []).map(pausedProvider));
    all.unshift(...(silent.data() ?? []).map(silentFolder));
    return all;
  });
}

/** What needs a look has a tile with the reason. What works is one short word in a row. */
export function Health(p: { report: Live<SupportReport>; list: Check[] }) {
  const troubled = computed(() =>
    p.list.filter((c) => c.tone).sort((a, b) =>
      Number(b.tone === "poor") - Number(a.tone === "poor")
    )
  );
  const good = computed(() => p.list.filter((c) => !c.tone));
  const spoken = (c: Check) => c.name + ": " + said(words[c.tone ?? "good"]) + ". " + c.text;
  return (
    <View testID="health" style={{ gap: 12 }}>
      <Pending live={p.report} id="report" what={t("the server's health")} />
      <Freshness live={p.report} id="report" />
      <View style={[row, { flexWrap: "wrap", gap: 12, alignItems: "stretch" }]}>
        <Each of={troubled()} key={(c) => c.id}>
          {(c) => (
            <View
              testID={"health-" + c().id}
              accessible
              accessibilityLabel={spoken(c())}
              style={{
                flexGrow: 1,
                flexBasis: 300,
                minWidth: 0,
                gap: 6,
                padding: 14,
                ...rounding.card,
                backgroundColor: ink.surface,
                ...slab(),
                borderWidth: 1,
                borderColor: tones[c().tone!].wash,
              }}
            >
              <View style={[row, { gap: 9 }]}>
                <Icon name="info" size={16} color={tones[c().tone!].color} />
                <Text style={[type.label, { flex: 1, fontWeight: 540, numberOfLines: 1 }]}>
                  {c().name}
                </Text>
              </View>
              <Text style={[type.meta, { lineHeight: 19 }]}>{c().text}</Text>
            </View>
          )}
        </Each>
      </View>
      <View style={[row, { flexWrap: "wrap", gap: 8 }]}>
        <Each of={good()} key={(c) => c.id}>
          {(c) => (
            <View
              testID={"health-" + c().id}
              accessible
              accessibilityLabel={spoken(c())}
              style={[row, {
                gap: 8,
                height: 34,
                paddingHorizontal: 12,
                borderRadius: 17,
                borderCurve: curve(),
                backgroundColor: ink.surface,
                ...slab(),
              }]}
            >
              <Icon name="check" size={14} color={ink.good} />
              <Text style={[type.label, { fontSize: 13 }]}>{c().name}</Text>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

const shown = 5;

/** The addresses with the longest answer times since the server started. */
export function SlowRequests(p: { extra?: JSX.Element }) {
  const traffic = live(admin.traffic, onNews);
  const rows = computed(() =>
    [...(traffic.data()?.requests.routes ?? [])]
      .filter((r) => r.route)
      .sort((a, b) => b.slow_ms - a.slow_ms)
      .slice(0, shown)
      .map((r) => ({
        key: r.method + " " + r.route,
        name: r.method + " " + r.route,
        value: r.slow_ms,
        note: plural(r.requests, "{n} request", "{n} requests"),
      }))
  );
  return (
    <Part
      id="slow-requests"
      title={t("Slowest requests")}
      note={capitals(t("Since the start"))}
      extra={p.extra}
    >
      <Pending live={traffic} id="slow-requests" what={t("request times")} />
      <Freshness live={traffic} id="slow-requests" />
      {traffic.data()
        ? rows().length
          ? (
            <>
              <Ranking id="slow-request-bars" rows={rows()} say={elapsed} />
              <Text style={[type.meta, { fontSize: 12 }]}>
                {t("95 of 100 requests to an address got their answer within this time.")}
              </Text>
            </>
          )
          : <Text style={type.meta}>{t("The server has not answered any requests yet.")}</Text>
        : null}
    </Part>
  );
}
