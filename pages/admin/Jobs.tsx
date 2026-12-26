// Administration › Activity › Jobs: jobs by queue, kind and state, with cancel
// and retry. After an action the list reads the job back and reports its final
// state.
import { computed, signal, Text, untracked, View } from "nsh";
import { inside, plural, sentences, t } from "../../i18n";
import { failure } from "../../i18n/say";
import { ink, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { current, pushView, selectView } from "../../store";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import { type Live, live, whileWork } from "../../api/live";
import type { Job, QueueStatus } from "../../api/types";
import {
  Badge,
  confirmation,
  Freshness,
  More,
  Notice,
  outcome,
  Part,
  Pending,
  Pick,
  Table,
} from "./parts";
import {
  ago,
  count,
  jobFinal,
  jobState,
  jobStateNames,
  named,
  problem,
  queueName,
  stamp,
  when,
} from "./format";
import { olderPages } from "./older";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Queues that keep the server's processor or graphics busy for hours. */
export const heavy = ["artwork", "audio_preparation", "video_preparation", "markers", "sonic"];

/** Single jobs, by queue, state and kind. With `failed`, only jobs that gave up. */
export function JobList(
  p: { say: ReturnType<typeof outcome>; queues: Live<QueueStatus[]>; failed?: boolean },
) {
  const { say, queues, failed } = untracked(() => ({ ...p }));
  const confirm = confirmation();
  const page = untracked(current);
  const queue = () => page.views?.["job-queue"] ?? "";
  const state = () => failed ? "discarded" : page.views?.["job-state"] ?? "";
  const kind = () => page.views?.["job-kind"] ?? "";
  const read = signal<Record<number, Job>>({});
  const working = signal(0);
  const filter = () => ({
    queue: untracked(queue) || undefined,
    state: untracked(state) || undefined,
    kind: untracked(kind) || undefined,
  });
  const first = live(
    () => admin.jobs({ ...filter(), limit: 50 }),
    whileWork(5000),
    () => "jobs " + JSON.stringify(filter()),
  );
  const libraries = live(admin.libraries);
  const kinds = computed(
    () => [
      ...new Set([
        "library_scan",
        "sonic_analysis",
        "detect_markers",
        "maintenance",
        "probe",
        ...(first.data() ?? []).map((j) => j.kind),
      ]),
    ],
  );
  const older = olderPages<Job>({
    size: 50,
    read: (last) => admin.jobs({ ...filter(), before: last.id, limit: 50 }),
    shown: () => rows(),
    begins: () => (first.data()?.length ?? 0) >= 50,
  });
  const rows = computed(() => {
    const all = new Map<number, Job>();
    for (const j of older.rows()) all.set(j.id, j);
    for (const j of Object.values(read())) if (all.has(j.id)) all.set(j.id, j);
    for (const j of first.data() ?? []) all.set(j.id, j);
    return [...all.values()].sort((a, b) => b.id - a.id);
  });
  const libraryName = (
    id?: string | null,
  ) => (id ? (libraries.data()?.find((l) => l.id === id)?.name ?? "") : "");
  const title = (j: Job) =>
    named(j.task ?? j.kind) + (libraryName(j.library_id) ? " · " + libraryName(j.library_id) : "");
  /** Reads a job until it reaches a final state, or for about ten seconds. */
  async function settle(id: number) {
    let job: Job | undefined;
    for (let i = 0; i < 20; i++) {
      job = await admin.job(id);
      if (job) read.update((all) => ({ ...all, [id]: job! }));
      if (!job || jobFinal(job.state) || (job.state !== "running" && i > 0)) break;
      await pause(500);
    }
    return job;
  }
  async function act(j: Job, action: "cancel" | "retry") {
    working.set(j.id);
    say.clear();
    try {
      const delivery = await admin.jobAction(j.id, action);
      const job = await settle(j.id);
      const now = job?.state ?? delivery.state;
      if (action === "cancel") {
        say.say(
          now === "cancelled"
            ? t("Job {id} is cancelled.", { id: j.id })
            : jobFinal(now)
            ? t("Job {id} ended as {now} before the cancellation arrived.", {
              id: j.id,
              now: inside(jobState(now)[0]),
            })
            : t("Cancellation requested. Job {id} is still {now}; it stops at its next check.", {
              id: j.id,
              now: inside(jobState(now)[0]),
            }),
          now === "cancelled" ? "good" : "fair",
        );
      } else {say.say(
          t("Job {id} runs again ({now}).", { id: j.id, now: inside(jobState(now)[0]) }),
        );}
    } catch (e) {
      say.say(describe(e), "poor");
      await settle(j.id).catch(() => undefined);
    } finally {
      working.set(0);
      void first.refresh();
    }
  }
  const queueWords = () => inside(queueName(queue()));
  const held = (states: ("discarded" | "completed" | "cancelled")[]) =>
    (queues.data() ?? []).filter((q) => !queue() || q.name === queue())
      .reduce((n, q) => n + states.reduce((sum, s) => sum + q[s], 0), 0);
  async function bulk(work: () => Promise<string>) {
    working.set(-1);
    try {
      say.say(await work());
      older.reset();
      read.set({});
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      working.set(0);
      void first.refresh();
      void queues.refresh();
    }
  }
  const retryFailed = () =>
    bulk(async () => {
      const r = await admin.retryFailedJobs(untracked(queue) || undefined);
      return sentences(
        plural(r.retried, "{n} failed job runs again soon.", "{n} failed jobs run again soon."),
        r.skipped
          ? plural(
            r.skipped,
            "{n} job was skipped, because it runs by itself or is waiting already.",
            "{n} jobs were skipped, because they run by themselves or are waiting already.",
          )
          : "",
      );
    });
  const clearFinished = () =>
    confirm.ask({
      title: t("Clear finished jobs"),
      text: sentences(
        queue()
          ? t("Remove the records of all completed, cancelled and failed jobs of {queue}?", {
            queue: queueWords(),
          })
          : t("Remove the records of all completed, cancelled and failed jobs?"),
        t("Failed jobs cannot be retried after this. Waiting and running jobs stay."),
      ),
      action: t("Clear finished jobs"),
      run: () =>
        bulk(async () => {
          const r = await admin.removeFinishedJobs(untracked(queue) || undefined);
          return plural(r.removed, "Removed {n} finished job.", "Removed {n} finished jobs.");
        }),
    });
  const canRetry = (j: Job) =>
    j.kind !== "maintenance" && ["discarded", "cancelled", "retryable"].includes(j.state);
  const filtered = () => !!(queue() || (state() && !failed) || kind());
  return (
    <>
      <Part
        id="jobs"
        title={failed ? t("Failed jobs") : t("Jobs")}
        note={rows().length ? count(rows().length) + (older.more() ? "+" : "") : undefined}
        extra={
          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
            {held(["discarded"])
              ? (
                <Button
                  small
                  id="jobs-retry-failed"
                  icon="restart"
                  label={plural(held(["discarded"]), "Retry {n} failed", "Retry {n} failed")}
                  disabled={!!working()}
                  press={() => void retryFailed()}
                />
              )
              : null}
            {held(["completed", "cancelled", "discarded"])
              ? (
                <Button
                  small
                  id="jobs-clear-finished"
                  label={t("Clear finished…")}
                  disabled={!!working()}
                  press={clearFinished}
                />
              )
              : null}
            <Button
              small
              id="jobs-refresh"
              label={t("Refresh")}
              press={() => void first.refresh()}
            />
          </View>
        }
      >
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          <Pick
            id="job-queue"
            label={t("Work")}
            value={queue()}
            items={[
              { id: "", label: t("All") },
              ...(queues.data() ?? []).map((q) => ({ id: q.name, label: queueName(q.name) })),
            ]}
            choose={(v) => selectView("job-queue", v, "", "job-queue")}
          />
          {failed ? null : (
            <Pick
              id="job-state"
              label={t("State")}
              value={state()}
              items={[
                { id: "", label: t("Any") },
                ...jobStateNames.map((s) => ({ id: s, label: jobState(s)[0] })),
              ]}
              choose={(v) => selectView("job-state", v, "", "job-state")}
            />
          )}
          <Pick
            id="job-kind"
            label={t("Kind")}
            value={kind()}
            items={[
              { id: "", label: t("Any") },
              ...kinds().map((k) => ({ id: k, label: named(k) })),
            ]}
            choose={(v) => selectView("job-kind", v, "", "job-kind")}
          />
        </View>
        <Pending live={first} id="jobs" what={t("jobs")} />
        <Freshness live={first} id="jobs" />
        {first.data()
          ? (
            <Table
              id="job-table"
              long
              rows={rows()}
              keyOf={(j) => String(j.id)}
              empty={failed && !filtered()
                ? t("No job failed.")
                : t("No jobs match these filters.")}
              emptyAction={filtered()
                ? (
                  <Button
                    small
                    id="jobs-clear-filters"
                    label={t("Clear filters")}
                    press={() =>
                      pushView(page, {
                        views: {
                          ...page.views,
                          "job-queue": "",
                          "job-state": "",
                          "job-kind": "",
                        },
                      }, "job-queue")}
                  />
                )
                : undefined}
              actionsWidth={140}
              columns={[
                {
                  label: t("Job"),
                  flex: 1.6,
                  cell: (j) => (
                    <View style={{ gap: 4 }}>
                      <Text style={[type.title, { fontSize: 14 }]}>{title(j)}</Text>
                      {j.about
                        ? <Text style={[type.meta, { numberOfLines: 2 }]}>{j.about}</Text>
                        : null}
                      {j.reason
                        ? (
                          <Text style={[type.meta, { color: ink.poor, numberOfLines: 3 }]}>
                            {(j.reason_code && failure(j.reason_code)) ||
                              j.reason.replace(/^\w+ failed: /, "")}
                          </Text>
                        )
                        : null}
                      {j.marker_processed != null
                        ? (
                          <Text style={type.meta}>
                            {j.marker_online == null
                              ? plural(
                                j.marker_processed,
                                "{n} checked · {markerReused} reused · {markerDetected} made here · {markerFailed} failed",
                                "{n} checked · {markerReused} reused · {markerDetected} made here · {markerFailed} failed",
                                {
                                  markerReused: count(j.marker_reused),
                                  markerDetected: count(j.marker_detected),
                                  markerFailed: count(j.marker_failed),
                                },
                              )
                              : plural(
                                j.marker_processed,
                                "{n} checked · {markerReused} reused · {markerDetected} made here · {markerOnline} from services · {markerFailed} failed",
                                "{n} checked · {markerReused} reused · {markerDetected} made here · {markerOnline} from services · {markerFailed} failed",
                                {
                                  markerReused: count(j.marker_reused),
                                  markerDetected: count(j.marker_detected),
                                  markerOnline: count(j.marker_online),
                                  markerFailed: count(j.marker_failed),
                                },
                              )}
                          </Text>
                        )
                        : null}
                    </View>
                  ),
                },
                { label: "ID", flex: 0.5, figure: true, text: (j) => "#" + j.id },
                { label: t("Work"), flex: 0.9, text: (j) => queueName(j.queue) },
                {
                  label: t("State"),
                  flex: 1,
                  cell: (j) => (
                    <Badge
                      id={"job-state-" + j.id}
                      label={jobState(j.state)[0]}
                      tone={jobState(j.state)[1]}
                    />
                  ),
                },
                {
                  label: t("Attempt"),
                  flex: 0.6,
                  figure: true,
                  text: (j) => j.attempt + "/" + j.max_attempts,
                },
                { label: t("Created"), flex: 0.9, text: (j) => when(j.created_at) },
                {
                  label: t("Ended"),
                  flex: 1,
                  text: (j) =>
                    j.finalized_at
                      ? when(j.finalized_at) + (j.error_code ? " · " + problem(j.error_code) : "")
                      : j.attempted_at
                      ? t("Started {attemptedAt}", { attemptedAt: ago(stamp(j.attempted_at)) })
                      : t("Due {scheduledAt}", { scheduledAt: when(j.scheduled_at) }),
                },
              ]}
              actions={(j) => (
                <View style={[row, { gap: 8 }]}>
                  {!jobFinal(j.state)
                    ? (
                      <Button
                        small
                        id={"cancel-job-" + j.id}
                        label={working() === j.id ? "…" : t("Cancel")}
                        about={t("job {id}", { id: j.id })}
                        disabled={!!working()}
                        press={() =>
                          confirm.ask({
                            title: t("Cancel job {id}", { id: j.id }),
                            text: j.state === "running"
                              ? t(
                                "Cancel job {id} ({title})? It is running, so it stops at its next check.",
                                { id: j.id, title: title(j) },
                              )
                              : t("Cancel job {id} ({title})? It will not start.", {
                                id: j.id,
                                title: title(j),
                              }),
                            action: t("Cancel job"),
                            run: () => act(j, "cancel"),
                          })}
                      />
                    )
                    : null}
                  {canRetry(j)
                    ? (
                      <Button
                        small
                        id={"retry-job-" + j.id}
                        icon="restart"
                        label={working() === j.id ? "…" : t("Retry")}
                        about={t("job {id}", { id: j.id })}
                        disabled={!!working()}
                        press={() => void act(j, "retry")}
                      />
                    )
                    : null}
                </View>
              )}
            />
          )
          : null}
        {older.error() ? <Notice tone="poor" text={older.error()} /> : null}
        {rows().length
          ? (
            <More
              id="jobs-more"
              more={older.more()}
              busy={older.busy()}
              label={t("Show older")}
              press={() => void older.load()}
            />
          )
          : null}
        <Text style={[type.meta, { fontSize: 12, color: ink.muted }]}>
          {t("Maintenance jobs do not retry. Use Run now in Activity to repeat one.")}
        </Text>
      </Part>
      {confirm.view()}
    </>
  );
}
