// Administration › Dashboard: what needs an administrator, who plays what, the
// host's load, and the server's work. Work and players come as they change while it
// shows; a failed refresh keeps the last data with its time.
import { matchAttention, playingNow, serverPage } from "../settings/server";
import { computed, effect, Text, untracked, View } from "nsh";
import { capitals, later, plural, said, t, tx } from "../../i18n";
import { ink, row, tint, type } from "../../theme";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { notify } from "../../components/Toast";
import { openSection } from "../../store";
import * as admin from "../../api/admin";
import { type CleanUpQuestion, cleanUpQuestions } from "../../api/cleanUp";
import { type Live, live, onNews, whileWork } from "../../api/live";
import type {
  AdminLibrary,
  Attempt,
  Event,
  LoadSample,
  Overview,
  StorageReport,
} from "../../api/admin";
import type { SonicLibrary } from "../../api/types";
import {
  Badge,
  Card,
  confirmation,
  Figure,
  Freshness,
  Meter,
  More,
  Notice,
  outcome,
  Pairs,
  Panel,
  Part,
  Pending,
  Table,
} from "./parts";
import { Trend } from "./charts";
import { Playing } from "./Playing";
import { questionText } from "./CleanUp";
import { dayOf } from "./Certificate";
import { backupProblem, lowDisk } from "./Storage";
import { action, ago, bytes, count, lookupState, named, stage, stamp, when } from "./format";
import { Retry } from "../../components/Retry";
import { olderPages } from "./older";

type SoundStatus = Overview["metadata"]["fingerprints"]["status"];
/** Whether songs without a match can be recognized by their sound (AcoustID). */
const soundStatus: Record<SoundStatus, string> = {
  unknown: later("Not used yet"),
  working: later("Working"),
  not_configured: later("No AcoustID key"),
  refused: later("Key refused"),
  paused: later("Paused"),
  not_connected: later("Not connected"),
};
const soundProblem: Partial<Record<SoundStatus, string>> = {
  not_configured: later(
    "Songs cannot be recognized by sound: the metadata service has no AcoustID key.",
  ),
  refused: later(
    "Songs cannot be recognized by sound: AcoustID refused the key. Connect it again in Online services.",
  ),
  not_connected: later("Connect AcoustID in Online services to recognize songs by sound."),
};

export interface Need {
  id: string;
  text: string;
  tone: "fair" | "poor";
  page: string;
  open?: () => void;
}
/** What an administrator should look at, the most urgent first. */
function needs(o: Overview, disks?: StorageReport, questions: CleanUpQuestion[] = []): Need[] {
  const list: (Need | false | undefined)[] = [
    !o.processes.some((x) => x.online && x.worker) && {
      id: "worker",
      text: t("Heya's background work has stopped. Scans and other jobs wait until it runs again."),
      tone: "poor",
      page: "Activity",
    },
    ...(disks?.disks ?? []).filter(lowDisk).map((d): Need => ({
      id: "disk-" + d.mount,
      text: t("{mount} has only {available} free.", {
        mount: d.mount,
        available: bytes(d.available_bytes),
      }),
      tone: "poor",
      page: "Storage",
    })),
    o.backup.overdue && {
      id: "backup",
      text: backupProblem(o.backup),
      tone: "poor",
      page: "Storage",
    },
    !!o.certificate_ends && certificateNeed(o.certificate_ends),
    ...questions.map((q): Need => ({
      id: "clean-up-" + q.id,
      text: questionText(q),
      tone: "fair",
      page: "Clean up",
    })),
    o.counts.failed_scans_24h > 0 && {
      id: "scans",
      text: plural(
        o.counts.failed_scans_24h,
        "{n} library scan failed in the last 24 hours.",
        "{n} library scans failed in the last 24 hours.",
      ),
      tone: "poor",
      page: "Libraries",
    },
    (stamp(o.metadata.last_error_at) ?? 0) > (stamp(o.metadata.last_sync_at) ?? 0) && {
      id: "metadata",
      text: t("The last metadata sync failed."),
      tone: "fair",
      page: "Metadata",
    },
    o.queues.some((q) => q.discarded > 0) && {
      id: "jobs",
      text: plural(
        o.queues.reduce((n, q) => n + q.discarded, 0),
        "{n} job failed and will not run again by themselves.",
        "{n} jobs failed and will not run again by themselves.",
      ),
      tone: "fair",
      page: "Activity",
    },
    (o.metadata.lookup_counts?.needs_review ?? 0) > 0 && {
      id: "review",
      text: plural(
        o.metadata.lookup_counts.needs_review,
        "{n} title waiting for you to pick a match.",
        "{n} titles waiting for you to pick a match.",
      ),
      tone: "fair",
      page: "Match choices",
    },
    o.metadata.fingerprints.waiting > 0 && !!said(soundProblem[o.metadata.fingerprints.status]) && {
      id: "fingerprints",
      text: plural(
        o.metadata.fingerprints.waiting,
        "{soundProblem} {n} song waiting.",
        "{soundProblem} {n} songs waiting.",
        { soundProblem: said(soundProblem[o.metadata.fingerprints.status])! },
      ),
      tone: "fair",
      page: "Music services",
    },
    o.stats.library.invalid_media > 0 && {
      id: "files",
      text: plural(
        o.stats.library.invalid_media,
        "{n} file cannot be played.",
        "{n} files cannot be played.",
      ),
      tone: "fair",
      page: "Libraries",
    },
  ];
  return list.filter((x): x is Need => !!x);
}

