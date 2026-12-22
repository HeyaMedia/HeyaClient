// Settings › Dashboard: what the server does now. The overview and running
// jobs refresh every five seconds and active scans every second while this
// panel shows; a failed refresh keeps the last data with its time.
import { computed, signal, Text, untracked, View } from "nsh";
import { ink, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import { type Live, live } from "../../api/live";
import type { AdminLibrary, Attempt, Event, Overview, Playback } from "../../api/admin";
import type { SonicLibrary } from "../../api/types";
import {
  Badge,
  Card,
  Figure,
  Freshness,
  Meter,
  More,
  narrow,
  Notice,
  Pairs,
  Panel,
  Part,
  Pending,
  Table,
} from "./parts";
import { Resources } from "./Diagnostics";
import {
  action,
  ago,
  bytes,
  cadence,
  clock,
  count,
  jobState,
  lookupState,
  named,
  plural,
  span,
  stage,
  stamp,
  when,
} from "./format";

function Traffic(p: { o: () => Overview }) {
  const t = () => p.o().traffic;
  return (
    <Card
      id="card-traffic"
      title="HTTP traffic"
      icon="activity"
      tone={t().server_errors ? "poor" : undefined}
    >
      <Figure value={count(t().requests)} note="requests since the process started" />
      <Pairs
        rows={[
          ["Client errors", count(t().client_errors), t().client_errors ? "fair" : undefined],
          ["Server errors", count(t().server_errors), t().server_errors ? "poor" : undefined],
          ["Active transfers", count(t().active_transfers)],
          ["Transfers", count(t().transfers)],
          ["Media read", bytes(t().media_bytes_read)],
        ]}
      />
    </Card>
  );
}

function Processes(p: { o: () => Overview }) {
  const all = () => p.o().processes;
  const online = () => all().filter((x) => x.online).length;
  const roles = (x: Overview["processes"][number]) =>
    [x.http && "HTTP", x.worker && "Worker", x.cron && "Scheduler"].filter(Boolean).join(" · ") ||
    "No role";
  return (
    <Card
      id="card-processes"
      title="Processes"
      icon="server"
      tone={online() < all().length ? "fair" : undefined}
    >
      <Figure
        value={online() + " online"}
        note={all().length > online()
          ? plural(all().length - online(), "process", "processes") + " offline"
          : "heartbeat every 5 s"}
      />
      <View style={{ gap: 8 }}>
        <Each of={all()} key={(x) => x.id}>
          {(x) => (
            <View
              style={[row, { gap: 10 }]}
              accessible
              accessibilityLabel={roles(x()) + ", " + (x().online ? "online" : "offline")}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.label, { fontSize: 13, numberOfLines: 1 }]}>{roles(x())}</Text>
                <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>
                  {"v" + x().version + " · seen " + span(x().last_seen_seconds) + " ago"}
                </Text>
              </View>
              <Badge
                label={x().online ? "Online" : "Offline"}
                tone={x().online ? "good" : "poor"}
              />
            </View>
          )}
        </Each>
        {all().length ? null : <Text style={type.meta}>No process has reported a heartbeat.</Text>}
        {all().some((x) => x.online && x.worker)
          ? null
          : (
            <Text style={[type.meta, { fontSize: 12, color: ink.fair }]}>
              No worker is online. Scans and jobs wait until one starts.
            </Text>
          )}
      </View>
    </Card>
  );
}

function Database(p: { o: () => Overview }) {
  const d = () => p.o().database;
  return (
    <Card id="card-database" title="Database" icon="server">
      <Figure value={bytes(d().size_bytes)} note="on disk" />
      <Pairs
        rows={[
          ["Connections", count(d().connections) + " (" + count(d().idle) + " idle)"],
          ["PostgreSQL", d().postgres_version],
          ["Migration", String(d().migration)],
        ]}
      />
    </Card>
  );
}

function LibraryTotals(p: { o: () => Overview }) {
  const l = () => p.o().stats.library;
  return (
    <Card
      id="card-library"
      title="Library"
      icon="folder"
      tone={l().invalid_media ? "fair" : undefined}
    >
      <Figure
        value={count(l().files)}
        note={"files in " + plural(l().libraries, "library", "libraries")}
      />
      <Pairs
        rows={[
          ["Identified", count(l().identified)],
          ["Needs review", count(l().needs_review), l().needs_review ? "fair" : undefined],
          ["Not playable", count(l().invalid_media), l().invalid_media ? "fair" : undefined],
          [
            "Bad sidecar files",
            count(l().invalid_sidecars),
            l().invalid_sidecars ? "fair" : undefined,
          ],
        ]}
      />
    </Card>
  );
}

