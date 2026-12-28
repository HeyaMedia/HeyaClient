import { Colors } from "./colors";
import { dice, type Grid, type Heard, type Moment, Music, type Rgb } from "./music";
import type { Living, Start } from "./Scene";

/**
 * The beginning of a scene: a clock that no song restarts, colors that blend and
 * the music. A scene adds what lives in it.
 */
export abstract class World implements Living {
  /** Below 997, so that a shader can count with it. */
  readonly seed: number;
  readonly month: number;
  readonly colors: Colors;
  readonly music: Music;
  calm: boolean;
  /** Seconds. */
  time: number;
  protected readonly roll: () => number;

  /** `lead` is how many seconds before it sounds the scene has to know of a beat. */
  constructor(start: Start, lead = 1) {
    this.roll = dice(start.seed);
    this.seed = start.seed % 997;
    this.month = start.month;
    this.calm = start.calm;
    this.colors = new Colors(start.colors);
    this.music = new Music(lead);
    this.time = 20 + this.roll() * 40;
  }

  song(grid?: Grid) {
    this.music.song(grid);
  }

  follow(grid: Grid) {
    this.music.follow(grid);
  }

  know(peaks: readonly number[], length: number) {
    this.music.know(peaks, length);
  }

  step(dt: number, colors: readonly Rgb[], heard?: Heard) {
    this.time += dt;
    this.colors.step(dt, colors);
    if (heard) this.live(dt, this.music.step(dt, heard), heard);
    else {
      this.music.rest(dt);
      this.live(dt, []);
    }
  }

  /** What happens in one frame. `moments` tells what comes, each thing once. */
  protected abstract live(dt: number, moments: readonly Moment[], heard?: Heard): void;

  abstract uniforms(): ReturnType<Living["uniforms"]>;
}