/** The server names the end only when it is near, so a renewal by itself has failed. */
function certificateNeed(ends: string): Need {
  const over = (stamp(ends) ?? 0) < Date.now();
  const date = dayOf(ends);
  return {
    id: "certificate",
    text: over
      ? t("The certificate for https ended on {date}, and devices refuse it.", { date })
      : t("The certificate for https ends on {date} and was not renewed.", { date }),
    tone: over ? "poor" : "fair",
    page: "From outside",
  };
}

export function Attention(p: { needs: () => Need[] }) {
  const destination = ({ page, open }: Need) =>
    open ? page : page === "Activity" ? t("Activity") : said(serverPage(page)?.name ?? page);
  return (
    <Card id="attention" title={t("Needs you")} icon="activity">
      {p.needs().length
        ? (
          <Each of={p.needs()} key={(n) => n.id}>
            {(n) => (
              <Tap
                id={"need-" + n().id}
                label={t("{text} Open {page}", {
                  text: n().text,
                  page: destination(n()),
                })}
                press={() => {
                  const need = n();
                  if (need.open) need.open();
                  else openSection("Settings", need.page);
                }}
                style={[row, {
                  gap: 12,
                  minHeight: 46,
                  paddingVertical: 8,
                  borderBottomWidth: 1,
                  borderColor: ink.rule,
                }]}
              >
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: n().tone === "poor" ? ink.poor : ink.fair,
                  }}
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[type.label, { fontWeight: 540 }]}>{n().text}</Text>
                  <Text style={[type.meta, { fontSize: 12.5 }]}>{destination(n())}</Text>
                </View>
                <Icon name="right" size={13} color={ink.muted} />
              </Tap>
            )}
          </Each>
        )
        : (
          <View style={[row, { gap: 12, minHeight: 50 }]}>
            <Icon name="check" size={17} color={ink.good} />
            <Text style={[type.label, { flex: 1, fontWeight: 540 }]}>
              {t("Everything runs as it should. Nothing needs you.")}
            </Text>
          </View>
        )}
    </Card>
  );
}

