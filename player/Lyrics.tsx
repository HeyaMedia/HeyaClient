import { cleanup, computed, effect, List, type ListRef, signal, Text, View } from "nsh";
import { describe, request, type Schema, sessionVersion } from "../api/client";
import { Button, Tap } from "../components/Controls";
import { position, seek } from "../store";
import { center, ink, radius, reduceMotion, type } from "../theme";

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
                      press={() => seek(line().at_ms! / 1000)}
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
