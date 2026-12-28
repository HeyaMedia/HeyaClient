import { follow, type Heard, type Moment } from "../scenes/music";
import type { Start } from "../scenes/Scene";
import { World } from "../scenes/world";

const BEAMS = 14;
const BANDS = 32;
/** No lamp turns quicker, in radians a second. */
const FASTEST = 3.6;
/** What the lamps do together. Each lasts some bars. */
const FIGURES = ["fan", "cross", "wave", "circle", "rows", "sky"] as const;
type Figure = (typeof FIGURES)[number];

type Beam = { x: number; y: number; at: number; v: number; power: number };

const ease = (now: number, to: number, dt: number, rate: number) => follow(now, to, dt, rate, rate);

/**
 * Where the three screens are in the box, a little larger than they are. The
 * middle, the size and the closer look are the same as in the shader.
 */
export function screens(aspect: number) {
  const zoom = Math.min(1.12, Math.max(0.5, aspect / 1.6));
  const part = (x: number, y: number, wide: number, high: number) => {
    const [w, h] = [wide + 0.012, high + 0.012];
    const middle = (y + 0.02 + 0.09 * (1 / zoom - 1)) * zoom - 0.02;
    return {
      x: 0.5 + (x - w) * zoom / aspect,
      y: 0.5 - middle - h * zoom,
      width: 2 * w * zoom / aspect,
      height: 2 * h * zoom,
    };
  };
  return [
    part(0, 0.125, 0.185, 0.185),
    part(-0.665, 0.09, 0.078, 0.105),
    part(0.665, 0.09, 0.078, 0.105),
  ];
}

/** The show of one evening. */
export class Concert extends World {
  readonly beams: Beam[] = [];
  readonly bands: number[] = Array(BANDS).fill(0);
  /** 0 to 1: raised hands, phones with their lamps on, and how high the crowd jumps now. */
  hands = 0;
  phones = 0;
  hop = 0;
  /** Seconds since paper was shot into the air. */
  paper = 99;
  flames = 0;
  blinder = 0;
  beat = 0;
  laser = { at: 0, gap: 0.16, power: 0 };
  /** What the walls of lamps show, 0 to 3. */
  wall = 0;
  private figure: Figure = "fan";
  private bars = 0;
  private count = 0;
  private quiet = 0;
  private jump = 99;
  private long = 0.5;

  constructor(start: Start) {
    super(start, 0.1);
    for (let i = 0; i < BEAMS; i++) {
      const x = (i - (BEAMS - 1) / 2) * 0.112;
      this.beams.push({ x, y: 0.342 - 0.1 * x * x, at: 0, v: 0, power: 0.2 });
    }
  }

  protected live(dt: number, moments: readonly Moment[], heard?: Heard) {
    const { energy, build, music } = { ...this.music, music: this.music };
    this.jump += dt;
    for (const moment of moments) {
      if (moment.kind === "end") continue;
      const drop = moment.kind === "drop";
      if (this.jump > 0.25 && this.jump < 1.2) this.long += (this.jump - this.long) * 0.3;
      this.jump = -moment.wait;
      this.count++;
      this.beat = Math.max(
        this.beat,
        (drop ? 1 : moment.place === 0 ? 0.8 : 0.5) * (0.35 + 0.65 * energy),
      );
      if (drop) this.drop(music.flash(moment.wait));
      else if (moment.place === 0 && ++this.bars % (energy > 0.6 ? 4 : 8) === 0) this.next();
      // On each beat another part of the lamps is bright.
      for (let i = 0; i < BEAMS; i++) {
        const turn = this.figure === "rows" ? i % 2 === this.count % 2 : (i + this.count) % 4 !== 0;
        if (turn) this.beams[i].power = Math.max(this.beams[i].power, 0.45 + 0.75 * energy);
      }
    }
    this.quiet = energy < 0.32 ? this.quiet + dt : 0;
    const ballad = this.quiet > 6 && build < 0.12;
    this.phones = ease(this.phones, ballad ? 1 : 0, dt, ballad ? 0.35 : 1.5);
    const wish = Math.max(build * 1.05, this.paper < 6 ? 0.95 : 0, energy > 0.72 ? 0.5 : 0) *
      (heard ? 1 : 0);
    this.hands = follow(this.hands, ballad ? 0 : wish, dt, 1.7, 0.6);
    // One jump lasts a beat: up, and down again in time for the next.
    const u = Math.min(1, Math.max(0, this.jump / this.long));
    const high = (this.calm ? 0.15 : 0.25 + 0.75 * energy) * (1 - 0.6 * build) * (1 - this.phones);
    this.hop = this.jump < this.long ? 4 * u * (1 - u) * high : ease(this.hop, 0, dt, 8);
    this.beat = ease(this.beat, 0, dt, 5);
    this.blinder = ease(this.blinder, 0, dt, 3.4);
    this.flames = follow(this.flames, this.paper < 1.5 && !this.calm ? 1 : 0, dt, 14, 3.2);
    this.paper += dt;
    this.wall += (this.bars % 32 / 8 | 0) % 4 > this.wall ? Math.min(dt, 1) : 0;
    const shown = (this.bars % 32 / 8 | 0) % 4;
    this.wall = shown < this.wall - 1 ? 0 : Math.min(this.wall, shown + 0.0001);
    for (let i = 0; i < BANDS; i++) {
      const from = heard?.bands
        ? heard.bands[Math.floor(i * 1.6)] ?? 0
        : (heard?.mid ?? 0) * (1 - i / 50);
      this.bands[i] = follow(this.bands[i], from, dt, 22, 6);
    }

    const pace = (0.25 + 0.75 * energy) * (this.calm ? 0.5 : 1);
    this.beams.forEach((beam, i) => {
      const goal = build > 0.25 ? this.gather(i, build) : this.aim(i, pace);
      // Heavy lamps on a yoke: quick, but never with a jerk.
      const swing = 26 + 30 * energy;
      beam.v += ((goal - beam.at) * swing - beam.v * 9) * dt;
      beam.v = Math.min(FASTEST, Math.max(-FASTEST, beam.v));
      beam.at += beam.v * dt;
      const rest = heard ? 0.12 + 0.28 * energy + 0.3 * build : 0.06;
      const few = ballad && i % 3 !== 1 ? 0.02 : rest;
      beam.power = follow(beam.power, few, dt, 6, 3.6 - 1.6 * energy);
    });
    const on = !ballad && heard && build < 0.3 && (energy > 0.62 || this.paper < 12)
      ? 0.35 + 0.65 * energy
      : 0;
    const l = this.laser;
    l.power = follow(l.power, on * (this.calm ? 0.5 : 1), dt, 5, 2.5);
    l.at = 0.5 * Math.sin(this.time * 0.5 * (this.calm ? 0.4 : 1)) + 0.12;
    l.gap = 0.1 + 0.075 * (0.5 + 0.5 * Math.sin(this.time * 0.37)) + 0.03 * this.beat;
  }