export function Load(p: { samples: Live<LoadSample[]> }) {
  const all = () => p.samples.data() ?? [];
  const points = (read: (s: LoadSample) => number) => () =>
    all().map((s) => ({ at: stamp(s.at) ?? 0, value: read(s) }));
  const cpu = computed(points((s) => s.cpu_percent));
  const memory = computed(points((s) => s.memory_used_bytes));
  const sent = computed(points((s) => s.media_bytes_per_second));
  const streams = computed(points((s) => s.streams));
  const last = () => all()[all().length - 1];
  return (
    <Part id="load" title={t("Load")} note={capitals(t("Last hour"))}>
      <Pending live={p.samples} id="load" what={t("the load history")} />
      {p.samples.data() && !all().length
        ? (
          <Text style={type.meta}>
            {t("The first sample arrives 15 seconds after the server starts.")}
          </Text>
        )
        : null}
      <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
        <Trend
          id="load-cpu"
          color={tint("processor")}
          title={t("Processor")}
          icon="gauge"
          points={cpu()}
          top={100}
          say={(n) => Math.round(n) + "%"}
          note={last()?.video_jobs
            ? plural(last()!.video_jobs, "{n} conversion", "{n} conversions")
            : t("all cores")}
        />
        <Trend
          id="load-memory"
          color={tint("memory")}
          title={t("Memory")}
          icon="server"
          points={memory()}
          top={last()?.memory_total_bytes}
          say={bytes}
          note={last()
            ? t("of {memoryTotal}", { memoryTotal: bytes(last()!.memory_total_bytes) })
            : ""}
        />
        <Trend
          id="load-sent"
          color={tint("reading")}
          title={t("Media read")}
          icon="activity"
          points={sent()}
          say={(n) => t("{size}/s", { size: bytes(n) })}
        />
        <Trend
          id="load-streams"
          color={tint("streams")}
          title={t("Streams")}
          icon="play"
          points={streams()}
          say={count}
          note={t("reading now")}
        />
      </View>
    </Part>
  );
}

/** The server's own figures, with its restart. System shows them. */
export function ServerFacts(p: { o: () => Overview }) {
  const online = () => p.o().processes.filter((x) => x.online);
  const roles = () =>
    [
      online().some((x) => x.http) && "web",
      online().some((x) => x.worker) && "worker",
      online().some((x) => x.cron) && "scheduler",
    ].filter(Boolean).join(", ");
  const started = () =>
    Math.min(...online().filter((x) => x.http).map((x) => stamp(x.started_at) ?? Infinity));
  const confirm = confirmation();
  return (
    <Part
      id="card-processes"
      title={t("Server")}
      note={Number.isFinite(started())
        ? capitals(t("Started {time}", { time: ago(started()) }))
        : undefined}
    >
      <Pairs
        rows={[
          [t("Running"), roles() || "nothing", roles() ? undefined : "poor"],
          [t("Requests since the start"), count(p.o().traffic.requests)],
          [
            t("Server errors"),
            count(p.o().traffic.server_errors),
            p.o().traffic.server_errors ? "poor" : undefined,
          ],
          [t("Signed in"), plural(p.o().counts.sessions, "{n} device", "{n} devices")],
        ]}
      />
      <View style={row}>
        <Button
          small
          id="restart-server"
          icon="restart"
          label={t("Restart server")}
          press={() =>
            confirm.ask({
              title: t("Restart the server?"),
              text: t(
                "Playback on other devices can pause for a few seconds. Running scans and jobs start again.",
              ),
              action: t("Restart"),
              run: async () => {
                await admin.restartServer();
                notify(t("The server is restarting. It is back in a few seconds."));
              },
            })}
        />
      </View>
      {confirm.view()}
    </Part>
  );
}

function LibraryTotals(p: { o: () => Overview; storage: Live<StorageReport> }) {
  const list = () => p.storage.data()?.libraries ?? [];
  return (
    <Card id="card-library" title={t("Libraries")} icon="folder">
      <Figure
        value={count(p.o().stats.library.files)}
        note={plural(
          p.o().stats.library.libraries,
          "files in {n} library",
          "files in {n} libraries",
        )}
      />
      <Pairs rows={list().slice(0, 5).map((l): [string, string] => [l.name, bytes(l.bytes)])} />
    </Card>
  );
}

