import { dice, type Grid, type Heard, type Rgb, Show } from "./show";

/** Meters from one gate to the next. Eleven strings of lanterns fit in, so that they stay in step. */
export const STREET = 37.4;
/** Seconds of the walk to the next street, and in which the weather comes or goes. */
const WALK = 50;
const WEATHER = 60;
/** Seconds in which the colors go over to the next cover. */
const BLEND = 5;
/** A cover's colors come in two steps, first Heya's own. Only what stays this long counts. */
const SETTLE = 0.6;
/** Seconds after which something changes: with the next song, or at the latest without one. */
const EARLY = 15 * 60;
const LATE = 20 * 60;

const same = (a: readonly Rgb[], b: readonly Rgb[]) =>
  a.length === b.length && a.every((c, i) => c.every((v, j) => Math.abs(v - b[i][j]) < 1e-4));
const smooth = (x: number) => x * x * (3 - 2 * x);

/** Colors that go over to the next cover's by degrees. */
export class Colors {
  now: readonly Rgb[];
  private from: readonly Rgb[];
  private to: readonly Rgb[];
  private done = 1;
  private waiting = 0;

  constructor(first: readonly Rgb[]) {
    this.now = this.from = this.to = first;
  }

  step(dt: number, wanted: readonly Rgb[]) {
    if (same(wanted, this.to)) this.waiting = 0;
    else {
      this.waiting += dt;
      if (this.waiting >= SETTLE) {
        this.from = this.now;
        this.to = wanted;
        this.done = this.waiting = 0;
      }
    }
    if (this.done >= 1) return;
    this.done = Math.min(1, this.done + dt / BLEND);
    const by = smooth(this.done);
    const at = (all: readonly Rgb[], i: number) => all[i % Math.max(1, all.length)] ?? [1, 1, 1];
    this.now = this.to.map((_, i) => {
      const [a, b] = [at(this.from, i), at(this.to, i)];
      return [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * by) as unknown as Rgb;
    });
  }
}

/**
 * One evening at the festival. It has a clock and a place of its own, which no
 * song touches: a song brings its beats and its colors, and the evening goes on.
 */
export class Evening {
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

  /** `month` runs from 0. */
  constructor(seed: number, private month: number, first: readonly Rgb[], calm = false) {
    this.roll = dice(seed ^ 0x5f3759df);
    this.seed = seed % 997;
    this.time = 20 + this.roll() * 40;
    this.hills = 0.7 + this.roll() * 0.7;
    this.moonlit = this.roll() < 0.6;
    this.weather = this.wanted = this.roll() < 0.16 ? this.falls() : 0;
    this.colors = new Colors(first);
    this.show = new Show(seed, () => this.colors.now, undefined, calm);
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