  private drop(bright: boolean) {
    this.paper = this.calm ? 99 : 0;
    if (bright && !this.calm) this.blinder = 0.55;
    this.next();
    for (const beam of this.beams) beam.power = 1.3;
  }

  private next() {
    const others = FIGURES.filter((one) => one !== this.figure);
    this.figure = others[Math.floor(this.roll() * others.length)];
  }

  /** Where lamp `i` looks: 0 is straight down, and more is to the right. */
  private aim(i: number, pace: number) {
    const x = (i - (BEAMS - 1) / 2) / ((BEAMS - 1) / 2);
    const t = this.time * pace * 2;
    switch (this.figure) {
      case "fan":
        return x * (0.75 + 0.4 * Math.sin(t * 0.7));
      case "cross":
        return -x * (0.7 + 0.3 * Math.sin(t * 0.6)) + 0.12 * Math.sin(t);
      case "wave":
        return 0.62 * Math.sin(t * 0.9 + i * 0.55);
      case "circle":
        return 0.5 * Math.sin(t * 1.1 + (i % 2) * Math.PI) + x * 0.35;
      case "rows":
        return (i % 2 ? 1 : -1) * (0.42 + 0.25 * Math.sin(t * 0.5));
      case "sky":
        // Up into the night, out over the crowd.
        return Math.sign(x || 1) * (2.35 - 0.6 * Math.abs(x)) + 0.25 * Math.sin(t * 0.8 + i);
    }
  }

  /** Before a drop all of them slowly come together. */
  private gather(i: number, build: number) {
    const x = (i - (BEAMS - 1) / 2) / ((BEAMS - 1) / 2);
    return -x * 1.05 * build + 0.05 * Math.sin(this.time * (6 + 14 * build) + i) * build;
  }

  uniforms() {
    const { music, colors, laser } = this;
    const [one, two, three] = [0, 1, 2].map((i) =>
      colors.now[i % Math.max(1, colors.now.length)] ?? [0.9, 0.3, 0.8]
    );
    const bands: number[][] = [];
    for (let i = 0; i < BANDS; i += 4) bands.push(this.bands.slice(i, i + 4));
    return {
      box: [0, 0, 1, 1],
      view: [0, 0, 0, 0],
      beams: this.beams.map((b) => [b.x, b.y, b.at, b.power]),
      bands,
      now: [this.time, this.seed, this.calm ? 1 : 0, music.energy],
      sound: [music.bass, music.mid, music.high, this.beat],
      crowd: [this.hands, this.phones, this.hop, this.wall],
      drop: [this.blinder, this.paper, this.flames, music.build],
      laser: [laser.at, laser.gap, laser.power, 0],
      one: [...one, 0],
      two: [...two, 0],
      three: [...three, 0],
    };
  }
}
