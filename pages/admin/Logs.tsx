// Administration › Logs: the serving process's latest log lines, newest
// first. It follows new lines until someone pauses it.
import { Clipboard, computed, signal, Text, untracked, View } from "nsh";
import { ink, radius, row, type } from "../../theme";
import { Button, Tap } from "../../components/Controls";
import { notify } from "../../components/Toast";
import * as admin from "../../api/admin";
import type { LogLine } from "../../api/admin";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import { type Column, Columns } from "./charts";
import { Choices, Field, Freshness, More, narrow, Notice, Panel, Pending, Pick } from "./parts";
import { stamp } from "./format";

const levels = [
  { id: "debug", label: "With debug lines" },
  { id: "info", label: "Everything" },
  { id: "warn", label: "Warnings and errors" },
  { id: "error", label: "Errors" },
];
const verbosity = [
  { id: "error", label: "Errors" },
  { id: "warn", label: "Warnings" },
  { id: "info", label: "Normal" },
  { id: "debug", label: "Debug" },
  { id: "trace", label: "Trace" },
];
const page = 100;
const tone = (level: LogLine["level"]) =>
  level === "error" ? ink.poor : level === "warn" ? ink.fair : ink.muted;

/** The same message several times within a minute, newest first. */
interface Group {
  /** The oldest line's number: it stays while newer lines join. */
  key: number;
  lines: LogLine[];
}

/** How a request ended, so that refused ones do not hide among the others. */
const request = /\bstatus=\d+/;

/**
 * Puts repeats of one message together, also with other lines between them.
 * Their details may differ. A clock minute starts new groups, so they stay the
 * same while lines arrive and still show when something happened.
 */
export function fold(lines: LogLine[]): Group[] {
  const groups = new Map<string, Group>();
  for (const line of lines) {
    const same = [
      Math.floor((stamp(line.at) ?? 0) / 60_000),
      line.level,
      line.source,
      line.message,
      request.exec(line.details ?? "")?.[0],
    ].join("\n");
    const group = groups.get(same);
    if (group) {
      group.lines.push(line);
      group.key = line.sequence;
    } else groups.set(same, { key: line.sequence, lines: [line] });
  }
  return [...groups.values()];
}

/** An open group lists this many of its lines. */
const listed = 20;

const at = (line: LogLine) => {
  const date = new Date(stamp(line.at) ?? 0);
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
};
const plain = (l: LogLine) =>
  [l.at, l.level.toUpperCase(), l.source, l.message, l.details].filter(Boolean).join("  ");

/** One line has room for the start only, so a request's ID goes behind what it did. */
const brief = (details: string) => details.replace(/^(id=\S+) (.+)$/s, "$2 $1");

function Entry(p: { lines: LogLine[]; line: LogLine; open: boolean; toggle: () => void }) {
  const mono = { fontFamily: type.mono.fontFamily, letterSpacing: 0, fontSize: 12.5 };
  const times = () => p.lines.length;
  const details = () =>
    times() === 1 ? [p.line.details, p.line.source] : [
      ...p.lines.slice(0, listed).map((l) => at(l) + "  " + l.details),
      times() > listed ? "and " + (times() - listed).toLocaleString() + " more" : "",
      p.line.source,
    ];
  return (
    <Tap
      id={"log-" + p.line.sequence}
      label={at(p.line) + ", " + p.line.level + ": " + p.line.message +
        (times() > 1 ? ", " + times() + " times" : "") + (p.open ? ", open" : "")}
      press={p.toggle}
      style={[row, {
        gap: 12,
        paddingVertical: 6,
        paddingHorizontal: 12,
        alignItems: "flex-start",
        borderLeftWidth: 3,
        borderColor: p.line.level === "info" || p.line.level === "debug"
          ? ink.clear
          : tone(p.line.level),
        backgroundColor: p.open ? ink.raised : ink.clear,
      }]}
    >
      <Text style={[type.time, mono, { color: ink.muted, width: 66 }]}>{at(p.line)}</Text>
      <Text style={[type.time, mono, { color: tone(p.line.level), width: 46 }]}>
        {p.line.level.toUpperCase()}
      </Text>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text
          style={[type.meta, mono, {
            color: ink.text,
            lineHeight: 18,
            numberOfLines: p.open ? undefined : 1,
          }]}
        >
          {p.line.message}
          <Text style={{ color: ink.muted }}>
            {!p.open && p.line.details ? "  " + brief(p.line.details) : ""}
          </Text>
        </Text>
        {p.open
          ? (
            <Text style={[type.meta, mono, { lineHeight: 18 }]}>
              {details().filter(Boolean).join("\n")}
            </Text>
          )
          : null}
      </View>
      {times() > 1
        ? (
          <Text
            style={[type.time, mono, {
              paddingHorizontal: 7,
              borderRadius: 9,
              overflow: "hidden",
              color: ink.text,
              backgroundColor: ink.raised,
            }]}
          >
            {times().toLocaleString() + "×"}
          </Text>
        )
        : null}
      {narrow() || p.open
        ? null
        : (
          <Text style={[type.meta, mono, { width: 190, numberOfLines: 1, textAlign: "right" }]}>
            {p.line.source}
          </Text>
        )}
    </Tap>
  );
}

