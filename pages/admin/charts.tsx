// Small charts for the server pages: one measure over time as bars, and
// parts of a whole as one stacked bar with a legend.
import { type JSX, signal, Text, View } from "nsh";
import { ink, radius, row, type } from "../../theme";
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

const time = (at: number) =>
  new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** One measure over time. Pointing at a bar reads its value and time. */
export function Trend(p: {
  id: string;
  title: string;
  icon: SymbolName;
  points: Point[];
  say: (value: number) => string;
  /** The top of the scale; without it, the highest value in view. */
  top?: number;
  note?: string;
}) {
  const over = signal<Point | null>(null);
  const shown = () => buckets(p.points);
  const top = () => p.top ?? Math.max(...shown().map((x) => x.value), 1);
  const latest = () => p.points[p.points.length - 1];
  const peak = () => Math.max(0, ...p.points.map((x) => x.value));
  return (
    <View
      testID={p.id}
      accessible
      accessibilityLabel={p.title + ": " +
        (latest() ? p.say(latest().value) + ", highest " + p.say(peak()) : "no samples yet")}
      style={{
        flexGrow: 1,
        flexBasis: 230,
        minWidth: 0,
        gap: 12,
        padding: 16,
        borderRadius: radius.card,
        backgroundColor: ink.surface,
        borderWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <View style={[row, { gap: 8 }]}>
        <Icon name={p.icon} size={15} color={ink.muted} />
        <Text style={[type.mono, { fontSize: 10.5, color: ink.secondary, flex: 1 }]}>
          {p.title.toUpperCase()}
        </Text>
        <Text style={[type.time, { fontSize: 11, color: ink.muted }]}>
          {over() ? time(over()!.at) : latest() ? "PEAK " + p.say(peak()) : ""}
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
      <View
        onMouseLeave={() => over.set(null)}
        style={[row, {
          height: 52,
          gap: 2,
          alignItems: "stretch",
          justifyContent: "flex-end",
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Each of={shown()} key={(x) => String(x.at)}>
          {(x) => (
            <View
              onMouseEnter={() => over.set(x())}
              style={{ flex: 1, maxWidth: 14, justifyContent: "flex-end" }}
            >
              <View
                style={{
                  height: Math.max(2, Math.round(50 * Math.min(1, x().value / top()))),
                  borderTopLeftRadius: 2,
                  borderTopRightRadius: 2,
                  backgroundColor: ink.primary,
                  opacity: over() === x() ? 1 : 0.62,
                }}
              />
            </View>
          )}
        </Each>
      </View>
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
                width: `${Math.min(100, s().value / Math.max(1, p.total) * 100)}%` as const,
                backgroundColor: s().color,
              }}
            />
          )}
        </Each>
      </View>
      <View style={[row, { gap: 16, rowGap: 7, flexWrap: "wrap" }]}>
        <Each of={parts()} key={(s) => s.name}>
          {(s) => (
            <View style={[row, { gap: 7 }]}>
              <View
                style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: s().color }}
              />
              <Text style={[type.meta, { fontSize: 12.5, color: ink.secondary }]}>{s().name}</Text>
              <Text style={type.time}>{p.say(s().value)}</Text>
            </View>
          )}
        </Each>
        {p.extra ?? null}
      </View>
    </View>
  );
}
