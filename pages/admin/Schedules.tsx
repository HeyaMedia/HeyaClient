// Administration › Schedules: UTC task schedules with pause, resume, a new
// cron expression and a single run, and the history of task runs.
import { computed, signal, Text, untracked, View } from "nsh";
import { ink, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import { describe, failure } from "../../api/client";
import { live } from "../../api/live";
import type { Run, Schedule } from "../../api/types";
import {
  Badge,
  confirmation,
  Field,
  Freshness,
  More,
  Notice,
  outcome,
  Panel,
  Part,
  Pending,
  Table,
} from "./parts";
import { cadence, count, jobState, named, when } from "./format";

const enabled = (s: Schedule) => s.enabled;

function EditSchedule(p: { schedule: Schedule; close: () => void; saved: (text: string) => void }) {
  const expression = signal(p.schedule.expression);
  const busy = signal(false);
  const error = signal("");
  async function save() {
    const text = untracked(expression).trim().replace(/\s+/g, " ");
    if (text.split(" ").length !== 5) {
      return error.set("Enter five fields: minute, hour, day of month, month and day of week.");
    }
    busy.set(true);
    error.set("");
    try {
      await admin.setSchedule(p.schedule.name, undefined, text);
      p.saved(
        "Saved the " + named(p.schedule.name).toLowerCase() + " schedule for “" + text + "” UTC.",
      );
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(
        f.kind === "invalid"
          ? "The server did not accept this expression (HTTP 400). Use five cron fields, such as 37 * * * *."
          : f.message,
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={"Edit " + named(p.schedule.name)}
      title={named(p.schedule.name)}
      eyebrow="Schedule"
      closeId="close-schedule"
      close={p.close}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="schedule-expression"
          label="Cron expression, UTC"
          value={expression()}
          change={(v) => expression.set(v)}
          submit={() => void save()}
          hint={cadence(expression()) !== expression().trim()
            ? cadence(expression()) + "."
            : "Five fields: minute, hour, day of month, month, day of week. “37 * * * *” runs at minute 37 of every hour."}
        />
        <Text style={type.meta}>
          {enabled(p.schedule)
            ? "The schedule stays on. The next run moves to the new time."
            : "The schedule stays paused. Resume it to run at the new time."}
        </Text>
        {error() ? <Notice id="schedule-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="schedule-save"
            primary
            label={busy() ? "Saving…" : "Save"}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

export function SchedulesPanel() {
  const say = outcome();
  const confirm = confirmation();
  const schedules = live(admin.schedules, () => 10000);
  const first = live(() => admin.runs(undefined, 50), () => 10000);
  const older = signal<Run[]>([]);
  const more = signal(true);
  const paging = signal(false);
  const busy = signal("");
  const editing = signal<Schedule | null>(null);
  const runs = computed(() => {
    const all = new Map<number, Run>();
    for (const r of older()) all.set(r.job_id, r);
    for (const r of first.data() ?? []) all.set(r.job_id, r);
    return [...all.values()].sort((a, b) => b.job_id - a.job_id);
  });
  async function change(s: Schedule, on: boolean) {
    busy.set(s.name);
    try {
      await admin.setSchedule(s.name, on);
      say.say(
        on
          ? named(s.name) + " runs on schedule again."
          : named(s.name) + " is paused. Queued work can finish.",
      );
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      busy.set("");
      await schedules.refresh();
    }
  }
  async function run(s: Schedule) {
    busy.set(s.name);
    try {
      const d = await admin.runSchedule(s.name);
      say.say(
        named(s.name) + " is queued as job " + d.job_id +
          ". Its next scheduled run stays the same.",
      );
    } catch (e) {
      say.say(describe(e), failure(e).kind === "conflict" ? "fair" : "poor");
    } finally {
      busy.set("");
      void schedules.refresh();
      void first.refresh();
    }
  }
  async function earlier() {
    const list = untracked(runs);
    if (!list.length) return;
    paging.set(true);
    try {
      const page = await admin.runs(list[list.length - 1].job_id, 50);
      older.update((all) => [...all, ...page]);
      more.set(page.length === 50);
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      paging.set(false);
    }
  }
  const totals = () => {
    const list = schedules.data() ?? [];
    const runList = runs();
    return [
      { label: "Active schedules", value: count(list.filter((s) => s.enabled).length) },
      { label: "Paused", value: count(list.filter((s) => !s.enabled).length) },
      { label: "Recent runs", value: count(runList.length) },
      {
        label: "Failed runs",
        value: count(runList.filter((r) => ["discarded", "failed"].includes(r.state)).length),
        color: runList.some((r) => ["discarded", "failed"].includes(r.state))
          ? ink.poor
          : undefined,
      },
    ];
  };
  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger cells={totals()} />
      </View>
      <Panel wide>
        {say.view("schedules-outcome")}
        <Part id="schedules" title="Schedules" note="TIMES IN UTC">
          <Pending live={schedules} id="schedules" what="schedules" />
          <Freshness live={schedules} id="schedules" />
          {schedules.data()
            ? (
              <Table
                id="schedule-table"
                rows={schedules.data()!}
                keyOf={(s) => s.name}
                empty="The server has no schedules."
                actionsWidth={276}
                columns={[
                  {
                    label: "Task",
                    flex: 1.1,
                    cell: (s) => (
                      <View style={{ gap: 4 }}>
                        <Text style={[type.title, { fontSize: 14 }]}>{named(s.name)}</Text>
                        <Badge
                          id={"schedule-state-" + s.name}
                          label={enabled(s) ? "On" : "Paused"}
                          tone={enabled(s) ? "good" : "quiet"}
                        />
                      </View>
                    ),
                  },
                  {
                    label: "Runs",
                    flex: 1.1,
                    cell: (s) => (
                      <View style={{ gap: 3 }}>
                        <Text style={[type.label, { fontSize: 13.5, fontWeight: 520 }]}>
                          {cadence(s.expression)}
                        </Text>
                        <Text style={[type.mono, { fontSize: 10.5, letterSpacing: 0.6 }]}>
                          {s.expression}
                        </Text>
                      </View>
                    ),
                  },
                  {
                    label: "Next run",
                    flex: 1,
                    text: (s) => (s.next_run ? when(s.next_run) : "Paused"),
                  },
                  {
                    label: "Last run",
                    flex: 1,
                    text: (s) => (s.last_run ? when(s.last_run) : "Never"),
                  },
                  {
                    label: "Last result",
                    flex: 1,
                    cell: (s) => (
                      <Badge
                        label={jobState(s.state)[0] +
                          (s.affected != null ? " · " + count(s.affected) : "")}
                        tone={jobState(s.state)[1]}
                      />
                    ),
                  },
                ]}
                actions={(s) => (
                  <View style={[row, { gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }]}>
                    <Button
                      small
                      id={"run-" + s.name}
                      icon="play"
                      label="Run now"
                      disabled={!!busy()}
                      press={() =>
                        void run(s)}
                    />
                    <Button
                      small
                      id={"edit-schedule-" + s.name}
                      label="Edit"
                      disabled={!!busy()}
                      press={() => editing.set(s)}
                    />
                    <Button
                      small
                      id={(enabled(s) ? "pause-schedule-" : "resume-schedule-") + s.name}
                      label={enabled(s) ? "Pause" : "Resume"}
                      disabled={!!busy()}
                      press={() =>
                        enabled(s)
                          ? confirm.ask({
                            title: "Pause " + named(s.name).toLowerCase(),
                            text: "Stop automatic runs of " + named(s.name).toLowerCase() +
                              " until you resume it? Queued work can finish, and Run now still works.",
                            action: "Pause schedule",
                            run: () => change(s, false),
                          })
                          : void change(s, true)}
                    />
                  </View>
                )}
              />
            )
            : null}
          <Text style={[type.meta, { fontSize: 12 }]}>
            Only libraries with Scheduled scans on take part in the library scan schedule. A
            scheduled library scan queues one scan job per library.
          </Text>
        </Part>
        <Part
          id="runs"
          title="Run history"
          extra={
            <Button
              small
              id="runs-refresh"
              icon="restart"
              label="Refresh"
              press={() => void first.refresh()}
            />
          }
        >
          <Pending live={first} id="runs" what="run history" />
          <Freshness live={first} id="runs" />
          {first.data()
            ? (
              <Table
                id="run-table"
                long
                rows={runs()}
                keyOf={(r) => String(r.job_id)}
                empty="No task has run yet. Use Run now on a schedule above to start one."
                columns={[
                  { label: "Task", flex: 1.1, text: (r) => named(r.name) },
                  {
                    label: "Result",
                    flex: 1,
                    cell: (r) => <Badge label={jobState(r.state)[0]} tone={jobState(r.state)[1]} />,
                  },
                  { label: "Queued", flex: 1, text: (r) => when(r.queued_at) },
                  { label: "Finished", flex: 1, text: (r) => when(r.finished_at) },
                  {
                    label: "Changed",
                    flex: 0.7,
                    figure: true,
                    text: (r) => (r.affected != null ? count(r.affected) : "—"),
                  },
                  { label: "Job", flex: 0.6, figure: true, text: (r) => "#" + r.job_id },
                ]}
              />
            )
            : null}
          {runs().length
            ? (
              <More
                id="runs-more"
                more={more()}
                busy={paging()}
                label="Show older"
                press={() => void earlier()}
              />
            )
            : null}
        </Part>
        {editing()
          ? (
            <EditSchedule
              schedule={editing()!}
              close={() => editing.set(null)}
              saved={(text) => {
                say.say(text);
                void schedules.refresh();
              }}
            />
          )
          : null}
        {confirm.view()}
      </Panel>
    </View>
  );
}
