import {
  computed,
  effect,
  type JSX,
  Shader,
  signal,
  type StyleProp,
  untracked,
  View,
  type ViewStyle,
  windowSize,
} from "nsh";
import { activeAudio } from "../../api/music";
import { length, paused, playing, position } from "../../store";
import { fill, reduceMotion } from "../../theme";
import { isMusic, nativeActive } from "../engine";
import { soundBands, visualizerFrames, visualizerPalette } from "../VisualizerModes";
import { type Grid, type Heard, type Rgb, seedOf } from "./music";

/** Points of the picture that are worked out for each frame at most. It is stretched from there. */
const MOST_PIXELS = 1_500_000;
const LEAST_SCALE = 0.3;
/** Seconds between the frames of a small picture, which is only for choosing. */
const SMALL_FRAME = 0.12;

/** What a new scene starts with. */
export type Start = {
  /** The same for a whole evening, whatever song plays. */
  seed: number;
  /** From 0. */
  month: number;
  colors: readonly Rgb[];
  /** Few and soft movements, for those who want less motion. */
  calm: boolean;
};

/**
 * A place that goes on by itself. Songs come and go in it, and none starts it
 * anew. `World` is a good beginning for one.
 */
export interface Living {
  calm: boolean;
  /** Another song plays now. */
  song(grid?: Grid): void;
  /** The beats of the song, when the server tells them later. */
  follow(grid: Grid): void;
  /** The waveform and the seconds of the song, or nothing yet. */
  know(peaks: readonly number[], length: number): void;
  /** One frame. Without `heard` the music waits. */
  step(dt: number, colors: readonly Rgb[], heard?: Heard): void;
  /** The values for the shader. */
  uniforms(): Parameters<typeof Shader>[0]["uniforms"];
}

export type SceneProps = {
  /** The loudness of the song from start to end, 0 to 1, once it is known. */
  peaks: () => number[];
  style?: StyleProp<ViewStyle>;
  /** A small picture for choosing, which needs few points and frames. */
  small?: boolean;
};

/** What layers over a scene get. */
export type Layered<Place extends Living = Living> = {
  it: Place;
  /** Changes with each frame. */
  tick: () => number;
  /** Of the box. Nothing is shown before it is known. */
  size: () => { width: number; height: number };
  small: boolean;
};

const mean = (values: number[], from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += values[i] ?? 0;
  return sum / (to - from);
};

/** What the engine hears now, or a steady beat where none plays. */
function heard() {
  if (nativeActive()) {
    const bands = soundBands(64);
    return { bass: mean(bands, 0, 12), mid: mean(bands, 20, 42), high: mean(bands, 44, 64), bands };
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

/** A night belongs to the day on which it began. */
const today = () => new Date(Date.now() - 12 * 3_600_000);
const start = (): Start => ({
  seed: seedOf(today().toDateString()),
  month: today().getMonth(),
  colors: visualizerPalette().fires,
  calm: reduceMotion(),
});
/** Each scene goes on where it was when it is chosen again on the same evening. */
const living = new Map<string, { day: string; it: Living }>();
function tonight(name: string, begin: (start: Start) => Living) {
  const day = today().toDateString();
  const known = living.get(name);
  if (known?.day === day) return known.it;
  const it = begin(start());
  living.set(name, { day, it });
  return it;
}

/** Draws a scene and brings it the music. It gives up points of the picture before it gets slow. */
export function Scene<Place extends Living>(
  p: SceneProps & {
    name: string;
    label: string;
    source: string;
    begin: (start: Start) => Place;
    /** What lies over the picture, in the same box. */
    layers?: (scene: Layered<Place>) => JSX.Element;
  },
) {
  const tick = signal(0);
  const colors = () => visualizerPalette().fires;
  const it = untracked(() => p.small ? p.begin(start()) : tonight(p.name, p.begin) as Place);
  let song = untracked(() => playing()?.id);
  let grid = false;
  let at = untracked(position);
  let scale = 1;
  let slow = 0;
  let saved = 0;

  effect(() => {
    it.calm = reduceMotion();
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
      it.song(beats);
    } else if (beats && !grid) it.follow(beats);
    grid ||= !!beats;
    it.know(peaks, seconds);
  });

  visualizerFrames((frame, reduced) => {
    const sounds = isMusic(playing()) && !paused();
    saved += frame;
    if (p.small && saved < SMALL_FRAME) return sounds || !reduced;
    const elapsed = saved;
    saved = 0;
    if (sounds) {
      // The player tells its place a few times a second; between them this counts on.
      at += elapsed;
      const told = position();
      if (Math.abs(told - at) > 0.35) at = told;
      else at += (told - at) * 0.04;
      it.step(elapsed, colors(), { at, length: length(), ...heard() });
    } else it.step(elapsed, colors());
    // A computer that cannot keep up gets fewer points, before it drops frames for long.
    if (!reduced && !p.small) {
      slow = Math.max(0, slow + (elapsed > 0.024 ? 1 : -0.25));
      if (slow > 20 && scale > 0.5) {
        scale -= 0.15;
        slow = 0;
      }
    }
    tick.update((n) => n + 1);
    // The place lives on while the song waits, but nothing moves for those who want it still.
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
    return it.uniforms();
  };
  const layers = p.layers;
  const size = signal({ width: 0, height: 0 });
  const measured = computed(() => size().height > 0);
  const picture = (style: StyleProp<ViewStyle>) => (
    <Shader
      source={p.source}
      paused
      accessible={!p.small}
      accessibilityLabel={p.label}
      renderScale={renderScale()}
      uniforms={uniforms()}
      style={[{ pointerEvents: "none" }, style]}
    />
  );
  if (!layers) return picture(p.style);
  return (
    <View
      onLayout={(e) => size.set(e.bounds.size)}
      style={[{ pointerEvents: "none", overflow: "hidden" }, p.style]}
    >
      {picture(fill)}
      {measured() ? layers({ it, tick, size, small: !!p.small }) : null}
    </View>
  );
}
