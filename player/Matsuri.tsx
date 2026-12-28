import { effect, Shader, signal, type StyleProp, untracked, type ViewStyle, windowSize } from "nsh";
import { activeAudio } from "../api/music";
import { t } from "../i18n";
import { length, paused, playing, position } from "../store";
import { reduceMotion } from "../theme";
import { isMusic, nativeActive } from "./engine";
import { matsuriShader } from "./matsuri/scene";
import { type Grid, seedOf, Show } from "./matsuri/show";
import { place, uniformsOf } from "./matsuri/uniforms";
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
  const id = () => playing()?.id ?? "";
  const fresh = () => {
    const song = playing();
    const start = song && activeAudio()?.item.id === song.serverAudio?.id
      ? activeAudio()?.beats?.start
      : undefined;
    const grid: Grid | undefined = start?.beat_ms
      ? { bar: start.bar_ms / 1000, beat: start.beat_ms / 1000 }
      : undefined;
    const seed = seedOf(song?.id ?? "heya");
    return {
      show: new Show(seed, () => untracked(colors), grid, reduceMotion()),
      seed: seed % 997,
      place: place(seed, new Date().getMonth()),
      grid: !!grid,
    };
  };
  let festival = untracked(fresh);
  // The street goes on in its own time, also from one song to the next.
  let time = 20 + Math.random() * 40;
  let at = untracked(position);
  let scale = 1;
  let slow = 0;

  effect(() => {
    id();
    reduceMotion();
    untracked(() => {
      festival = fresh();
      at = position();
    });
  });
  // The beats come with the answer of the server, a moment after the song.
  effect(() => {
    const beats = activeAudio()?.beats?.start;
    if (beats && !festival.grid) untracked(() => (festival = fresh()));
    const peaks = p.peaks();
    const seconds = length();
    if (peaks.length && seconds) festival.show.know(peaks, seconds);
  });

  visualizerFrames((elapsed, reduced) => {
    const { show } = festival;
    const sounds = isMusic(playing()) && !paused();
    time += elapsed;
    if (sounds) {
      // The player tells its place a few times a second; between them this counts on.
      at += elapsed;
      const told = position();
      if (Math.abs(told - at) > 0.35) at = told;
      else at += (told - at) * 0.04;
      show.step(elapsed, { at, length: length(), ...heard() });
    } else show.rest(elapsed);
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
    return uniformsOf(festival.show, {
      time,
      seed: festival.seed,
      place: festival.place,
      colors: colors(),
      sway: reduceMotion() ? 0 : 0.42 * Math.sin(time * 0.05),
    });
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
