import { type Accessor, computed, effect, linkedSignal, Text, View } from "nsh";
import { subtitleSize } from "../store";
import { ink, type } from "../theme";

interface Cue {
  start_ms: number;
  end_ms: number;
  text: string;
}

function isCue(value: unknown): value is Cue {
  if (!value || typeof value !== "object") return false;
  const { start_ms, end_ms, text } = value as Cue;
  return Number.isSafeInteger(start_ms) && start_ms >= 0 &&
    Number.isSafeInteger(end_ms) && end_ms > start_ms && typeof text === "string";
}

/** The server orders cues by start time. All overlapping cues remain visible in that order. */
export function captionText(cues: readonly Cue[], fileTimeMs: number) {
  const lines: string[] = [];
  for (const cue of cues) {
    if (cue.start_ms > fileTimeMs) break;
    if (fileTimeMs < cue.end_ms) lines.push(cue.text);
  }
  return lines.join("\n");
}

export function Captions(p: {
  url: Accessor<string | undefined>;
  fileTime: Accessor<number | null>;
  height: Accessor<number>;
  controlsInset: Accessor<number>;
}) {
  const loaded = linkedSignal<{ url: string; cues: Cue[] } | undefined>(() => {
    p.url();
    return undefined;
  });
  effect(() => {
    const url = p.url();
    if (!url) return;
    const abort = new AbortController();
    void (async () => {
      const response = await fetch(url, { signal: abort.signal, redirect: "error" });
      if (!response.ok) return;
      const cues: unknown = await response.json();
      if (!abort.signal.aborted && Array.isArray(cues) && cues.every(isCue)) {
        loaded.set({ url, cues });
      }
    })().catch(() => {
      // The video remains playable if the subtitle request fails.
    });
    return () => abort.abort();
  });
  const text = computed(() => {
    const data = loaded();
    const time = p.fileTime();
    return data && data.url === p.url() && time != null ? captionText(data.cues, time * 1000) : "";
  });
  const size = () => {
    const scale = Math.max(0.65, (p.height() || 720) / 720);
    return Math.round({ Small: 17, Medium: 22, Large: 30 }[subtitleSize()] * scale);
  };
  return (
    <>
      {text()
        ? (
          <View
            testID="web-captions"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              left: "6%",
              right: "6%",
              bottom: Math.max(12, Math.round(p.height() * 0.035)) + p.controlsInset(),
              alignItems: "center",
              pointerEvents: "none",
            }}
          >
            <Text
              style={[type.section, {
                fontSize: size(),
                lineHeight: Math.round(size() * 1.24),
                color: ink.onArt,
                backgroundColor: ink.darkGlass,
                paddingHorizontal: 10,
                paddingVertical: 5,
                textAlign: "center",
              }]}
            >
              {text()}
            </Text>
          </View>
        )
        : null}
    </>
  );
}