function Queues(p: { o: () => Overview }) {
  const q = () => p.o().queues;
  const waiting = () => q().reduce((n, x) => n + x.waiting, 0);
  return (
    <Card
      id="card-queues"
      basis={340}
      title={t("Background work")}
      icon="queue"
      tone={q().some((x) => x.discarded) ? "fair" : undefined}
    >
      <Figure
        value={count(waiting())}
        note={plural(
          q().reduce((n, x) => n + x.running, 0),
          "waiting · {n} running",
          "waiting · {n} running",
        )}
      />
      <View style={{ gap: 7 }}>
        <View style={[row, { gap: 8 }]}>
          <View style={{ flex: 1 }} />
          <Text style={[type.mono, { fontSize: 9.5, width: 56, textAlign: "right" }]}>
            {capitals(t("Wait"))}
          </Text>
          <Text style={[type.mono, { fontSize: 9.5, width: 46, textAlign: "right" }]}>
            {capitals(tx("jobs that run now, a narrow column", "Run"))}
          </Text>
          <Text style={[type.mono, { fontSize: 9.5, width: 46, textAlign: "right" }]}>
            {capitals(t("Fail"))}
          </Text>
        </View>
        <Each of={q()} key={(x) => x.name}>
          {(x) => (
            <View
              style={[row, { gap: 8 }]}
              accessible
              accessibilityLabel={plural(
                x().waiting,
                "{name}: {n} waiting, {running} running, {discarded} failed",
                "{name}: {n} waiting, {running} running, {discarded} failed",
                { name: named(x().name), running: x().running, discarded: x().discarded },
              )}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 4, alignItems: "flex-start" }}>
                <Text style={[type.label, { fontSize: 13 }]}>{named(x().name)}</Text>
                {x().paused ? <Badge label={t("Paused")} tone="quiet" /> : null}
              </View>
              <Text
                style={[type.time, {
                  fontSize: 12.5,
                  width: 56,
                  textAlign: "right",
                  color: x().waiting ? ink.text : ink.muted,
                }]}
              >
                {count(x().waiting)}
              </Text>
              <Text
                style={[type.time, {
                  fontSize: 12.5,
                  width: 46,
                  textAlign: "right",
                  color: x().running ? ink.accent : ink.muted,
                }]}
              >
                {count(x().running)}
              </Text>
              <Text
                style={[type.time, {
                  fontSize: 12.5,
                  width: 46,
                  textAlign: "right",
                  color: x().discarded ? ink.poor : ink.muted,
                }]}
              >
                {count(x().discarded)}
              </Text>
            </View>
          )}
        </Each>
      </View>
      <Each of={p.o().imports} key={(x) => x.source + x.username}>
        {(x) => (
          <View testID={"import-" + x().source} style={{ gap: 5 }}>
            <Text style={[type.label, { fontSize: 13 }]}>
              {said(importNames[x().source]) + " · " + x().username}
            </Text>
            <Text style={[type.meta, { fontSize: 12 }]}>
              {importState(x())}
            </Text>
          </View>
        )}
      </Each>
    </Card>
  );
}

function importState(x: Overview["imports"][number]) {
  const since = t("since {time}", { time: when(x.started_at) });
  if (!x.read) return t("Starting") + " · " + since;
  const [read, total] = [count(x.read), count(x.total)];
  const playlists = x.source === "plex_lists";
  const done = x.total
    ? playlists
      ? t("Read {read} of {total} playlists", { read, total })
      : t("Read {read} of {total} plays", { read, total })
    : playlists
    ? t("Read {read} playlists", { read })
    : t("Read {read} plays", { read });
  return [done, t("{added} added", { added: count(x.added) }), since].join(" · ");
}

