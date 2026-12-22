import { type Accessor, computed, effect, linkedSignal, Text, type TextStyle, View } from "nsh";
import { subtitleSize, subtitleStyle } from "../store";
import { ink, type } from "../theme";

// NSH draws only one text shadow. Offset copies give each glyph an even outline.
const outline = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];

export function SubtitleText(p: { text: string; height?: number; testID?: string }) {
  const size = () =>
    Math.round(
      { Small: 17, Medium: 22, Large: 30 }[subtitleSize()] *
        Math.max(0.65, (p.height || 720) / 720),
    );
  const style = () => subtitleStyle() ?? "Box";
  const stroke = () => Math.max(1, size() / 20);
  const font = (): TextStyle => ({
    fontSize: size(),
    lineHeight: Math.round(size() * 1.24),
    textAlign: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
  });
  return (
    <View
      style={{ maxWidth: "100%", backgroundColor: style() === "Box" ? ink.darkGlass : ink.clear }}
    >
      <Each of={style() === "Outline" ? outline : []}>
        {(offset) => (
          <Text
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[type.section, font(), {
              position: "absolute",
              width: "100%",
              left: offset()[0] * stroke(),
              top: offset()[1] * stroke(),
              color: ink.stage,
            }]}
          >
            {p.text}
          </Text>
        )}
      </Each>
      <Text testID={p.testID} style={[type.section, font(), { color: ink.onArt }]}>{p.text}</Text>
    </View>
  );
}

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
            <SubtitleText text={text()} height={p.height()} />
          </View>
        )
        : null}
    </>
  );
}