function People(p: { o: () => Overview }) {
  const c = () => p.o().counts;
  return (
    <Card
      id="card-sessions"
      title="Sessions"
      icon="users"
      tone={c().failed_scans_24h ? "fair" : undefined}
    >
      <Figure value={count(c().sessions)} note="signed in" />
      <Pairs
        rows={[
          ["Accounts", count(c().users)],
          ["Running scans", count(c().running_scans)],
          [
            "Failed scans, 24 h",
            count(c().failed_scans_24h),
            c().failed_scans_24h ? "poor" : undefined,
          ],
        ]}
      />
    </Card>
  );
}

function Queues(p: { o: () => Overview }) {
  const q = () => p.o().queues;
  const waiting = () => q().reduce((n, x) => n + x.waiting, 0);
  return (
    <Card
      id="card-queues"
      title="Background work"
      icon="queue"
      tone={q().some((x) => x.discarded) ? "fair" : undefined}
    >
      <Figure
        value={count(waiting())}
        note={"waiting · " + count(q().reduce((n, x) => n + x.running, 0)) + " running"}
      />
      <View style={{ gap: 7 }}>
        <View style={[row, { gap: 8 }]}>
          <View style={{ flex: 1 }} />
          <Text style={[type.mono, { fontSize: 9.5, width: 46, textAlign: "right" }]}>WAIT</Text>
          <Text style={[type.mono, { fontSize: 9.5, width: 30, textAlign: "right" }]}>RUN</Text>
          <Text style={[type.mono, { fontSize: 9.5, width: 30, textAlign: "right" }]}>FAIL</Text>
        </View>
        <Each of={q()} key={(x) => x.name}>
          {(x) => (
            <View
              style={[row, { gap: 8 }]}
              accessible
              accessibilityLabel={named(x().name) + ": " + x().waiting + " waiting, " +
                x().running + " running, " + x().discarded + " failed"}
            >
              <View style={[row, { flex: 1, minWidth: 0, gap: 6 }]}>
                <Text style={[type.label, { fontSize: 13, numberOfLines: 1, flexShrink: 1 }]}>
                  {named(x().name)}
                </Text>
                {x().paused ? <Badge label="Paused" tone="fair" /> : null}
              </View>
              <Text
                style={[type.time, {
                  fontSize: 12.5,
                  width: 46,
                  textAlign: "right",
                  color: x().waiting ? ink.text : ink.muted,
                }]}
              >
                {count(x().waiting)}
              </Text>
              <Text
                style={[type.time, {
                  fontSize: 12.5,
                  width: 30,
                  textAlign: "right",
                  color: x().running ? ink.accent : ink.muted,
                }]}
              >
                {count(x().running)}
              </Text>
              <Text
                style={[type.time, {
                  fontSize: 12.5,
                  width: 30,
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
    </Card>
  );
}

function Schedules(p: { o: () => Overview }) {
  const s = () => p.o().stats.schedules;
  return (
    <Card id="card-schedules" title="Schedules" icon="settings">
      <View style={{ gap: 9 }}>
        <Each of={s()} key={(x) => x.name}>
          {(x) => (
            <View style={{ gap: 3 }}>
              <View style={[row, { gap: 8 }]}>
                <Text style={[type.label, { fontSize: 13, flex: 1 }]}>{named(x().name)}</Text>
                <Badge label={jobState(x().state)[0]} tone={jobState(x().state)[1]} />
              </View>
              <Text style={[type.meta, { fontSize: 11.5 }]}>
                {(x().next_run ? "Next " + when(x().next_run) : "Paused") + " · " +
                  cadence(x().expression)}
              </Text>
            </View>
          )}
        </Each>
      </View>
    </Card>
  );
}

function Metadata(p: { o: () => Overview }) {
  const m = () => p.o().metadata;
  const configured = () =>
    p.o().processes.some((x) => x.online && x.worker && x.metadata_configured);
  const syncFailed = () => (stamp(m().last_error_at) ?? 0) > (stamp(m().last_sync_at) ?? 0);
  const syncStatus = () =>
    !configured()
      ? "No configured worker online"
      : syncFailed()
      ? "Sync needs attention"
      : !m().connected_before
      ? "Waiting for first sync"
      : "Synced";
  const counts = () =>
    Object.entries(m().lookup_counts ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([state, total]): [string, string] => [lookupState(state)[0], count(total)]);
  return (
    <Card
      id="card-metadata"
      title="Metadata sync"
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
          ["Last successful sync", m().last_sync_at ? ago(stamp(m().last_sync_at)) : "Never"],
          [
            "Last error",
            m().last_error_at ? ago(stamp(m().last_error_at)) : "None",
            syncFailed() ? "fair" : undefined,
          ],
          ["Next match retry", when(m().next_poll)],
          ...counts(),
        ]}
      />
    </Card>
  );
}

function PlaybackCard(p: { sessions: Live<Playback[]> }) {
  const list = () => p.sessions.data() ?? [];
  const by = (a: string) => list().filter((s) => s.plan.action === a).length;
  return (
    <Card
      id="card-playback"
      title="Playback"
      icon="play"
      tone={list().some((s) => s.error_code) ? "poor" : undefined}
    >
      {p.sessions.data()
        ? (
          <>
            <Figure
              value={count(list().length)}
              note={list().length === 1 ? "session" : "sessions"}
            />
            <Pairs
              rows={[
                ["Direct play", count(by("direct"))],
                ["Remux", count(by("remux"))],
                ["Audio conversion", count(by("convert_audio"))],
                ["Transcode", count(by("transcode")), by("transcode") ? "fair" : undefined],
                ["Sent", bytes(list().reduce((n, s) => n + s.delivered_bytes, 0))],
              ]}
            />
          </>
        )
        : p.sessions.error()
        ? (
          <View style={{ gap: 10, alignItems: "flex-start" }}>
            <Text style={type.meta}>{p.sessions.error()!.message}</Text>
            <Button small icon="restart" label="Retry" press={() => void p.sessions.refresh()} />
          </View>
        )
        : <Text style={type.meta}>Loading…</Text>}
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
      title="Music analysis"
      icon="equalizer"
      tone={list().some((l) => l.failed) ? "fair" : undefined}
    >
      {p.sonic.data()
        ? (
          <>
            <Figure
              value={eligible() ? Math.floor((analyzed() / eligible()) * 100) + "%" : "—"}
              note={count(analyzed()) + " of " + count(eligible()) + " tracks"}
            />
            <Pairs
              rows={[
                ...list().map((
                  l,
                ): [string, string] => [l.name, count(l.analyzed) + " / " + count(l.eligible)]),
                ["Queued", count(list().reduce((n, l) => n + l.queued, 0))],
                [
                  "Failed",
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
            <Button small icon="restart" label="Retry" press={() => void p.sonic.refresh()} />
          </View>
        )
        : <Text style={type.meta}>Loading…</Text>}
    </Card>
  );
}

function ActiveScans(p: { running: () => number }) {
  const scans: Live<Attempt[]> = live(
    () => admin.scans({ active: true }),
    // Once a second while scans run; otherwise at the overview's pace.
    () => ((untracked(scans.data)?.length ?? 0) > 0 || p.running() > 0 ? 1000 : 5000),
  );
  return (
    <Part
      id="active-scans"
      title="Active scans"
      note={scans.data()?.length ? String(scans.data()!.length) : undefined}
    >
      <Pending live={scans} id="active-scans" what="active scans" />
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
                      <Meter label={s().library + " scan in progress"} fraction={undefined} />
                      <Text style={[type.meta, { fontSize: 12 }]}>
                        {"Started " + when(s().started_at)}
                      </Text>
                    </View>
                  )}
                </Each>
              </View>
            )
            : <Text style={type.meta}>No scan is running.</Text>
        )
        : null}
      <Freshness live={scans} id="active-scans" />
    </Part>
  );
}

function RunningJobs(p: { libraries: () => AdminLibrary[] | undefined }) {
  const jobs = live(() => admin.jobs({ state: "running", limit: 50 }), () => 5000);
  const library = (
    id?: string | null,
  ) => (id ? (p.libraries()?.find((l) => l.id === id)?.name ?? "") : "");
  return (
    <Part
      id="running-jobs"
      title="Running jobs"
      note={jobs.data()?.length ? String(jobs.data()!.length) : undefined}
    >
      <Pending live={jobs} id="running-jobs" what="running jobs" />
      {jobs.data()
        ? (
          <Table
            id="running"
            rows={jobs.data()!}
            keyOf={(j) => String(j.id)}
            empty="No job is running."
            columns={[
              {
                label: "Job",
                flex: 1.6,
                text: (j) =>
                  named(j.task ?? j.kind) +
                  (library(j.library_id) ? " · " + library(j.library_id) : ""),
              },
              { label: "Queue", text: (j) => named(j.queue) },
              {
                label: "Attempt",
                flex: 0.7,
                figure: true,
                text: (j) => j.attempt + " of " + j.max_attempts,
              },
              {
                label: "Started",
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

function Activity(p: { recent: () => Event[] | undefined }) {
  const loaded = () => p.recent() !== undefined;
  // Keep every event seen while the panel shows, so pages do not leave gaps
  // when new events push older ones out of the overview's latest fifteen.
  const kept = new Map<Event["id"], Event>();
  const older = signal<Event[]>([]);
  const busy = signal(false);
  const more = signal(true);
  const error = signal("");
  const events = computed(() => {
    for (const e of p.recent() ?? []) kept.set(e.id, e);
    for (const e of older()) kept.set(e.id, e);
    return [...kept.values()].sort((a, b) => b.id.localeCompare(a.id));
  });
  async function earlier() {
    const list = untracked(events);
    if (!list.length || untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const page = await admin.activity(list[list.length - 1].id, 50);
      older.update((all) => [...all, ...page]);
      more.set(page.length === 50);
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Part id="activity" title="Recent activity" note="UTC SERVER EVENTS IN YOUR LOCAL TIME">
      <Table
        id="events"
        long
        rows={events()}
        keyOf={(e) => e.id}
        empty={loaded() ? "No activity recorded yet." : "Activity shows when the dashboard loads."}
        columns={[
          { label: "Event", flex: 1.6, text: (e) => action(e.action) },
          { label: "Subject", flex: 1.2, text: (e) => e.subject_name ?? e.subject },
          { label: "By", text: (e) => e.username ?? (e.actor_id ? "Removed account" : "Server") },
          { label: "Time", text: (e) => when(e.occurred_at) },
        ]}
      />
      {error()
        ? (
          <Notice
            tone="poor"
            text={error()}
            action={<Button small icon="restart" label="Retry" press={() => void earlier()} />}
          />
        )
        : null}
      {events().length
        ? (
          <More
            id="activity-more"
            more={more()}
            busy={busy()}
            label="Show earlier"
            press={() => void earlier()}
          />
        )
        : null}
    </Part>
  );
}

export function OverviewPanel() {
  const overview = live(admin.overview, () => 5000);
  const libraries = live(admin.libraries);
  const sessions = live(admin.playback, () => 5000);
  const sonic = live(admin.sonic, () => 15000);
  const observed = () => stamp(overview.data()?.observed_at);
  return (
    <Panel wide>
      <View style={[row, { gap: 12, flexWrap: "wrap", marginTop: -8 }]}>
        <Badge
          id="dashboard-state"
          label={overview.error()
            ? (overview.data() ? "Out of date" : "Unavailable")
            : overview.data()
            ? "Live"
            : "Loading"}
          tone={overview.error()
            ? (overview.data() ? "fair" : "poor")
            : overview.data()
            ? "good"
            : "quiet"}
        />
        <Text testID="observed-at" style={[type.mono, { fontSize: 10.5 }]}>
          {observed() ? "SERVER TIME " + clock(observed()!) : ""}
        </Text>
        <View style={{ flex: 1 }} />
        <Button
          small
          id="dashboard-refresh"
          icon="restart"
          label="Refresh"
          press={() => void overview.refresh()}
        />
      </View>
      <Freshness live={overview} id="overview" observed={observed} />
      <Pending live={overview} id="overview" what="the dashboard" />
      <If when={overview.data()}>
        {(o) => (
          <View style={[row, { flexWrap: "wrap", gap: narrow() ? 12 : 16, alignItems: "stretch" }]}>
            <Traffic o={o} />
            <Processes o={o} />
            <Database o={o} />
            <LibraryTotals o={o} />
            <People o={o} />
            <Queues o={o} />
            <Schedules o={o} />
            <Metadata o={o} />
            <PlaybackCard sessions={sessions} />
            <SonicCard sonic={sonic} />
          </View>
        )}
      </If>
      <Resources processes={() => overview.data()?.processes} />
      <ActiveScans running={() => overview.data()?.counts.running_scans ?? 0} />
      <RunningJobs libraries={libraries.data} />
      <Activity recent={() => overview.data()?.activity} />
    </Panel>
  );
}