const importNames: Record<Overview["imports"][number]["source"], string> = {
  listenbrainz: later("Import from ListenBrainz"),
  lastfm: later("Import from Last.fm"),
  plex_lists: later("Playlists from Plex"),
  plex_plays: later("Plays from Plex"),
};

function Metadata(p: { o: () => Overview }) {
  const sound = () => p.o().metadata.fingerprints;
  const m = () => p.o().metadata;
  const configured = () =>
    p.o().processes.some((x) => x.online && x.worker && x.metadata_configured);
  const syncFailed = () => (stamp(m().last_error_at) ?? 0) > (stamp(m().last_sync_at) ?? 0);
  const syncStatus = () =>
    !configured()
      ? t("Background work has stopped")
      : syncFailed()
      ? t("Sync needs attention")
      : !m().connected_before
      ? t("Waiting for first sync")
      : t("Synced");
  const counts = () =>
    Object.entries(m().lookup_counts ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([state, total]): [string, string] => [lookupState(state)[0], count(total)]);
  return (
    <Card
      id="card-metadata"
      title={t("Metadata sync")}
      icon="globe"
      tone={m().failed_snapshots || syncFailed() || !configured() ? "fair" : undefined}
    >
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <Badge
          label={syncStatus()}
          tone={!configured() || syncFailed() ? "fair" : m().connected_before ? "good" : "quiet"}
        />
      </View>
      <Pairs
        rows={[
          [t("Last successful sync"), m().last_sync_at ? ago(stamp(m().last_sync_at)) : t("Never")],
          [
            t("Last error"),
            m().last_error_at ? ago(stamp(m().last_error_at)) : t("None"),
            syncFailed() ? "fair" : undefined,
          ],
          [t("Next match retry"), when(m().next_poll)],
          ...counts(),
          [
            t("Song recognition"),
            said(soundStatus[sound().status]),
            said(soundProblem[sound().status]) ? "fair" : undefined,
          ],
          [
            t("Songs matched by sound"),
            t("{matched} of {tried}", {
              matched: count(sound().matched),
              tried: count(sound().tried),
            }),
          ],
          [t("Songs waiting"), count(sound().waiting)],
        ]}
      />
    </Card>
  );
}

function SonicCard(p: { sonic: Live<SonicLibrary[]> }) {
  const list = () => p.sonic.data() ?? [];
  const analyzed = () => list().reduce((n, l) => n + l.analyzed, 0);
  const eligible = () => list().reduce((n, l) => n + l.eligible, 0);
  return (
    <Card
      id="card-sonic"
      title={t("Music analysis")}
      icon="equalizer"
      tone={list().some((l) => l.failed) ? "fair" : undefined}
    >
      {list().some((l) => l.counting)
        ? <Text style={type.body}>{t("Still counting")}</Text>
        : p.sonic.data()
        ? (
          <>
            <Figure
              value={eligible() ? Math.floor((analyzed() / eligible()) * 100) + "%" : "—"}
              note={plural(eligible(), "{analyzed} of {n} songs", "{analyzed} of {n} songs", {
                analyzed: count(analyzed()),
              })}
            />
            <Pairs
              rows={[
                ...list().map((
                  l,
                ): [string, string] => [l.name, count(l.analyzed) + " / " + count(l.eligible)]),
                [t("Queued"), count(list().reduce((n, l) => n + l.queued, 0))],
                [
                  t("Failed"),
                  count(list().reduce((n, l) => n + l.failed, 0)),
                  list().some((l) => l.failed) ? "poor" : undefined,
                ],
              ]}
            />
          </>
        )
        : p.sonic.error()
        ? (
          <View style={{ gap: 10, alignItems: "flex-start" }}>
            <Text style={type.meta}>{p.sonic.error()!.message}</Text>
            <Retry small icon="restart" label={t("Retry")} press={() => void p.sonic.refresh()} />
          </View>
        )
        : <Text style={type.meta}>{t("Loading…")}</Text>}
    </Card>
  );
}

