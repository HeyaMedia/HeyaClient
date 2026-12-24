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
import { Choices, Field, Freshness, More, narrow, Notice, Panel, Pending } from "./parts";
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

function Entry(p: { line: LogLine; open: boolean; toggle: () => void }) {
  const mono = { fontFamily: type.mono.fontFamily, letterSpacing: 0, fontSize: 12.5 };
  return (
    <Tap
      id={"log-" + p.line.sequence}
      label={at(p.line) + ", " + p.line.level + ": " + p.line.message}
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
              {[p.line.details, p.line.source].filter(Boolean).join("\n")}
            </Text>
          )
          : null}
      </View>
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

export function LogsPanel() {
  const level = signal<admin.LogLevel>("info");
  const text = signal("");
  const following = signal(true);
  const older = signal<LogLine[]>([]);
  const more = signal(true);
  const busy = signal(false);
  const error = signal("");
  const open = signal(0);
  const query = () => ({ level: untracked(level), q: untracked(text).trim() || undefined });
  const lines = live(() => admin.logs({ ...query(), limit: page }), () => following() ? 3000 : 0);
  const all = computed(() => {
    const seen = new Map<number, LogLine>();
    for (const l of [...(lines.data() ?? []), ...older()]) seen.set(l.sequence, l);
    return [...seen.values()].sort((a, b) => b.sequence - a.sequence);
  });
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
  function restart() {
    older.set([]);
    more.set(true);
    void lines.refresh();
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
      if (now.level !== asked.level || now.q !== asked.q) return;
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
        <Field
          id="log-search"
          label="Find"
          placeholder="Text, value or module"
          value={text()}
          autoComplete="off"
          change={(value) => {
            text.set(value);
            clearTimeout(typing);
            typing = setTimeout(restart, 250);
          }}
        />
        <Button
          small
          id="log-follow"
          icon={following() ? "pause" : "play"}
          label={following() ? "Pause" : "Follow"}
          press={() => {
            following.update((on) => !on);
            if (untracked(following)) void lines.refresh();
          }}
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
                <Each of={all()} key={(l) => String(l.sequence)}>
                  {(l) => (
                    <Entry
                      line={l()}
                      open={open() === l().sequence}
                      toggle={() => open.update((id) => id === l().sequence ? 0 : l().sequence)}
                    />
                  )}
                </Each>
              )
              : (
                <Text style={[type.meta, { padding: 14 }]}>
                  {text().trim() || level() !== "info"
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
        The server keeps its latest 2,000 lines in memory and clears them on a restart. A worker
        that runs as its own process writes its own log. What the server writes also returns to its
        configured level on a restart.
      </Text>
    </Panel>
  );
}
