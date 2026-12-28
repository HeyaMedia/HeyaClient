/**
 * Decides what happens at the festival: which rocket goes up when, so that it
 * opens on the beat, and how the street is lit. It draws nothing and knows no
 * player, so a test can run a whole song through it.
 */

import {
  BeatClock,
  dice,
  Flashes,
  follow,
  type Grid,
  type Heard,
  plan,
  type Rgb,
} from "../scenes/music";

/** 0 chrysanthemum, 1 peony, 2 willow, 3 crackle, 4 ring. */
export type Kind = 0 | 1 | 2 | 3 | 4;

export type Shell = {
  /** Where it opens: across from -1 to 1, and up from the horizon to 1. */
  x: number;
  y: number;
  /** Across, on the ground. */
  from: number;
  size: number;
  /** Seconds since it opened. Below 0 it still rises. */
  age: number;
  life: number;
  kind: Kind;
  color: Rgb;
  second: Rgb;
  seed: number;
  /** How much it lights the street. */
  light: number;
};

export const SHELLS = 12;
/** Seconds that a rocket rises. */
export const RISE = 1.15;
const GOLD: Rgb = [1, 0.72, 0.32];
const SILVER: Rgb = [0.86, 0.91, 1];

export class Show {
  readonly shells: Shell[] = [];
  /** What the fireworks throw on the street, and from which side. */
  light: [number, number, number] = [0, 0, 0];
  side = 0;
  bass = 0;
  high = 0;
  /** How much goes on, from 0 for lanterns and fireflies to 1 for a full sky. */
  energy = 0;
  /** Smoke that hangs in the sky. */
  smoke = 0;
  /** A step of the crowd on a strong beat, from 1 down to 0. */
  bob = 0;

  private roll: () => number;
  private clock: BeatClock;
  private drops: number[] = [];
  private loud: (at: number) => number | undefined = () => undefined;
  private asked = -1;
  /** Seconds that this show has run, whatever song plays. The flashes keep their distance by it. */
  private ran = 0;
  private flashes = new Flashes();
  private crackled = -1;
  private midMean = 0;
  private peak = 0.25;
  private before = -1;
  private beats = 0;
  private quietSince = 0;
  private willowed = -10;
  private ended = false;
  /** When the last big one of a song went up, and whether the next song still has to answer it. */
  private crowned = -100;
  private answers = false;
  private left = Infinity;

  constructor(
    seed: number,
    private colors: () => readonly Rgb[],
    grid?: Grid,
    /** Fewer and softer, without flashes. */
    public calm = false,
  ) {
    this.roll = dice(seed);
    this.clock = new BeatClock(grid);
  }

  /** The next song. The sky and the street stay as they are; only what this one told is forgotten. */
  next(grid?: Grid) {
    // Mixed into the next, a song gives its last big one now.
    if (!this.ended && this.left < 15) this.crown();
    this.answers = this.ran - this.crowned < 9;
    this.clock = new BeatClock(grid);
    this.drops = [];
    this.loud = () => undefined;
    this.asked = this.crackled = this.before = -1;
    this.quietSince = 0;
    this.willowed = -10;
    this.ended = false;
    this.left = Infinity;
  }

  /** The beats that the server measured, which come a moment after the song. */
  follow(grid: Grid) {
    this.clock = new BeatClock(grid);
  }

  private crown() {
    this.ended = true;
    this.crowned = this.ran;
    this.send(RISE, 2, 1, { x: 0, y: 0.72 });
  }

  /** The waveform of the song, once it is there. */
  know(peaks: readonly number[], length: number) {
    const known = plan(peaks, length);
    this.drops = known.drops;
    this.loud = known.loud;
  }

  /** The time without music: what is in the sky burns out. */
  rest(dt: number) {
    this.burn(dt);
    this.bass = follow(this.bass, 0, dt, 20, 3);
    this.high = follow(this.high, 0, dt, 20, 3);
    this.energy = follow(this.energy, 0, dt, 1, 0.5);
  }

