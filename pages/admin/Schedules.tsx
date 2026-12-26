// Administration › Activity: the form for a schedule in local time, and the
// history of task runs.
import { computed, signal, untracked } from "nsh";
import { plural, sentences, t, tx } from "../../i18n";
import { shortWeekday } from "../../i18n/dates";
import { Button } from "../../components/Controls";
import * as admin from "../../api/admin";
import type { Live } from "../../api/live";
import type { Run, Schedule } from "../../api/types";
import { Badge, Choices, Field, Freshness, More, Notice, Part, Pending, Table } from "./parts";
import { steps } from "./changes";
import { cadence, count, cron, jobState, named, type Timing, timing, when } from "./format";
import { olderPages } from "./older";

const clockText = (item: Timing) =>
  String(item.hour).padStart(2, "0") + ":" + String(item.minute).padStart(2, "0");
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
  const change = (part: Partial<Timing>) => plan.update((item) => ({ ...item, ...part }));

  /** The expression that the form describes, or what is wrong with it. */
  function result(): { cron: string } | { problem: string } {
    const every = choice();
    if (every === "cron") {
      const text = expression().trim().replace(/\s+/g, " ");
      return text.split(" ").length === 5
        ? { cron: text }
        : { problem: t("Enter five fields: minute, hour, day of month, month and day of week.") };
    }
    if (every === "hours") {
      const m = Number(minute());
      if (!/^\d{1,2}$/.test(minute().trim()) || m > 59) {
        return { problem: t("Enter a minute from 0 to 59.") };
      }
      return { cron: cron({ ...plan(), every, minute: m })! };
    }
    const at = readClock(time());
    if (!at) return { problem: t("Enter a time such as 04:30.") };
    const d = Number(day());
    if (every === "month" && (!Number.isInteger(d) || d < 1 || d > 28)) {
      return { problem: t("Enter a day from 1 to 28, which every month has.") };
    }
    const text = cron({ ...plan(), ...at, every, day: d });
    return text ? { cron: text } : {
      problem: t(
        "At this time it is another day in UTC, which the server's calendar uses. Choose a time closer to noon.",
      ),
    };
  }
  const summary = () => {
    const r = result();
    return "cron" in r ? cadence(r.cron) : "";
  };
  const note = () =>
    sentences(
      summary() ? t("{summary}.", { summary: summary() }) : "",
      choice() === "cron" || choice() === "hours"
        ? ""
        : t("When the clocks change, it runs an hour earlier or later until you save it again."),
    );
  const view = (submit: () => void) => (
    <>
      <Choices
        id="schedule-every"
        label={tx("how often a task runs", "Run")}
        items={[
          { id: "hours", label: t("Hourly") },
          { id: "day", label: t("Daily") },
          { id: "week", label: t("Weekly") },
          { id: "month", label: t("Monthly") },
          { id: "cron", label: t("Custom") },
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
              label={t("Once in")}
              items={steps([1, 2, 3, 4, 6, 12], plan().step).map((n) => ({
                id: String(n),
                label: plural(n, "{n} hour", "{n} hours"),
              }))}
              value={String(plan().step)}
              choose={(n) => change({ step: Number(n) })}
            />
            <Field
              id="schedule-minute"
              label={t("At minute")}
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
            label={tx("before the days of the week", "On")}
            items={[1, 2, 3, 4, 5, 6, 0].map((n) => ({
              id: String(n),
              label: shortWeekday(n),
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
            label={t("On day")}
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
            label={t("At, your time")}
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
            label={t("Cron expression, UTC")}
            value={expression()}
            change={(v) => expression.set(v)}
            submit={submit}
            hint={t(
              "Five fields: minute, hour, day of month, month, day of week. “37 * * * *” runs at minute 37 of every hour.",
            )}
          />
        )
        : null}
    </>
  );
  return { result, note, view };
}

/** What scheduled tasks did, newest first. */
export function RunHistory(p: { first: Live<Run[]> }) {
  const first = untracked(() => p.first);
  const older = olderPages<Run>({
    size: 50,
    read: (last) => admin.runs(last.job_id, 50),
    shown: () => runs(),
    begins: () => (first.data()?.length ?? 0) >= 50,
  });
  const runs = computed(() => {
    const all = new Map<number, Run>();
    for (const r of older.rows()) all.set(r.job_id, r);
    for (const r of first.data() ?? []) all.set(r.job_id, r);
    return [...all.values()].sort((a, b) => b.job_id - a.job_id);
  });
  return (
    <Part
      id="runs"
      title={t("Run history")}
      extra={
        <Button
          small
          id="runs-refresh"
          icon="restart"
          label={t("Refresh")}
          press={() => void first.refresh()}
        />
      }
    >
      <Pending live={first} id="runs" what={t("run history")} />
      <Freshness live={first} id="runs" />
      {first.data()
        ? (
          <Table
            id="run-table"
            long
            rows={runs()}
            keyOf={(r) => String(r.job_id)}
            empty={t("No task has run yet. Use Run now on a schedule above to start one.")}
            columns={[
              { label: t("Task"), flex: 1.1, text: (r) => named(r.name) },
              {
                label: t("Result"),
                flex: 1,
                cell: (r) => <Badge label={jobState(r.state)[0]} tone={jobState(r.state)[1]} />,
              },
              { label: t("Queued"), flex: 1, text: (r) => when(r.queued_at) },
              { label: t("Finished"), flex: 1, text: (r) => when(r.finished_at) },
              {
                label: t("Changed"),
                flex: 0.7,
                figure: true,
                text: (r) => (r.affected != null ? count(r.affected) : "—"),
              },
              { label: t("Job"), flex: 0.6, figure: true, text: (r) => "#" + r.job_id },
            ]}
          />
        )
        : null}
      {older.error() ? <Notice tone="poor" text={older.error()} /> : null}
      {runs().length
        ? (
          <More
            id="runs-more"
            more={older.more()}
            busy={older.busy()}
            label={t("Show older")}
            press={() => void older.load()}
          />
        )
        : null}
    </Part>
  );
}
