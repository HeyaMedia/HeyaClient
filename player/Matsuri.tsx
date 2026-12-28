import { effect, Shader, signal, type StyleProp, untracked, type ViewStyle, windowSize } from "nsh";
import { activeAudio } from "../api/music";
import { t } from "../i18n";
import { length, paused, playing, position } from "../store";
import { reduceMotion } from "../theme";
import { isMusic, nativeActive } from "./engine";
import { matsuriShader } from "./matsuri/scene";
import { Evening } from "./matsuri/evening";
import { type Grid, seedOf } from "./matsuri/show";
import { uniformsOf } from "./matsuri/uniforms";
import { soundBands, visualizerFrames, visualizerPalette } from "./VisualizerModes";

/** Points of the picture that are worked out for each frame at most. It is stretched from there. */
const MOST_PIXELS = 1_500_000;
const LEAST_SCALE = 0.3;

const mean = (values: number[], from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += values[i] ?? 0;
  return sum / (to - from);
};

/** What the engine hears now, or a steady beat where none plays. */
function heard() {
  if (nativeActive()) {
    const bands = soundBands(64);
    return { bass: mean(bands, 0, 12), mid: mean(bands, 20, 42), high: mean(bands, 44, 64) };
  }
  const at = position();
  const beat = (at * 2) % 1;
  const swell = 0.55 + 0.45 * Math.sin(at / 9);
  return {
    bass: swell * (0.25 + 0.65 * Math.exp(-beat * 7)),
    mid: swell * (0.3 + 0.5 * Math.exp(-((at + 0.5) % 1) * 9)),
    high: swell * (0.2 + 0.35 * Math.exp(-((at * 4) % 1) * 6)),
  };
}

const begin = () => {
  // A night belongs to the day on which it began.
  const day = new Date(Date.now() - 12 * 3_600_000);
  return new Evening(
    seedOf(day.toDateString()),
    day.getMonth(),
    visualizerPalette().fires,
    reduceMotion(),
  );
};
/** The evening goes on where it was when the visualizer opens again. */
let evening: { day: string; it: Evening } | undefined;
const tonight = () => {
  const day = new Date(Date.now() - 12 * 3_600_000).toDateString();
  if (evening?.day !== day) evening = { day, it: begin() };
  return evening.it;
};

/** The festival: stalls, people and lanterns under fireworks that the music sets off. */
export function Matsuri(p: {
  /** The loudness of the song from start to end, 0 to 1, once it is known. */
  peaks: () => number[];
  style?: StyleProp<ViewStyle>;
  /** A small picture for choosing, which needs few points. */
  small?: boolean;
}) {
  const tick = signal(0);
  const colors = () => visualizerPalette().fires;
  const evening = p.small ? untracked(() => begin()) : untracked(tonight);
  let song = untracked(() => playing()?.id);
  let grid = false;
  let at = untracked(position);
  let scale = 1;
  let slow = 0;

  effect(() => {
    evening.show.calm = reduceMotion();
  });
  // A song brings its beats and its waveform, a moment after it starts. The street goes on.
  effect(() => {
    const now = playing();
    const start = now && activeAudio()?.item.id === now.serverAudio?.id
      ? activeAudio()?.beats?.start
      : undefined;
    const beats: Grid | undefined = start?.beat_ms
      ? { bar: start.bar_ms / 1000, beat: start.beat_ms / 1000 }
      : undefined;
    const peaks = p.peaks();
    const seconds = length();
    if (now?.id !== song) {
      song = now?.id;
      grid = false;
      at = untracked(position);
      evening.song(beats);
    } else if (beats && !grid) evening.show.follow(beats);
    grid ||= !!beats;
    evening.show.know(peaks, seconds);
  });

  visualizerFrames((elapsed, reduced) => {
    const sounds = isMusic(playing()) && !paused();
    if (sounds) {
      // The player tells its place a few times a second; between them this counts on.
      at += elapsed;
      const told = position();
      if (Math.abs(told - at) > 0.35) at = told;
      else at += (told - at) * 0.04;
      evening.step(elapsed, colors(), { at, length: length(), ...heard() });
    } else evening.step(elapsed, colors());
    // A computer that cannot keep up gets fewer points, before it drops frames for long.
    if (!reduced) {
      slow = Math.max(0, slow + (elapsed > 0.024 ? 1 : -0.25));
      if (slow > 20 && scale > 0.5) {
        scale -= 0.15;
        slow = 0;
      }
    }
    tick.update((n) => n + 1);
    // People walk on while the song waits, but nothing moves for those who want it still.
    return sounds || !reduced;
  });

  const renderScale = () => {
    if (p.small) return 0.75;
    const size = windowSize();
    const pixels = size.width * size.height * 4;
    tick();
    return Math.max(LEAST_SCALE, Math.min(1, Math.sqrt(MOST_PIXELS / Math.max(1, pixels)) * scale));
  };
  const uniforms = () => {
    tick();
    return uniformsOf(evening, reduceMotion() ? 0 : 0.42 * Math.sin(evening.time * 0.05));
  };
  return (
    <Shader
      source={matsuriShader}
      paused
      accessible={!p.small}
      accessibilityLabel={t("Matsuri visualizer")}
      renderScale={renderScale()}
      uniforms={uniforms()}
      style={[{ pointerEvents: "none" }, p.style]}
    />
  );
}
