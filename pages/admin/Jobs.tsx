// Administration › Activity › Jobs: jobs by queue, kind and state, with cancel
// and retry. After an action the list reads the job back and reports its final
// state.
import { computed, signal, Text, untracked, View } from "nsh";
import { ink, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { current, pushView, selectView } from "../../store";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import { type Live, live } from "../../api/live";
import type { Job, QueueStatus } from "../../api/types";
import { Badge, confirmation, Freshness, More, outcome, Part, Pending, Pick, Table } from "./parts";
import {
  ago,
  count,
  jobFinal,
  jobState,
  jobStateNames,
  named,
  plural,
  problem,
  queueName,
  stamp,
  when,
} from "./format";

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
  const older = signal<Job[]>([]);
  const read = signal<Record<number, Job>>({});
  /** Whether the last page of older jobs was full. Unset until one is read. */
  const rest = signal<boolean | undefined>(undefined);
  const more = () => rest() ?? (first.data()?.length ?? 0) >= 50;
  const paging = signal(false);
  const working = signal(0);
  const filter = () => ({
    queue: untracked(queue) || undefined,
    state: untracked(state) || undefined,
    kind: untracked(kind) || undefined,
  });
  const first = live(
    () => admin.jobs({ ...filter(), limit: 50 }),
    () => 5000,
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
  const rows = computed(() => {
    const all = new Map<number, Job>();
    for (const j of older()) all.set(j.id, j);
    for (const j of Object.values(read())) if (all.has(j.id)) all.set(j.id, j);
    for (const j of first.data() ?? []) all.set(j.id, j);
    return [...all.values()].sort((a, b) => b.id - a.id);
  });
  const libraryName = (
    id?: string | null,
  ) => (id ? (libraries.data()?.find((l) => l.id === id)?.name ?? "") : "");
  const title = (j: Job) =>
    named(j.task ?? j.kind) + (libraryName(j.library_id) ? " · " + libraryName(j.library_id) : "");
  async function earlier() {
    const list = untracked(rows);
    if (!list.length) return;
    paging.set(true);
    try {
      const page = await admin.jobs({ ...filter(), before: list[list.length - 1].id, limit: 50 });
      older.update((all) => [...all, ...page]);
      rest.set(page.length === 50);
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      paging.set(false);
    }
  }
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
            ? "Job " + j.id + " is cancelled."
            : jobFinal(now)
            ? "Job " + j.id + " ended as " + jobState(now)[0].toLowerCase() +
              " before the cancellation arrived."
            : "Cancellation requested. Job " + j.id + " is still " +
              jobState(now)[0].toLowerCase() + "; it stops at its next check.",
          now === "cancelled" ? "good" : "fair",
        );
      } else say.say("Job " + j.id + " is queued again (" + jobState(now)[0].toLowerCase() + ").");
    } catch (e) {
      say.say(describe(e), "poor");
      await settle(j.id).catch(() => undefined);
    } finally {
      working.set(0);
      void first.refresh();
    }
  }
  const inQueue = () => queue() ? " of " + queueName(queue()).toLowerCase() : "";
  const held = (states: ("discarded" | "completed" | "cancelled")[]) =>
    (queues.data() ?? []).filter((q) => !queue() || q.name === queue())
      .reduce((n, q) => n + states.reduce((sum, s) => sum + q[s], 0), 0);
  async function bulk(work: () => Promise<string>) {
    working.set(-1);
    try {
      say.say(await work());
      older.set([]);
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
      return "Queued " + plural(r.retried, "failed job") + " again." +
        (r.skipped
          ? " Left out " + plural(r.skipped, "job") +
            " that run on a schedule or are queued already."
          : "");
    });
  const clearFinished = () =>
    confirm.ask({
      title: "Clear finished jobs",
      text: "Remove the records of all completed, cancelled and failed jobs" + inQueue() +
        "? Failed jobs cannot be retried after this. Waiting and running jobs stay.",
      action: "Clear finished jobs",
      run: () =>
        bulk(async () => {
          const r = await admin.removeFinishedJobs(untracked(queue) || undefined);
          return "Removed " + plural(r.removed, "finished job") + ".";
        }),
    });
  const canRetry = (j: Job) =>
    j.kind !== "maintenance" && ["discarded", "cancelled", "retryable"].includes(j.state);
  const filtered = () => !!(queue() || (state() && !failed) || kind());
  return (
    <>
      <Part
        id="jobs"
        title={failed ? "Failed jobs" : "Jobs"}
        note={rows().length ? count(rows().length) + (more() ? "+" : "") : undefined}
        extra={
          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
            {held(["discarded"])
              ? (
                <Button
                  small
                  id="jobs-retry-failed"
                  icon="restart"
                  label={"Retry " + count(held(["discarded"])) + " failed"}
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
                  label="Clear finished…"
                  disabled={!!working()}
                  press={clearFinished}
                />
              )
              : null}
            <Button
              small
              id="jobs-refresh"
              label="Refresh"
              press={() => void first.refresh()}
            />
          </View>
        }
      >
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          <Pick
            id="job-queue"
            label="Work"
            value={queue()}
            items={[
              { id: "", label: "All" },
              ...(queues.data() ?? []).map((q) => ({ id: q.name, label: queueName(q.name) })),
            ]}
            choose={(v) => selectView("job-queue", v, "", "job-queue")}
          />
          {failed ? null : (
            <Pick
              id="job-state"
              label="State"
              value={state()}
              items={[
                { id: "", label: "Any" },
                ...jobStateNames.map((s) => ({ id: s, label: jobState(s)[0] })),
              ]}
              choose={(v) => selectView("job-state", v, "", "job-state")}
            />
          )}
          <Pick
            id="job-kind"
            label="Kind"
            value={kind()}
            items={[
              { id: "", label: "Any" },
              ...kinds().map((k) => ({ id: k, label: named(k) })),
            ]}
            choose={(v) => selectView("job-kind", v, "", "job-kind")}
          />
        </View>
        <Pending live={first} id="jobs" what="jobs" />
        <Freshness live={first} id="jobs" />
        {first.data()
          ? (
            <Table
              id="job-table"
              long
              rows={rows()}
              keyOf={(j) => String(j.id)}
              empty={failed && !filtered() ? "No job failed." : "No jobs match these filters."}
              emptyAction={filtered()
                ? (
                  <Button
                    small
                    id="jobs-clear-filters"
                    label="Clear filters"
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
                  label: "Job",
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
                            {j.reason.replace(/^\w+ failed: /, "")}
                          </Text>
                        )
                        : null}
                      {j.marker_processed != null
                        ? (
                          <Text style={type.meta}>
                            {count(j.marker_processed) + " checked · " + count(j.marker_reused) +
                              " reused · " +
                              count(j.marker_detected) + " markers · " + count(j.marker_failed) +
                              " failed"}
                          </Text>
                        )
                        : null}
                    </View>
                  ),
                },
                { label: "ID", flex: 0.5, figure: true, text: (j) => "#" + j.id },
                { label: "Work", flex: 0.9, text: (j) => queueName(j.queue) },
                {
                  label: "State",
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
                  label: "Attempt",
                  flex: 0.6,
                  figure: true,
                  text: (j) => j.attempt + "/" + j.max_attempts,
                },
                { label: "Created", flex: 0.9, text: (j) => when(j.created_at) },
                {
                  label: "Ended",
                  flex: 1,
                  text: (j) =>
                    j.finalized_at
                      ? when(j.finalized_at) + (j.error_code ? " · " + problem(j.error_code) : "")
                      : j.attempted_at
                      ? "Started " + ago(stamp(j.attempted_at))
                      : "Due " + when(j.scheduled_at),
                },
              ]}
              actions={(j) => (
                <View style={[row, { gap: 8 }]}>
                  {!jobFinal(j.state)
                    ? (
                      <Button
                        small
                        id={"cancel-job-" + j.id}
                        label={working() === j.id ? "…" : "Cancel"}
                        about={"job " + j.id}
                        disabled={!!working()}
                        press={() =>
                          confirm.ask({
                            title: "Cancel job " + j.id,
                            text: "Cancel job " + j.id + " (" + title(j) + ")? " +
                              (j.state === "running"
                                ? "It is running, so it stops at its next check."
                                : "It will not start."),
                            action: "Cancel job",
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
                        label={working() === j.id ? "…" : "Retry"}
                        about={"job " + j.id}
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
        {rows().length
          ? (
            <More
              id="jobs-more"
              more={more()}
              busy={paging()}
              label="Show older"
              press={() => void earlier()}
            />
          )
          : null}
        <Text style={[type.meta, { fontSize: 12, color: ink.muted }]}>
          Maintenance jobs do not retry. Use Run now in Activity to repeat one.
        </Text>
      </Part>
      {confirm.view()}
    </>
  );
}
