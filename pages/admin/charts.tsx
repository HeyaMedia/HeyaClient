// Charts for the server pages: one measure over time as a line, counts over
// time as stacked columns, a ranking as bars, and parts of a whole as one
// stacked bar with a legend. The charts over time read their exact values
// under the pointer and with the arrow keys. The others always show them.
import { Canvas, computed, type JSX, signal, Text, untracked, View } from "nsh";
import { capitals, number, t, tx } from "../../i18n";
import { clockTime, dayAndTime, shortMonth } from "../../i18n/dates";
import { curve, fill, ink, ring, rounding, row, slab, type } from "../../theme";
import { Icon, type SymbolName } from "../../components/Icon";

export interface Point {
  /** Milliseconds since the epoch. */
  at: number;
  value: number;
}

const bars = 48;
/** The points in equal spans of time, each with its highest value. */
export function buckets(points: Point[], count = bars): Point[] {
  if (points.length <= count) return points;
  const first = points[0].at;
  const step = (points[points.length - 1].at - first) / count || 1;
  const kept: Point[] = [];
  for (const p of points) {
    const index = Math.min(count - 1, Math.floor((p.at - first) / step));
    const old = kept[index];
    if (!old || p.value >= old.value) kept[index] = p;
  }
  return kept.filter(Boolean);
}

const time = (at: number) => clockTime(new Date(at));

const day = 86_400_000;
/** The time, with the day once the chart covers more than one. */
const moment = (at: number, span: number) => {
  if (span < day) return time(at);
  const date = new Date(at);
  return span < 14 * day
    ? dayAndTime(date, time(at))
    : tx("Dec 22", "{month} {day}", { month: shortMonth(date.getMonth()), day: date.getDate() });
};

/**
 * Runs of points without a hole between them. A server that was off or asleep
 * leaves no samples: that is a gap, not zero.
 */
export function runs(points: Point[], step?: number): Point[][] {
  const steps = points.slice(1).map((p, i) => p.at - points[i].at).sort((a, b) => a - b);
  const hole = step ? step * 1.5 : (steps[Math.floor(steps.length / 2)] ?? 0) * 2.6;
  const found: Point[][] = [];
  points.forEach((p, i) => {
    if (i && p.at - points[i - 1].at <= hole) found[found.length - 1].push(p);
    else found.push([p]);
  });
  return found;
}

/**
 * The area of a chart over time: a scale at the left, the time below, and the
 * position that the pointer or the arrow keys pick.
 */
function Plot(p: {
  id: string;
  label: string;
  height: number;
  top: string;
  start: string;
  end: string;
  /** The left edge of each strip, from 0 to 1. */
  strips: number[];
  over: number | null;
  pick: (index: number | null) => void;
  /** Opens what the picked strip stands for, by pointer or Return. */
  press?: () => void;
  children: JSX.Element;
}) {
  const width = signal(0);
  const point = (x: number) => {
    const at = p.strips.findLastIndex((left) => left * width() <= x);
    if (at >= 0 && at !== p.over) p.pick(at);
  };
  const step = (by: number) => {
    const last = p.strips.length - 1;
    if (last < 0) return;
    p.pick(p.over === null ? last : Math.min(last, Math.max(0, p.over + by)));
  };
  return (
    <View style={{ gap: 5 }}>
      <View
        testID={p.id + "-plot"}
        focusable
        role={p.press ? "button" : "image"}
        accessibilityLabel={p.label}
        onPress={(e) => {
          if (e.clickCount) point(e.position.x);
          p.press?.();
        }}
        focusVisibleStyle={ring()}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") step(-1);
          else if (e.key === "ArrowRight") step(1);
          else if (e.key === "Escape" && p.over !== null) p.pick(null);
        }}
        onFocus={() => {
          if (p.over === null) step(0);
        }}
        onBlur={() => p.pick(null)}
        onLayout={(e) => width.set(e.bounds.size.width)}
        onMouseMove={(e) => point(e.position.x)}
        onMouseLeave={() => p.pick(null)}
        style={{
          height: p.height,
          borderRadius: 4,
          borderBottomWidth: 1,
          borderColor: ink.rule,
          cursor: p.press ? "pointer" : "default",
        }}
      >
        {p.children}
        <Text
          style={[type.time, {
            position: "absolute",
            top: 0,
            left: 0,
            fontSize: 10.5,
            color: ink.muted,
            pointerEvents: "none",
          }]}
        >
          {p.top}
        </Text>
      </View>
      <View style={[row, { justifyContent: "space-between" }]}>
        <Text style={[type.time, { fontSize: 10.5, color: ink.muted }]}>{p.start}</Text>
        <Text style={[type.time, { fontSize: 10.5, color: ink.muted }]}>{p.end}</Text>
      </View>
    </View>
  );
}

