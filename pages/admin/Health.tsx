// Administration › Diagnostics: whether each part of the server works, in one
// sentence each, and the slowest requests as bars.
import { computed, type JSX, Text, View } from "nsh";
import * as admin from "../../api/admin";
import type { Live } from "../../api/live";
import { live } from "../../api/live";
import type { SupportReport } from "../../api/types";
import { Icon } from "../../components/Icon";
import { ink, radius, row, type } from "../../theme";
import { Ranking } from "./charts";
import type { Schema } from "../../api/client";
import { count, elapsed, engine, plural, when } from "./format";
import { Freshness, Part, Pending, tones } from "./parts";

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

const providers: Record<string, string> = {
  acoustid: "AcoustID",
  apple: "Apple Music",
  deezer: "Deezer",
  fanart: "Fanart.tv",
  itunes: "iTunes",
  lastfm: "Last.fm",
  listenbrainz: "ListenBrainz",
  musicbrainz: "MusicBrainz",
  omdb: "OMDb",
  tmdb: "TMDB",
  tvdb: "TVDB",
  tvmaze: "TVmaze",
};
const reasons: Record<string, string> = {
  key_rejected: "it does not accept the key",
  operator: "someone paused it in the metadata service",
  requests_refused: "it refused several requests in a row",
  rate_limited: "it got too many requests",
  provider_quota: "the requests it allows are used up",
  mapping_unavailable: "the list that links its titles is not available",
  banned: "it does not answer this server for a while",
};
/** A paused provider goes on by itself at `until`. Without that time a person has to act. */
function pausedProvider(p: Schema["StoppedProvider"]): Check {
  const name = providers[p.provider] ?? p.provider;
  return {
    id: "provider-" + p.provider,
    name,
    text: "Paused" + (p.since ? " since " + when(p.since) : "") +
      (reasons[p.reason ?? ""] ? ": " + reasons[p.reason!] : "") + ". " +
      (p.until
        ? "Heya asks again on " + when(p.until) +
          ". Titles that need it wait and go on by themselves."
        : p.reason === "key_rejected"
        ? "Titles that need it wait until the metadata service has a new key."
        : "Titles that need it wait until someone starts it again."),
    tone: p.until ? "fair" : "poor",
  };
}

const words = { good: "Good", fair: "Look at this", poor: "Broken" };

/** The checks of the report, with what the metadata service says about its sources. */
export function healthOf(report: Live<SupportReport>) {
  const stopped = live(admin.stoppedProviders, () => 30_000);
  return computed(() => {
    const data = report.data();
    if (!data) return [];
    const all = checks(data);
    const at = all.findIndex((c) => c.id === "metadata");
    // A 503 comes from the metadata service itself.
    if (stopped.error()?.status === 503) {
      all[at] = {
        ...all[at],
        text: "The metadata service does not answer. New titles wait until it is back.",
        tone: "poor",
      };
    } else all.splice(at + 1, 0, ...(stopped.data() ?? []).map(pausedProvider));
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
  const said = (c: Check) => c.name + ": " + words[c.tone ?? "good"] + ". " + c.text;
  return (
    <View testID="health" style={{ gap: 12 }}>
      <Pending live={p.report} id="report" what="the server's health" />
      <Freshness live={p.report} id="report" />
      <View style={[row, { flexWrap: "wrap", gap: 12, alignItems: "stretch" }]}>
        <Each of={troubled()} key={(c) => c.id}>
          {(c) => (
            <View
              testID={"health-" + c().id}
              accessible
              accessibilityLabel={said(c())}
              style={{
                flexGrow: 1,
                flexBasis: 300,
                minWidth: 0,
                gap: 6,
                padding: 14,
                borderRadius: radius.card,
                backgroundColor: ink.surface,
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
              accessibilityLabel={said(c())}
              style={[row, {
                gap: 8,
                height: 34,
                paddingHorizontal: 12,
                borderRadius: 17,
                backgroundColor: ink.surface,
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
    <Part id="slow-requests" title="Slowest requests" note="SINCE THE START" extra={p.extra}>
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