function ActiveScans(p: { running: () => number }) {
  const idle = whileWork(5000);
  const scans: Live<Attempt[]> = live(
    () => admin.scans({ active: true }),
    // Once a second while scans run, and not at all while the server rests.
    () => ((untracked(scans.data)?.length ?? 0) > 0 || p.running() > 0 ? 1000 : idle()),
    () => "active scans",
  );
  return (
    <Part
      id="active-scans"
      title={t("Active scans")}
      note={scans.data()?.length ? String(scans.data()!.length) : undefined}
    >
      <Pending live={scans} id="active-scans" what={t("active scans")} />
      {scans.data()
        ? (
          scans.data()!.length
            ? (
              <View style={{ gap: 14 }}>
                <Each of={scans.data()!} key={(s) => String(s.id)}>
                  {(s) => (
                    <View testID={"scan-" + s().id} style={{ gap: 7 }}>
                      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                        <Text style={[type.title, { fontSize: 14 }]}>{s().library}</Text>
                        <Badge label={stage("running")[0]} tone={stage("running")[1]} />
                      </View>
                      <Meter
                        label={t("{library} scan in progress", { library: s().library })}
                        fraction={undefined}
                      />
                      <Text style={[type.meta, { fontSize: 12 }]}>
                        {t("Started {startedAt}", { startedAt: when(s().started_at) })}
                      </Text>
                    </View>
                  )}
                </Each>
              </View>
            )
            : <Text style={type.meta}>{t("No scan is running.")}</Text>
        )
        : null}
      <Freshness live={scans} id="active-scans" />
    </Part>
  );
}

function RunningJobs(p: { libraries: () => AdminLibrary[] | undefined }) {
  const jobs = live(
    () => admin.jobs({ state: "running", limit: 50 }),
    whileWork(5000),
    () => "running jobs",
  );
  const library = (
    id?: string | null,
  ) => (id ? (p.libraries()?.find((l) => l.id === id)?.name ?? "") : "");
  return (
    <Part
      id="running-jobs"
      title={t("Running jobs")}
      note={jobs.data()?.length ? String(jobs.data()!.length) : undefined}
    >
      <Pending live={jobs} id="running-jobs" what={t("running jobs")} />
      {jobs.data()
        ? (
          <Table
            id="running"
            rows={jobs.data()!}
            keyOf={(j) => String(j.id)}
            empty={t("No job is running.")}
            columns={[
              {
                label: t("Job"),
                flex: 1.6,
                text: (j) =>
                  named(j.task ?? j.kind) +
                  (j.about || library(j.library_id)
                    ? " · " + (j.about || library(j.library_id))
                    : ""),
              },
              { label: t("Queue"), text: (j) => named(j.queue) },
              {
                label: t("Attempt"),
                flex: 0.7,
                figure: true,
                text: (j) =>
                  t("{attempt} of {maxAttempts}", {
                    attempt: j.attempt,
                    maxAttempts: j.max_attempts,
                  }),
              },
              {
                label: tx("when a task began, above a time", "Started"),
                text: (j) => (j.attempted_at ? ago(stamp(j.attempted_at)) : "—"),
              },
              { label: "ID", flex: 0.6, figure: true, text: (j) => "#" + j.id },
            ]}
          />
        )
        : null}
      <Freshness live={jobs} id="running-jobs" />
    </Part>
  );
}

/** What an event was about. An ID says nothing, so what is gone shows no name. */
const subject = (e: Event) =>
  e.subject_name ??
    (/^[0-9a-f-]{36}$/.test(e.subject)
      ? t("No longer here")
      : /^\d+$/.test(e.subject)
      ? t("Job {subject}", { subject: e.subject })
      : e.subject.replaceAll("_", " "));

