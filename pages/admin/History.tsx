// Administration › Diagnostics: how busy the server was over an hour, a day, a week
// or a month, and how many jobs it finished in each hour.
import { computed, signal, Text, View } from "nsh";
import { capitals, plural, t } from "../../i18n";
import * as admin from "../../api/admin";
import type { Schema } from "../../api/client";
import { live, onNews } from "../../api/live";
import { openSection } from "../../store";
import { ink, row, tint, type } from "../../theme";
import { Columns, Trend } from "./charts";
import { bytes, count, elapsed, stamp } from "./format";
import { Card, Choices, Freshness, Part, Pending } from "./parts";

type Range = Schema["Range"];
type Sample = Schema["Point"];
const HOUR = 3_600_000;
// Each range keeps one function, so that its last answer shows at once.
const loads = {
  hour: () => admin.loadHistory("hour"),
  day: () => admin.loadHistory("day"),
  week: () => admin.loadHistory("week"),
  month: () => admin.loadHistory("month"),
} satisfies Record<Range, unknown>;
const jobs = { day: () => admin.jobHistory("day"), week: () => admin.jobHistory("week") };
const ranges = (): { id: Range; label: string }[] => [
  { id: "hour", label: t("Hour") },
  { id: "day", label: t("Day") },
  { id: "week", label: t("Week") },
  { id: "month", label: t("Month") },
];

function Charts(p: { range: Range }) {
  const state = live(loads[p.range], onNews);
  const all = () => state.data()?.points ?? [];
  const step = () => (state.data()?.step_seconds ?? 60) * 1000;
  const points = (read: (s: Sample) => number | null | undefined) =>
    computed(() =>
      all().flatMap((s) => {
        const value = read(s);
        return value == null ? [] : [{ at: stamp(s.at) ?? 0, value }];
      })
    );
  const cpu = points((s) => s.cpu_percent);
  const memory = points((s) => s.memory_used_bytes);
  const disk = points((s) => s.disk_read_bytes_per_second);
  const network = points((s) => s.network_out_bytes_per_second);
  const streams = points((s) => s.streams);
  // A time without requests has no answer time. It stays a gap.
  const answers = points((s) => s.slow_ms);
  const last = () => all()[all().length - 1];
  return (
    <View style={{ gap: 14 }}>
      <Pending live={state} id="history" what={t("the load history")} />
      {state.data() && !all().length
        ? (
          <Text style={type.meta}>
            {t("Nothing is recorded for this time yet. Heya adds one value a minute.")}
          </Text>
        )
        : null}
      <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
        <Trend
          id="history-cpu"
          color={tint("processor")}
          title={t("Processor")}
          icon="gauge"
          points={cpu()}
          step={step()}
          basis={290}
          top={100}
          say={(n) => Math.round(n) + "%"}
          note={t("all cores")}
        />
        <Trend
          id="history-memory"
          color={tint("memory")}
          title={t("Memory")}
          icon="server"
          points={memory()}
          step={step()}
          basis={290}
          top={last()?.memory_total_bytes}
          say={bytes}
          note={last()
            ? t("of {memoryTotal}", { memoryTotal: bytes(last()!.memory_total_bytes) })
            : ""}
        />
        <Trend
          id="history-answers"
          color={tint("answers")}
          title={t("Slow answers")}
          icon="gauge"
          points={answers()}
          step={step()}
          basis={290}
          say={elapsed}
          note={t("95 of 100 are faster")}
        />
        <Trend
          id="history-disk"
          color={tint("reading")}
          title={t("Read from disks")}
          icon="folder"
          points={disk()}
          step={step()}
          basis={290}
          say={(n) => t("{size}/s", { size: bytes(n) })}
        />
        <Trend
          id="history-network"
          color={tint("network")}
          title={t("Sent to the network")}
          icon="activity"
          points={network()}
          step={step()}
          basis={290}
          say={(n) => t("{size}/s", { size: bytes(n) })}
        />
        <Trend
          id="history-streams"
          color={tint("streams")}
          title={t("Streams")}
          icon="play"
          points={streams()}
          step={step()}
          basis={290}
          say={count}
          note={last()?.conversions
            ? plural(last()!.conversions, "{n} conversion", "{n} conversions")
            : t("at once")}
        />
      </View>
    </View>
  );
}