  step(dt: number, heard: Heard) {
    const jumped = this.before >= 0 &&
      (heard.at < this.before - 0.5 || heard.at > this.before + 2);
    if (jumped) {
      this.asked = heard.at;
      this.ended = false;
      this.willowed = -10;
    }
    this.left = heard.length > 30 ? heard.length - heard.at : Infinity;
    this.before = heard.at;
    this.burn(dt);
    this.bass = follow(this.bass, heard.bass, dt, 28, 6);
    this.high = follow(this.high, heard.high, dt, 24, 7);
    this.bob *= Math.exp(-dt * 5);
    this.clock.hear(heard.at, heard.bass);

    // How loud it is beside the song itself, or beside the last minutes.
    const live = heard.bass * 0.5 + heard.mid * 0.35 + heard.high * 0.15;
    this.peak = Math.max(live, this.peak * Math.exp(-dt / 60), 0.12);
    const known = this.loud(heard.at + RISE);
    const level = known === undefined ? live / this.peak : known * 0.75 + (live / this.peak) * 0.25;
    const target = Math.max(0, Math.min(1, (level - 0.25) / 0.6));
    this.energy = follow(this.energy, target, dt, 1.6, 0.8);
    if (this.energy > 0.22) this.quietSince = heard.at;

    this.launch(heard);
    this.crackle(dt, heard);
  }

