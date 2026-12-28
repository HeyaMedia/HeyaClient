import { Colors, smooth } from "../scenes/colors";
import { dice, type Grid, type Heard, type Rgb } from "../scenes/music";
import type { Living, Start } from "../scenes/Scene";
import { Show } from "./show";
import { uniformsOf } from "./uniforms";

/** Meters from one gate to the next: fourteen stalls, so that posts and ropes stay in step. */
export const STREET = 37.8;
/** Seconds of the walk to the next street, and in which the weather comes or goes. */
const WALK = 50;
const WEATHER = 60;
/** Seconds after which something changes: with the next song, or at the latest without one. */
const EARLY = 15 * 60;
const LATE = 20 * 60;

/**
 * One evening at the festival. It has a clock and a place of its own, which no
 * song touches: a song brings its beats and its colors, and the evening goes on.
 */
export class Evening implements Living {
  readonly show: Show;
  readonly colors: Colors;
  /** Tells stalls and people of this evening from those of others. */
  readonly seed: number;
  readonly hills: number;
  /** Seconds. */
  time: number;
  /** Meters walked down the street. */
  way = 0;
  /** From -1 for snow over 0 for clear to 1 for rain. */
  weather: number;
  private wanted: number;
  private readonly moonlit: boolean;
  private readonly roll: () => number;
  private streets = 0;
  private walked = 1;
  private since = 0;

  private readonly month: number;

  constructor({ seed, month, colors, calm }: Start) {
    this.month = month;
    this.roll = dice(seed ^ 0x5f3759df);
    this.seed = seed % 997;
    this.time = 20 + this.roll() * 40;
    this.hills = 0.7 + this.roll() * 0.7;
    this.moonlit = this.roll() < 0.6;
    this.weather = this.wanted = this.roll() < 0.16 ? this.falls() : 0;
    this.colors = new Colors(colors);
    this.show = new Show(seed, () => this.colors.now, undefined, calm);
  }

  set calm(calm: boolean) {
    this.show.calm = calm;
  }

  follow(grid: Grid) {
    this.show.follow(grid);
  }

  know(peaks: readonly number[], length: number) {
    this.show.know(peaks, length);
  }

  uniforms() {
    return uniformsOf(this, this.show.calm ? 0 : 0.42 * Math.sin(this.time * 0.05));
  }

  private falls() {
    return this.month === 11 || this.month < 2 ? -1 : 1;
  }

  /** The moon hides while it rains or snows. */
  get moon() {
    return this.moonlit ? 1 - Math.abs(this.weather) : 0;
  }

  /** The next song. What burns in the sky burns on. */
  song(grid?: Grid) {
    this.show.next(grid);
    if (this.since > EARLY) this.change();
  }

  /** A moment with music, or without it when nothing is heard. */
  step(dt: number, colors: readonly Rgb[], heard?: Heard) {
    this.time += dt;
    this.since += dt;
    this.colors.step(dt, colors);
    if (heard) this.show.step(dt, heard);
    else this.show.rest(dt);
    if (this.since > LATE) this.change();
    const by = dt / WEATHER;
    this.weather += Math.max(-by, Math.min(by, this.wanted - this.weather));
    if (this.walked < 1) {
      this.walked = Math.min(1, this.walked + dt / WALK);
      this.way = (this.streets - 1 + smooth(this.walked)) * STREET;
    }
  }

  /** Something else for a while: the next street, or other weather. */
  change() {
    this.since = 0;
    if (this.wanted) this.wanted = 0;
    else if (this.show.calm || this.roll() < 0.3) this.wanted = this.falls();
    else this.walk();
  }

  /** Goes through the gate at the end into the next street. */
  walk() {
    if (this.walked < 1) return;
    this.streets++;
    this.walked = 0;
  }
}