export interface Column {
  at: number;
  /** One value per series, from the bottom up. Undefined without data. */
  values?: number[];
  note?: string;
}

/** Counts over time, stacked by series. Pressing a column can lead there. */
export function Columns(p: {
  id: string;
  title: string;
  series: { name: string; color: string }[];
  columns: Column[];
  height?: number;
  hideLegend?: boolean;
  /** The length of one column in milliseconds. */
  step: number;
  press?: (column: Column) => void;
}) {
  const over = signal<number | null>(null);
  const sum = (c?: Column) => (c?.values ?? []).reduce((n, v) => n + v, 0);
  const top = () => Math.max(1, ...p.columns.map(sum));
  const span = () => p.columns.length * p.step;
  const words = (c: Column) =>
    moment(c.at, span()) + ": " + (c.note ? c.note + " · " : "") +
    (c.values
      ? p.series.map((s, i) => number(c.values![i]) + " " + s.name)
        .join(", ")
      : t("no data"));
  const read = () => {
    const c = over() === null ? undefined : p.columns[over()!];
    return c ? words(c) : "";
  };
  const first = () => p.columns[0];
  return (
    <View testID={p.id} style={{ gap: 9 }}>
      <View style={[row, { gap: 14, rowGap: 5, flexWrap: "wrap", minHeight: 18 }]}>
        <Each of={p.hideLegend ? [] : p.series} key={(s) => s.name}>
          {(s) => (
            <View style={[row, { gap: 6 }]}>
              <View
                style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: s().color }}
              />
              <Text style={[type.meta, { fontSize: 12, color: ink.secondary }]}>{s().name}</Text>
            </View>
          )}
        </Each>
      </View>
      <View>
        <Plot
          id={p.id}
          label={p.title + (read() ? ". " + read() : "")}
          height={p.height ?? 96}
          top={number(top())}
          start={first() ? moment(first().at, span()) : ""}
          end={t("Now")}
          strips={p.columns.map((_, i) => i / p.columns.length)}
          over={over()}
          pick={(i) => over.set(i)}
          press={p.press && (() => {
            const at = untracked(over);
            if (at !== null) p.press!(p.columns[at]);
          })}
        >
          <Canvas
            style={[fill, { pointerEvents: "none" }]}
            draw={(cx, { width, height }) => {
              const each = width / Math.max(1, p.columns.length);
              const room = height - 16;
              p.columns.forEach((c, i) => {
                cx.globalAlpha = over() === null || over() === i ? 1 : 0.5;
                if (!c.values) {
                  cx.fillStyle = ink.track;
                  cx.fillRect(i * each, height - 2, each, 2);
                  return;
                }
                let y = height;
                c.values.forEach((value, s) => {
                  if (!value) return;
                  const h = Math.max(2, room * value / top());
                  y -= h;
                  cx.fillStyle = p.series[s].color;
                  cx.fillRect(i * each + 1, y, Math.max(1, each - 2), Math.max(1, h - 1));
                });
              });
              cx.globalAlpha = 1;
            }}
          />
        </Plot>
        {read()
          ? (
            <View
              style={{
                position: "absolute",
                bottom: "100%",
                right: 0,
                maxWidth: "100%",
                pointerEvents: "none",
                backgroundColor: ink.surface,
                borderWidth: 1,
                borderColor: ink.rule,
                borderRadius: 10,
                padding: 10,
              }}
            >
              <Text testID={p.id + "-value"} style={[type.time, { fontSize: 13 }]}>{read()}</Text>
            </View>
          )
          : null}
      </View>
    </View>
  );
}