/** One value per bucket, also for the quiet ones that the server leaves out. */
export function logColumns(summary: admin.LogSummary, debug: boolean): Column[] {
  const step = summary.step_seconds * 1000;
  const found = new Map(summary.buckets.map((b) => [stamp(b.at) ?? 0, b]));
  const first = Math.min(...found.keys());
  const last = Math.max(...found.keys());
  if (!found.size || !step) return [];
  const now = Math.max(last, Date.now());
  // An old summary ends with its last line, so that its bars keep their width.
  const end = now - first < 61 * step ? now : last;
  const columns: Column[] = [];
  for (let at = first; at <= end; at += step) {
    const b = found.get(at);
    const values = [b?.info ?? 0, b?.warn ?? 0, b?.error ?? 0];
    columns.push({ at, values: debug ? [b?.debug ?? 0, ...values] : values });
  }
  return columns;
}

const often = 6;

export function LogsPanel() {
  const level = signal<admin.LogLevel>("info");
  const part = signal("");
  /** Shows the lines up to this time instead of the newest. */
  const until = signal("");
  const repeats = signal(false);
  const text = signal("");
  const following = signal(true);
  const older = signal<LogLine[]>([]);
  const more = signal(true);
  const busy = signal(false);
  const error = signal("");
  const open = signal(0);
  const query = () => ({
    level: untracked(level),
    part: untracked(part) || undefined,
    q: untracked(text).trim() || undefined,
  });
  const lines = live(
    () => admin.logs({ ...query(), until: untracked(until) || undefined, limit: page }),
    () => following() ? 3000 : 0,
  );
  const counts = live(() => admin.logSummary(query()), () => following() ? 15_000 : 0);
  const debug = () => level() === "debug";
  const columns = computed(() => counts.data() ? logColumns(counts.data()!, debug()) : []);
  const series = () => [
    ...(debug() ? [{ name: "Debug", color: ink.track }] : []),
    { name: "Normal", color: ink.muted },
    { name: "Warnings", color: ink.fair },
    { name: "Errors", color: ink.poor },
  ];
  const repeated = () => (counts.data()?.repeated ?? []).filter((r) => r.count > 1).slice(0, often);
  function jump(column: Column) {
    const step = (untracked(counts.data)?.step_seconds ?? 0) * 1000;
    until.set(new Date(column.at + step - 1).toISOString());
    following.set(false);
    restart(false);
  }
  function newest() {
    until.set("");
    following.set(true);
    restart(false);
  }
  const all = computed(() => {
    const seen = new Map<number, LogLine>();
    for (const l of [...(lines.data() ?? []), ...older()]) seen.set(l.sequence, l);
    return [...seen.values()].sort((a, b) => b.sequence - a.sequence);
  });
  const groups = computed(() => fold(all()));
  const written = live(admin.logVerbosity);
  async function write(next: NonNullable<ReturnType<typeof written.data>>["level"]) {
    try {
      const now = await admin.setLogVerbosity(next ?? null);
      written.set(now);
      // New debug lines would stay hidden behind the filter.
      if ((now.level === "debug" || now.level === "trace") && untracked(level) === "info") {
        level.set("debug");
      }
      restart();
    } catch (e) {
      notify("Could not change the log level. " + describe(e), { tone: "poor" });
    }
  }
  let typing: ReturnType<typeof setTimeout> | undefined;
  function restart(recount = true) {
    older.set([]);
    more.set(true);
    void lines.refresh();
    if (recount) void counts.refresh();
  }
  async function earlier() {
    const list = untracked(all);
    if (!list.length || untracked(busy)) return;
    busy.set(true);
    error.set("");
    const asked = query();
    try {
      const found = await admin.logs({
        ...asked,
        before: list[list.length - 1].sequence,
        limit: page,
      });
      const now = query();
      if (now.level !== asked.level || now.q !== asked.q || now.part !== asked.part) return;
      older.update((kept) => [...kept, ...found]);
      more.set(found.length === page);
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Panel wide gap={16}>
      <View style={[row, { gap: 14, flexWrap: "wrap", alignItems: "flex-end" }]}>
        <Choices
          id="log-level"
          label="Show"
          items={levels}
          value={level()}
          choose={(id) => {
            level.set(id as admin.LogLevel);
            restart();
          }}
        />
        {counts.data()?.parts.length
          ? (
            <Pick
              id="log-part"
              label="Part of the server"
              value={part()}
              items={[
                { id: "", label: "All parts" },
                ...counts.data()!.parts.map((x) => ({
                  id: x.name,
                  label: x.name + " (" + x.lines.toLocaleString() + ")",
                })),
              ]}
              choose={(id) => {
                part.set(id);
                restart();
              }}
            />
          )
          : null}
        <Field
          id="log-search"
          label="Find"
          placeholder="Text, value or module"
          value={text()}
          autoComplete="off"
          change={(value) => {
            text.set(value);
            clearTimeout(typing);
            typing = setTimeout(() => restart(), 250);
          }}
        />
        <Button
          small
          id="log-follow"
          icon={following() ? "pause" : "play"}
          label={following() ? "Pause" : "Follow"}
          press={() => untracked(following) ? following.set(false) : newest()}
        />
        <Button
          small
          id="log-copy"
          label="Copy"
          press={async () => {
            const lines = [...untracked(all)].reverse().map(plain).join("\n");
            const denied = await Clipboard.writeText(lines).then(() => false, () => true);
            notify(
              denied ? "Could not copy the log lines." : "Log lines copied.",
              denied ? { tone: "poor" } : undefined,
            );
          }}
        />
      </View>
      {written.data()
        ? (
          <View style={[row, { gap: 14, flexWrap: "wrap", alignItems: "flex-end" }]}>
            <Choices
              id="log-written"
              label="Server writes"
              items={verbosity}
              value={written.data()!.level ?? ""}
              choose={(id) => void write(id as "error" | "warn" | "info" | "debug" | "trace")}
            />
            {written.data()!.overridden
              ? <Button small id="log-written-reset" label="Reset" press={() => void write(null)} />
              : null}
          </View>
        )
        : null}
      {columns().length
        ? (
          <Columns
            id="log-counts"
            title="Log lines over time"
            series={series()}
            columns={columns()}
            step={counts.data()!.step_seconds * 1000}
            press={jump}
          />
        )
        : null}
      {until()
        ? (
          <Notice
            id="log-until"
            tone="quiet"
            text={"Shows the lines up to " + new Date(until()).toLocaleTimeString() + "."}
            action={<Button small id="log-newest" label="Show the newest" press={newest} />}
          />
        )
        : null}
      {repeated().length
        ? (
          <View style={{ gap: 6 }}>
            <View style={row}>
              <Button
                small
                quiet
                id="log-repeats"
                label={repeats() ? "Hide the most repeated" : "Most repeated messages"}
                press={() => repeats.update((on) => !on)}
              />
            </View>
            {repeats()
              ? (
                <Each of={repeated()} key={(r) => r.level + r.part + r.message}>
                  {(r) => (
                    <Tap
                      id={"log-repeat-" + r().part + "-" + r().message}
                      label={r().message + ", " + r().part + ", " + r().count.toLocaleString() +
                        " times. Show them"}
                      press={() => {
                        text.set(r().message);
                        restart();
                      }}
                      style={[row, { gap: 12, paddingVertical: 6, paddingHorizontal: 12 }]}
                    >
                      <Text style={[type.time, { width: 62, color: tone(r().level) }]}>
                        {r().count.toLocaleString() + "×"}
                      </Text>
                      <Text style={[type.meta, { flex: 1, color: ink.text, numberOfLines: 1 }]}>
                        {r().message}
                      </Text>
                      <Text style={type.meta}>{r().part}</Text>
                    </Tap>
                  )}
                </Each>
              )
              : null}
          </View>
        )
        : null}
      <Pending live={lines} id="logs" what="log lines" />
      <Freshness live={lines} id="logs" />
      {lines.data()
        ? (
          <View
            testID="log-lines"
            style={{
              paddingVertical: 8,
              borderRadius: radius.card,
              backgroundColor: ink.surface,
              borderWidth: 1,
              borderColor: ink.rule,
              overflow: "hidden",
            }}
          >
            {all().length
              ? (
                <Each of={groups()} key={(g) => String(g.key)}>
                  {(g) => (
                    <Entry
                      lines={g().lines}
                      line={g().lines[0]}
                      open={open() === g().key}
                      toggle={() => open.update((id) => id === g().key ? 0 : g().key)}
                    />
                  )}
                </Each>
              )
              : (
                <Text style={[type.meta, { padding: 14 }]}>
                  {text().trim() || part() || level() !== "info"
                    ? "No log line matches."
                    : "The server has not logged anything since it started."}
                </Text>
              )}
          </View>
        )
        : null}
      {error() ? <Notice tone="poor" text={error()} /> : null}
      {all().length >= page
        ? (
          <More
            id="log-more"
            more={more()}
            busy={busy()}
            label="Show earlier"
            press={() => void earlier()}
          />
        )
        : null}
      <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
        The server keeps its latest 10,000 lines in memory and clears them on a restart. A worker
        that runs as its own process writes its own log. What the server writes also returns to its
        configured level on a restart.
      </Text>
    </Panel>
  );
}