function Activity(p: { recent: () => Event[] | undefined }) {
  const loaded = () => p.recent() !== undefined;
  // Keep every event seen while the panel shows, so pages do not leave gaps
  // when new events push older ones out of the overview's latest fifteen.
  const kept = new Map<Event["id"], Event>();
  const older = olderPages<Event>({
    size: 50,
    read: (last) => admin.activity(last.id, 50),
    shown: () => events(),
  });
  const events = computed(() => {
    for (const e of p.recent() ?? []) kept.set(e.id, e);
    for (const e of older.rows()) kept.set(e.id, e);
    return [...kept.values()].sort((a, b) => b.id.localeCompare(a.id));
  });
  return (
    <Part
      id="activity"
      title={t("Recent activity")}
      note={capitals(t("Utc server events in your local time"))}
    >
      <Table
        id="events"
        long
        rows={events()}
        keyOf={(e) => e.id}
        empty={loaded()
          ? t("No activity recorded yet.")
          : t("Activity shows when the dashboard loads.")}
        columns={[
          { label: t("Event"), flex: 1.6, text: (e) => action(e.action) },
          { label: t("Subject"), flex: 1.8, text: subject },
          {
            label: t("By"),
            text: (e) => e.username ?? (e.actor_id ? t("Removed account") : t("Server")),
          },
          { label: t("Time"), text: (e) => when(e.occurred_at) },
        ]}
      />
      {older.error()
        ? (
          <Notice
            tone="poor"
            text={older.error()}
            action={
              <Retry
                small
                icon="restart"
                label={t("Retry")}
                press={() => void older.load()}
              />
            }
          />
        )
        : null}
      {events().length
        ? (
          <More
            id="activity-more"
            more={older.more()}
            busy={older.busy()}
            label={t("Show earlier")}
            press={() => void older.load()}
          />
        )
        : null}
    </Part>
  );
}

// Both addresses support pushed updates. Only the dashboard needs timed refreshes.
function useOverview(dashboard: boolean) {
  const pushed = () => Infinity;
  const overview = live(admin.overview, dashboard ? whileWork(30_000) : pushed);
  const sessions = live(admin.playback, dashboard ? () => 5000 : pushed);
  effect(() => {
    const o = overview.data();
    if (o) matchAttention(o);
    const playing = sessions.data();
    if (playing) playingNow(playing.map((s) => s.username));
  });
  return { overview, sessions };
}

export function OverviewBadges() {
  useOverview(false);
  return null;
}

export function OverviewPanel() {
  const { overview, sessions } = useOverview(true);
  const libraries = live(admin.libraries);
  const sonic = live(admin.sonic, whileWork(60_000));
  const samples = live(admin.load, onNews);
  const storage = live(admin.storage, onNews);
  const questions = live(cleanUpQuestions, onNews);
  const say = outcome();
  const observed = () => stamp(overview.data()?.observed_at);
  return (
    <Panel wide>
      <Freshness live={overview} id="overview" observed={observed} />
      <Pending live={overview} id="overview" what={t("the dashboard")} />
      {say.view("dashboard-outcome")}
      <Part
        id="now-playing"
        title={t("Playing now")}
        note={sessions.data()?.length ? String(sessions.data()!.length) : undefined}
      >
        <Pending live={sessions} id="playback" what={t("playback")} />
        <Freshness live={sessions} id="playback" />
        {sessions.data() && !sessions.data()!.length
          ? <Text style={type.meta}>{t("Nobody is playing anything.")}</Text>
          : null}
        <Playing sessions={sessions} say={say} />
      </Part>
      <Load samples={samples} />
      <If when={overview.data()}>
        {(o) => (
          <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
            <Attention needs={() => needs(o(), storage.data(), questions.data())} />
            <LibraryTotals o={o} storage={storage} />
            <Queues o={o} />
            <Metadata o={o} />
            <SonicCard sonic={sonic} />
          </View>
        )}
      </If>
      <ActiveScans running={() => overview.data()?.counts.running_scans ?? 0} />
      <RunningJobs libraries={libraries.data} />
      <Activity recent={() => overview.data()?.activity} />
    </Panel>
  );
}