/** A ranking: the longest bar first, each with its name and value. */
export function Ranking(p: {
  id: string;
  rows: { key: string; name: string; value: number; note?: string }[];
  say: (value: number) => string;
  color?: string;
}) {
  const top = () => Math.max(1e-9, ...p.rows.map((r) => r.value));
  return (
    <View testID={p.id} style={{ gap: 11 }}>
      <Each of={p.rows} key={(r) => r.key}>
        {(r) => (
          <View
            accessible
            accessibilityLabel={r().name + ": " + p.say(r().value) +
              (r().note ? ", " + r().note : "")}
            style={{ gap: 5 }}
          >
            <View style={[row, { gap: 10 }]}>
              <Text style={[type.label, { flex: 1, fontSize: 13, numberOfLines: 1 }]}>
                {r().name}
              </Text>
              {r().note ? <Text style={[type.meta, { fontSize: 12 }]}>{r().note}</Text> : null}
              <Text style={[type.time, { minWidth: 62, textAlign: "right" }]}>
                {p.say(r().value)}
              </Text>
            </View>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: ink.track }}>
              <View
                style={{
                  height: 6,
                  minWidth: 3,
                  borderRadius: 3,
                  width: `${r().value / top() * 100}%` as const,
                  backgroundColor: p.color ?? ink.primary,
                }}
              />
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

/** One measure over time as a line. A hole in the samples stays a hole. */
export function Trend(p: {
  id: string;
  title: string;
  icon: SymbolName;
  points: Point[];
  say: (value: number) => string;
  /** The top of the scale; without it, the highest value in view. */
  top?: number;
  /** The time between two points in milliseconds, when it is known. Every
   * point then shows, and one that is missing leaves a gap. */
  step?: number;
  /** The width from which the card wraps to the next line. */
  basis?: number;
  note?: string;
  color?: string;
}) {
  const picked = signal<number | null>(null);
  const shown = computed(() => p.step ? p.points : buckets(p.points));
  const over = () => picked() === null ? null : shown()[picked()!] ?? null;
  const from = () => shown()[0]?.at ?? 0;
  const span = () => Math.max(1, (shown()[shown().length - 1]?.at ?? 0) - from());
  // A strip reaches halfway to the points beside it.
  const strips = () =>
    shown().map((x, i, all) => i ? ((x.at + all[i - 1].at) / 2 - from()) / span() : 0);
  const top = () => p.top ?? Math.max(...shown().map((x) => x.value), 1);
  const latest = () => p.points[p.points.length - 1];
  const peak = () => Math.max(0, ...p.points.map((x) => x.value));
  return (
    <View
      testID={p.id}
      accessible
      accessibilityLabel={latest()
        ? t("{title}: {say}, highest {say2}", {
          title: p.title,
          say: p.say(latest().value),
          say2: p.say(peak()),
        })
        : t("{title}: no samples yet", { title: p.title })}
      style={{
        flexGrow: 1,
        flexBasis: p.basis ?? 230,
        minWidth: 0,
        gap: 12,
        padding: 16,
        ...rounding.card,
        backgroundColor: ink.surface,
        ...slab(),
        borderWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <View style={[row, { gap: 8 }]}>
        <Icon name={p.icon} size={15} color={p.color ?? ink.muted} />
        <Text style={[type.mono, { fontSize: 10.5, color: ink.secondary, flex: 1 }]}>
          {capitals(p.title)}
        </Text>
        <Text style={[type.time, { fontSize: 11, color: ink.muted }]}>
          {over()
            ? moment(over()!.at, span())
            : latest()
            ? capitals(t("Peak")) + " " + p.say(peak())
            : ""}
        </Text>
      </View>
      <View style={[row, { gap: 8, alignItems: "flex-end" }]}>
        <Text style={[type.figure, { fontSize: 24 }]}>
          {latest() ? p.say((over() ?? latest()).value) : "—"}
        </Text>
        {p.note
          ? (
            <Text style={[type.meta, { fontSize: 12, paddingBottom: 3, numberOfLines: 1 }]}>
              {p.note}
            </Text>
          )
          : null}
      </View>
      <Plot
        id={p.id}
        label={p.title +
          (over() ? ". " + moment(over()!.at, span()) + ": " + p.say(over()!.value) : "")}
        height={72}
        top={latest() ? p.say(top()) : ""}
        start={latest() ? moment(from(), span()) : ""}
        end={latest() ? moment(latest().at, span()) : ""}
        strips={strips()}
        over={picked()}
        pick={(i) => picked.set(i)}
      >
        <Canvas
          style={[fill, { pointerEvents: "none" }]}
          draw={(cx, { width, height }) => {
            const color = p.color ?? ink.primary;
            const x = (point: Point) => 4 + (point.at - from()) / span() * (width - 8);
            const y = (point: Point) =>
              height - 2 - Math.min(1, point.value / top()) * (height - 20);
            for (const run of runs(shown(), p.step)) {
              if (run.length === 1) {
                cx.fillStyle = color;
                cx.beginPath();
                cx.arc(x(run[0]), y(run[0]), 2, 0, Math.PI * 2);
                cx.fill();
                continue;
              }
              const line = () => {
                cx.beginPath();
                run.forEach((point, i) =>
                  i ? cx.lineTo(x(point), y(point)) : cx.moveTo(x(point), y(point))
                );
              };
              line();
              cx.lineTo(x(run[run.length - 1]), height);
              cx.lineTo(x(run[0]), height);
              cx.closePath();
              cx.fillStyle = color;
              cx.globalAlpha = 0.14;
              cx.fill();
              cx.globalAlpha = 1;
              line();
              cx.strokeStyle = color;
              cx.lineWidth = 2;
              cx.lineJoin = "round";
              cx.stroke();
            }
            const at = over();
            if (!at) return;
            cx.fillStyle = ink.rule;
            cx.fillRect(x(at) - 0.5, 0, 1, height);
            cx.fillStyle = ink.surface;
            cx.beginPath();
            cx.arc(x(at), y(at), 6, 0, Math.PI * 2);
            cx.fill();
            cx.fillStyle = color;
            cx.beginPath();
            cx.arc(x(at), y(at), 4, 0, Math.PI * 2);
            cx.fill();
          }}
        />
      </Plot>
    </View>
  );
}

export interface Slice {
  name: string;
  value: number;
  color: string;
}

/** Parts of a whole: a stacked bar, then each part's name and size. */
export function Split(p: {
  label: string;
  compact?: boolean;
  slices: Slice[];
  /** The whole; the rest stays empty. */
  total: number;
  say: (value: number) => string;
  extra?: JSX.Element;
}) {
  const parts = () => p.slices.filter((s) => s.value > 0);
  return (
    <View style={{ gap: 11 }}>
      <View
        accessible
        accessibilityLabel={p.label + ": " +
          parts().map((s) => s.name + " " + p.say(s.value)).join(", ")}
        style={[row, {
          height: 12,
          gap: 2,
          borderRadius: 6,
          borderCurve: curve(),
          overflow: "hidden",
          backgroundColor: ink.track,
        }]}
      >
        <Each of={parts()} key={(s) => s.name}>
          {(s) => (
            <View
              style={{
                height: 12,
                minWidth: 3,
                flexShrink: 1,
                width: `${Math.min(100, s().value / Math.max(1, p.total) * 100)}%` as const,
                backgroundColor: s().color,
              }}
            />
          )}
        </Each>
      </View>
      {p.compact ? null : (
        <View style={[row, { gap: 16, rowGap: 7, flexWrap: "wrap" }]}>
          <Each of={parts()} key={(s) => s.name}>
            {(s) => (
              <View style={[row, { gap: 7 }]}>
                <View
                  style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: s().color }}
                />
                <Text style={[type.meta, { fontSize: 12.5, color: ink.secondary }]}>
                  {s().name}
                </Text>
                <Text style={type.time}>{p.say(s().value)}</Text>
              </View>
            )}
          </Each>
          {p.extra ?? null}
        </View>
      )}
    </View>
  );
}
