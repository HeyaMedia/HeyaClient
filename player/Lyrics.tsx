import {
  cleanup,
  computed,
  effect,
  List,
  type ListRef,
  signal,
  Storage,
  Text,
  untracked,
  View,
} from "nsh";
import { describe, request, type Schema, sessionVersion } from "../api/client";
import { Button, Circle, Tap } from "../components/Controls";
import { position, seek } from "../store";
import { center, ink, radius, reduceMotion, row, type } from "../theme";

// Corrections to lyrics that run early or late, by song, on this device.
const step = 250;
const key = "heya.lyrics-offsets";
const offsets = signal<Record<string, number>>({});
void Storage.getItem(key).then((saved) => {
  if (saved) offsets.set({ ...JSON.parse(saved), ...untracked(offsets) });
}).catch(() => {});
function shiftLyrics(id: string, ms: number) {
  const { [id]: _, ...rest } = untracked(offsets);
  const kept = Object.entries(rest).slice(-499);
  const next = Object.fromEntries(
    ms ? [...kept, [id, Math.max(-30000, Math.min(30000, ms))]] : kept,
  );
  offsets.set(next);
  void Storage.setItem(key, JSON.stringify(next)).catch(() => {});
}

// The server parses and orders the lines. Only the playhead moves here.
export function Lyrics(p: { id: string }) {
  const lines = signal<Schema["LyricLine"][]>([]);
  const problem = signal("");
  const retry = signal(0);
  let list: ListRef | undefined;
  effect(() => {
    const id = p.id;
    sessionVersion();
    retry();
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      lines.set([]);
      problem.set("");
    });
    void request("GET", "/v1/items/{id}/lyrics", { path: { id } }).then(
      (data) => {
        if (!active) return;
        lines.set(data);
        if (!data.length) problem.set("No lyrics are available for this track.");
      },
      (error) => {
        if (active) problem.set(describe(error));
      },
    );
    return () => {
      active = false;
    };
  });
  const offset = () => offsets()[p.id] ?? 0;
  const timed = () => lines()[0]?.at_ms != null;
  const current = computed(() => {
    const data = lines();
    if (data[0]?.at_ms == null) return -1;
    const time = Math.round(position() * 1000) - offset();
    let low = 0;
    let high = data.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (data[mid].at_ms! <= time) low = mid + 1;
      else high = mid;
    }
    return low - 1;
  });
  // The lines follow the song until the listener scrolls to read ahead; they
  // pick up again after a few quiet seconds, or at once from the button.
  const following = signal(true);
  let ownScrollUntil = 0;
  let resume: ReturnType<typeof setTimeout> | undefined;
  const follow = () => {
    clearTimeout(resume);
    following.set(true);
  };
  const readAhead = () => {
    if (Date.now() < ownScrollUntil) return;
    following.set(false);
    clearTimeout(resume);
    resume = setTimeout(follow, 5000);
  };
  cleanup(() => clearTimeout(resume));
  effect(() => {
    const index = current();
    if (index < 0 || !following()) return;
    ownScrollUntil = Date.now() + 800;
    list?.scrollToIndex({ index, viewPosition: 0.4, animated: !reduceMotion() });
  });
  return (
    <View style={{ flex: 1, minHeight: 0, alignSelf: "stretch" }}>
      {problem()
        ? (
          <View style={[center, { gap: 12, flex: 1 }]}>
            <Text style={type.body}>{problem()}</Text>
            <Button small label="Retry" press={() => retry.update((n) => n + 1)} />
          </View>
        )
        : lines().length
        ? (
          <View style={{ flex: 1, minHeight: 0 }}>
            {timed()
              ? (
                <View style={[row, { gap: 2, justifyContent: "flex-end", paddingBottom: 4 }]}>
                  {offset()
                    ? (
                      <Button
                        quiet
                        small
                        label="Reset"
                        press={() => shiftLyrics(p.id, 0)}
                      />
                    )
                    : null}
                  <Circle
                    id="lyrics-earlier"
                    icon="left"
                    size={14}
                    label="Show the lyrics earlier"
                    press={() => shiftLyrics(p.id, offset() - step)}
                  />
                  <Text
                    style={[type.mono, {
                      minWidth: 58,
                      textAlign: "center",
                      fontVariant: ["tabular-nums"],
                      color: offset() ? ink.accent : ink.muted,
                    }]}
                  >
                    {offset()
                      ? (offset() > 0 ? "+" : "−") + (Math.abs(offset()) / 1000).toFixed(2) + " s"
                      : "IN SYNC"}
                  </Text>
                  <Circle
                    id="lyrics-later"
                    icon="right"
                    size={14}
                    label="Show the lyrics later"
                    press={() => shiftLyrics(p.id, offset() + step)}
                  />
                </View>
              )
              : null}
            <List
              ref={(v) => {
                list = v;
              }}
              each={lines()}
              style={{ flex: 1 }}
              estimatedItemSize={54}
              keyExtractor={(_, index) => p.id + "-" + index}
              onScroll={readAhead}
            >
              {(line, index) =>
                line().at_ms == null
                  ? (
                    <Text style={[type.body, { fontSize: 18, lineHeight: 28, paddingVertical: 5 }]}>
                      {line().text}
                    </Text>
                  )
                  : (
                    <Tap
                      id={"lyric-" + index()}
                      label={"Play from " + line().text}
                      press={() => seek(Math.max(0, line().at_ms! + offset()) / 1000)}
                      selected={current() === index()}
                      hover={{ backgroundColor: ink.raised }}
                      style={{
                        borderRadius: radius.card,
                        paddingHorizontal: 10,
                        paddingVertical: 12,
                      }}
                    >
                      {/* Sung lines fade back so the current one stands out. */}
                      <Text
                        style={[type.section, {
                          color: current() === index() ? ink.accent : ink.secondary,
                          opacity: current() === index() ? 1 : index() < current() ? 0.45 : 0.8,
                          transitionProperty: "opacity",
                          transitionDuration: reduceMotion() ? 0 : 300,
                        }]}
                      >
                        {line().text}
                      </Text>
                    </Tap>
                  )}
            </List>
            {!following() && current() >= 0
              ? (
                <View
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 12,
                    alignItems: "center",
                  }}
                >
                  <Button
                    id="lyrics-follow"
                    small
                    label="Back to the current line"
                    press={follow}
                  />
                </View>
              )
              : null}
          </View>
        )
        : <Text style={type.body}>Loading lyrics…</Text>}
    </View>
  );
}
