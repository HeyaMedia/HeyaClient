import { List, Text, View, computed, effect, signal, type ListRef } from "nsh";
import { describe, request, sessionVersion } from "../api/client";
import { Button, Tap } from "../components/Controls";
import { position, seek } from "../store";
import { center, ink, radius, reduceMotion, type } from "../theme";

interface Line {
  at_ms: number | null;
  text: string;
}

// The server parses and orders the lines. Only the playhead moves here.
export function Lyrics(p: { id: string }) {
  const lines = signal<Line[]>([]);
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
    void request<Line[]>("GET", "/v1/items/" + encodeURIComponent(id) + "/lyrics").then(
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
  const current = computed(() => {
    const data = lines();
    if (data[0]?.at_ms == null) return -1;
    const time = Math.round(position() * 1000);
    let low = 0;
    let high = data.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (data[mid].at_ms! <= time) low = mid + 1;
      else high = mid;
    }
    return low - 1;
  });
  effect(() => {
    const index = current();
    if (index >= 0) list?.scrollToIndex({ index, viewPosition: 0.4, animated: !reduceMotion() });
  });
  return (
    <View style={{ flex: 1, minHeight: 0, alignSelf: "stretch" }}>
      {problem() ? (
        <View style={[center, { gap: 12, flex: 1 }]}>
          <Text style={type.body}>{problem()}</Text>
          <Button small label="Retry" press={() => retry.update((n) => n + 1)} />
        </View>
      ) : lines().length ? (
        <List
          ref={(v) => {
            list = v;
          }}
          each={lines()}
          style={{ flex: 1 }}
          estimatedItemSize={54}
          keyExtractor={(_, index) => p.id + "-" + index}
        >
          {(line, index) =>
            line().at_ms == null ? (
              <Text style={[type.body, { fontSize: 18, lineHeight: 28, paddingVertical: 5 }]}>{line().text}</Text>
            ) : (
              <Tap
                id={"lyric-" + index()}
                label={"Play from " + line().text}
                press={() => seek(line().at_ms! / 1000)}
                selected={current() === index()}
                hover={{ backgroundColor: ink.raised }}
                style={{ borderRadius: radius.card, paddingHorizontal: 10, paddingVertical: 12 }}
              >
                <Text style={[type.section, { color: current() === index() ? ink.accent : ink.secondary }]}>
                  {line().text}
                </Text>
              </Tap>
            )
          }
        </List>
      ) : (
        <Text style={type.body}>Loading lyrics…</Text>
      )}
    </View>
  );
}