export function jobColumns(found: Schema["JobHour"][], hours: number) {
  const sums = new Map<number, [done: number, failed: number]>();
  for (const x of found) {
    const at = Math.floor((stamp(x.at) ?? 0) / HOUR) * HOUR;
    const now = sums.get(at) ?? [0, 0];
    sums.set(at, [now[0] + x.done, now[1] + x.failed]);
  }
  const end = Math.floor(Math.max(Date.now(), ...sums.keys()) / HOUR) * HOUR;
  return Array.from({ length: hours }, (_, i) => {
    const at = end - (hours - 1 - i) * HOUR;
    return { at, values: sums.get(at) ?? [0, 0] };
  });
}

export function QueueHistory(p: { id: string; queues: string[] }) {
  const history = live(jobs.day, onNews);
  const columns = computed(() =>
    jobColumns((history.data() ?? []).filter((x) => p.queues.includes(x.queue)), 24)
  );
  const busy = () => columns().some((c) => c.values.some(Boolean));
  return (
    <Card title={t("Jobs per hour")}>
      <Pending live={history} id={p.id} what={t("the finished jobs")} />
      <Freshness live={history} id={p.id} />
      {history.data()
        ? busy()
          ? (
            <Columns
              id={p.id}
              title={t("Jobs per hour")}
              series={[
                { name: t("Done"), color: tint("previews") },
                { name: t("Failed"), color: ink.poor },
              ]}
              columns={columns()}
              step={HOUR}
              height={206}
              press={() => openSection("Settings", "Activity")}
            />
          )
          : <Text style={type.meta}>{t("No finished jobs in the last 24 hours.")}</Text>
        : null}
    </Card>
  );
}

function JobHours(p: { week: boolean }) {
  const state = live(jobs[p.week ? "week" : "day"], onNews);
  const columns = computed(() => jobColumns(state.data() ?? [], p.week ? 7 * 24 : 24));
  const total = (i: number) => columns().reduce((n, c) => n + c.values[i], 0);
  return (
    <View style={{ gap: 12 }}>
      <Pending live={state} id="history-jobs" what={t("the finished jobs")} />
      {state.data()
        ? (
          <>
            <Text style={type.meta}>
              {p.week
                ? plural(
                  total(0),
                  "{n} done, {total} failed in 7 days",
                  "{n} done, {total} failed in 7 days",
                  { total: count(total(1)) },
                )
                : plural(
                  total(0),
                  "{n} done, {total} failed in 24 hours",
                  "{n} done, {total} failed in 24 hours",
                  { total: count(total(1)) },
                )}
            </Text>
            <Columns
              id="history-jobs"
              title={t("Jobs per hour")}
              series={[
                { name: t("Done"), color: tint("previews") },
                { name: t("Failed"), color: ink.poor },
              ]}
              columns={columns()}
              step={HOUR}
              press={() => openSection("Settings", "Activity")}
            />
          </>
        )
        : null}
    </View>
  );
}

export function LoadHistory() {
  const range = signal<Range>("hour");
  // Jobs are counted by the hour, so an hour or a month shows the closest range.
  const week = computed(() => range() === "week" || range() === "month");
  return (
    <View style={{ gap: 26 }}>
      <Part
        id="history"
        title={t("Load")}
        extra={
          <Choices
            id="history-range"
            name={t("Time of the charts")}
            items={ranges()}
            value={range()}
            choose={(id) => range.set(id as Range)}
          />
        }
      >
        <Each of={[range()]} key={String}>{(r) => <Charts range={r()} />}</Each>
      </Part>
      <Part
        id="history-hours"
        title={t("Jobs per hour")}
        note={week() ? capitals(t("7 Days")) : capitals(t("24 Hours"))}
      >
        <Each of={[week()]} key={String}>{(w) => <JobHours week={w()} />}</Each>
      </Part>
    </View>
  );
}
