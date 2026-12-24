// Administration › Activity: the form for a schedule in local time, and the
// history of task runs.
import { computed, signal, untracked } from "nsh";
import { Button } from "../../components/Controls";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import type { Live } from "../../api/live";
import type { Run, Schedule } from "../../api/types";
import { Badge, Choices, Field, Freshness, More, outcome, Part, Pending, Table } from "./parts";
import { steps } from "./Engine";
import {
  cadence,
  count,
  cron,
  jobState,
  named,
  type Timing,
  timing,
  weekdays,
  when,
} from "./format";

const clockText = (t: Timing) =>
  String(t.hour).padStart(2, "0") + ":" + String(t.minute).padStart(2, "0");
/** "7:30", "07.30" or "0730" as hours and minutes. */
function readClock(text: string) {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(text.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}
const usual: Timing = { every: "day", step: 1, minute: 0, hour: 4, weekday: 1, day: 1 };

/** The form for a schedule's times. `result` reads it as a cron expression, or says what is wrong. */
export function scheduleForm(schedule: Schedule) {
  const known = timing(schedule.expression);
  const choice = signal<Timing["every"] | "cron">(known?.every ?? "cron");
  const plan = signal<Timing>(known ?? usual);
  const time = signal(clockText(known ?? usual));
  const minute = signal(String(known?.every === "hours" ? known.minute : 0));
  const day = signal(String((known ?? usual).day));
  const expression = signal(schedule.expression);
  const change = (part: Partial<Timing>) => plan.update((t) => ({ ...t, ...part }));

  /** The expression that the form describes, or what is wrong with it. */
  function result(): { cron: string } | { problem: string } {
    const every = choice();
    if (every === "cron") {
      const text = expression().trim().replace(/\s+/g, " ");
      return text.split(" ").length === 5
        ? { cron: text }
        : { problem: "Enter five fields: minute, hour, day of month, month and day of week." };
    }
    if (every === "hours") {
      const m = Number(minute());
      if (!/^\d{1,2}$/.test(minute().trim()) || m > 59) {
        return { problem: "Enter a minute from 0 to 59." };
      }
      return { cron: cron({ ...plan(), every, minute: m })! };
    }
    const at = readClock(time());
    if (!at) return { problem: "Enter a time such as 04:30." };
    const d = Number(day());
    if (every === "month" && (!Number.isInteger(d) || d < 1 || d > 28)) {
      return { problem: "Enter a day from 1 to 28, which every month has." };
    }
    const text = cron({ ...plan(), ...at, every, day: d });
    return text ? { cron: text } : {
      problem: "At this time it is another day in UTC, which the server's calendar uses. " +
        "Choose a time closer to noon.",
    };
  }
  const summary = () => {
    const r = result();
    return "cron" in r ? cadence(r.cron) : "";
  };
  const note = () =>
    (summary() ? summary() + ". " : "") +
    (choice() === "cron" || choice() === "hours"
      ? ""
      : "When the clocks change, it runs an hour earlier or later until you save it again. ");
  const view = (submit: () => void) => (
    <>
      <Choices
        id="schedule-every"
        label="Run"
        items={[
          { id: "hours", label: "Hourly" },
          { id: "day", label: "Daily" },
          { id: "week", label: "Weekly" },
          { id: "month", label: "Monthly" },
          { id: "cron", label: "Custom" },
        ]}
        value={choice()}
        choose={(id) => {
          const r = untracked(result);
          if (id === "cron" && "cron" in r) expression.set(r.cron);

          choice.set(id as Timing["every"] | "cron");
        }}
      />
      {choice() === "hours"
        ? (
          <>
            <Choices
              id="schedule-step"
              label="Once in"
              items={steps([1, 2, 3, 4, 6, 12], plan().step).map((n) => ({
                id: String(n),
                label: n === 1 ? "1 hour" : n + " hours",
              }))}
              value={String(plan().step)}
              choose={(n) => change({ step: Number(n) })}
            />
            <Field
              id="schedule-minute"
              label="At minute"
              value={minute()}
              change={(v) => minute.set(v)}
              submit={submit}
            />
          </>
        )
        : null}
      {choice() === "week"
        ? (
          <Choices
            id="schedule-weekday"
            label="On"
            items={[1, 2, 3, 4, 5, 6, 0].map((n) => ({
              id: String(n),
              label: weekdays[n].slice(0, 3),
            }))}
            value={String(plan().weekday)}
            choose={(n) => change({ weekday: Number(n) })}
          />
        )
        : null}
      {choice() === "month"
        ? (
          <Field
            id="schedule-day"
            label="On day"
            value={day()}
            change={(v) => day.set(v)}
            submit={submit}
          />
        )
        : null}
      {["day", "week", "month"].includes(choice())
        ? (
          <Field
            id="schedule-time"
            label="At, your time"
            value={time()}
            change={(v) => time.set(v)}
            placeholder="04:30"
            submit={submit}
          />
        )
        : null}
      {choice() === "cron"
        ? (
          <Field
            id="schedule-expression"
            label="Cron expression, UTC"
            value={expression()}
            change={(v) => expression.set(v)}
            submit={submit}
            hint="Five fields: minute, hour, day of month, month, day of week. “37 * * * *” runs at minute 37 of every hour."
          />
        )
        : null}
    </>
  );
  return { result, note, view };
}

/** What scheduled tasks did, newest first. */
export function RunHistory(p: { say: ReturnType<typeof outcome>; first: Live<Run[]> }) {
  const { say, first } = untracked(() => ({ ...p }));
  const older = signal<Run[]>([]);
  const more = signal(true);
  const paging = signal(false);
  const runs = computed(() => {
    const all = new Map<number, Run>();
    for (const r of older()) all.set(r.job_id, r);
    for (const r of first.data() ?? []) all.set(r.job_id, r);
    return [...all.values()].sort((a, b) => b.job_id - a.job_id);
  });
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
  return (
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
  );
}