  private burn(dt: number) {
    this.ran += dt;
    const light: [number, number, number] = [0, 0, 0];
    let side = 0;
    let all = 1e-4;
    this.smoke = Math.max(0, this.smoke - dt * 0.035);
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const shell = this.shells[i];
      const rose = shell.age < 0;
      shell.age += dt;
      if (rose && shell.age >= 0) this.smoke = Math.min(1, this.smoke + shell.size * 0.28);
      if (shell.age > shell.life) {
        this.shells.splice(i, 1);
        continue;
      }
      if (shell.age < 0) continue;
      const swell = this.calm ? Math.min(1, shell.age / 0.6) : Math.min(1, shell.age / 0.05);
      const glow = shell.light * swell * Math.exp(-shell.age * (shell.kind === 2 ? 1.1 : 1.8));
      for (let c = 0; c < 3; c++) light[c] += shell.color[c] * glow;
      side += shell.x * glow;
      all += glow;
    }
    const most = Math.max(1, ...light);
    this.light = [light[0] / most, light[1] / most, light[2] / most];
    this.side = side / all;
  }

  private color(): Rgb {
    const all = this.colors();
    const roll = this.roll();
    if (!all.length || roll < 0.2) return GOLD;
    if (roll < 0.28) return SILVER;
    return all[Math.floor(this.roll() * all.length)];
  }

  /** Sends one up that opens after `wait` seconds. Without a place it chooses a free one. */
  private send(
    wait: number,
    kind: Kind,
    size: number,
    at?: { x?: number; y?: number; color?: Rgb },
  ) {
    if (this.shells.length >= SHELLS) return;
    let x = at?.x ?? 0;
    if (at?.x === undefined) {
      let room = -1;
      for (let i = 0; i < 4; i++) {
        const next = (this.roll() * 2 - 1) * 0.82;
        const free = Math.min(2, ...this.shells.map((s) => Math.abs(s.x - next)));
        if (free > room) [x, room] = [next, free];
      }
    }
    const y = at?.y ?? 0.52 + this.roll() * 0.3;
    const bright = this.flashes.allows(this.ran + wait);
    const color = at?.color ?? (kind === 2 ? GOLD : this.color());
    this.shells.push({
      x,
      y,
      from: x * 0.7 + (this.roll() - 0.5) * 0.12,
      size,
      age: -wait,
      life: kind === 2 ? 5.2 : kind === 3 ? 1.1 : 2.3 + size * 1.6,
      kind,
      color,
      second: this.roll() < 0.5 ? GOLD : this.color(),
      seed: Math.floor(this.roll() * 4096),
      light: size * (bright ? 1.5 : 0.35) * (this.calm ? 0.4 : 1),
    });
  }

  private launch(heard: Heard) {
    const { at, length } = heard;
    // A last big one, which opens a moment before the song ends.
    if (length > 30 && at > length - 4.5) {
      if (!this.ended && at < length - 1) {
        this.crown();
      }
      return;
    }
    const drop = this.drops.find((d) => d > at + RISE - 1);
    const until = drop === undefined ? Infinity : drop - at;

    // With no beat to follow, rockets go up in their own time.
    let next = this.clock.next(Math.max(at + RISE * 0.7, this.asked + 0.05));
    if (!next) {
      const pause = 2.6 - this.energy * 1.7;
      if (at + RISE < this.asked + pause) return;
      next = { at: at + RISE, place: this.beats % 4 };
    }
    if (next.at > at + RISE) return;
    this.asked = next.at;
    this.beats++;
    const wait = next.at - at;
    const first = next.place === 0;
    const roll = this.roll();

    if (this.answers) {
      // The first of this song opens in the smoke of the last one's end.
      this.answers = false;
      this.send(wait, 1, 0.6, { x: 0, y: 0.68, color: this.colors()[0] });
      return;
    }
    if (first || next.place === 2) this.bob = Math.max(this.bob, this.energy);
    if (drop !== undefined && next.at > drop - 0.12) {
      // The first beat of the drop: the whole sky at once.
      this.drops = this.drops.filter((d) => d !== drop);
      // The oldest make room for it.
      const burning = this.shells.filter((s) => s.age > 0.25).sort((a, b) => b.age - a.age);
      for (const old of burning.slice(0, this.shells.length + 7 - SHELLS)) {
        this.shells.splice(this.shells.indexOf(old), 1);
      }
      // Its colors are the cover's, one for the middle and one for the sides.
      const [middle, sides] = this.colors();
      this.send(wait, 0, 1, { x: 0, y: 0.74, color: middle });
      if (this.calm) return;
      for (const x of [-0.72, 0.72]) this.send(wait, 0, 0.8, { x, y: 0.6, color: sides ?? middle });
      for (const x of [-0.38, 0.38]) this.send(wait + 0.4, 2, 0.75, { x, y: 0.68 });
      for (const x of [-0.92, 0.92]) this.send(wait + 0.8, 1, 0.6, { x, y: 0.5 });
      return;
    }
    if (this.calm) {
      if (first && this.beats % 8 < 4) this.send(wait, roll < 0.5 ? 2 : 0, 0.55);
      return;
    }
    if (until < 8) {
      // Towards a drop: one a bar, then two, then one on every beat.
      const near = 1 - until / 8;
      // The first ones come only every other bar: until then it is quiet.
      if (
        (first && (near > 0.35 || this.beats % 8 < 4)) || (near > 0.45 && next.place === 2) ||
        near > 0.75
      ) {
        this.send(wait, 1, 0.24 + near * 0.16);
      }
      return;
    }
    if (this.energy < 0.22) {
      if (first && at - this.quietSince > 3 && at - this.willowed > 9) {
        this.willowed = at;
        this.send(wait, 2, 0.62);
      }
      return;
    }
    if (first) {
      const kind: Kind = roll < 0.45 ? 0 : roll < 0.68 ? 2 : roll < 0.86 ? 1 : 4;
      this.send(wait, kind, 0.5 + this.energy * 0.35 + this.roll() * 0.12);
      if (this.energy > 0.75 && roll > 0.6) this.send(wait, 1, 0.42);
    } else if (next.place === 2 ? this.energy > 0.35 : this.energy > 0.6 && roll < 0.55) {
      this.send(wait, roll < 0.7 ? 1 : 4, 0.26 + this.energy * 0.2);
    }
  }

  /** A sharp sound in the middle, such as a snare, crackles at once. */
  private crackle(dt: number, heard: Heard) {
    const sharp = heard.mid * 0.6 + heard.high * 0.4;
    const over = sharp - this.midMean;
    this.midMean = follow(this.midMean, sharp, dt, 6, 6);
    if (this.calm || this.energy < 0.3 || over < 0.13 || heard.at - this.crackled < 0.3) return;
    if (this.shells.length >= SHELLS - 3) return;
    this.crackled = heard.at;
    this.send(0, 3, 0.16 + this.roll() * 0.1, { y: 0.2 + this.roll() * 0.25 });
  }
}
