import { follow, type Heard, type Moment } from "../scenes/music";
import type { Start } from "../scenes/Scene";
import { World } from "../scenes/world";
import { Cat } from "./cat";
import type { Light } from "./catart";

const BULBS = 16;
/** 33⅓ turns a minute, in radians a second. */
const SPEED = (100 / 3 / 60) * 2 * Math.PI;

/** How the room lies in a box. The shader counts the same way. */
export function lies(aspect: number) {
  const zoom = Math.min(1.16, Math.max(0.62, aspect / 1.6));
  const aside = 0.2 * Math.min(1, Math.max(0, (1.4 - aspect) / 0.8));
  const x = (at: number) => 0.5 + (at - aside) * zoom / aspect;
  const y = (at: number) => 0.5 - (at + 0.03 * (1 / zoom - 1)) * zoom;
  const part = (left: number, right: number, low: number, top: number) => ({
    x: Math.max(0, x(left)),
    y: y(top),
    width: Math.max(0.01, Math.min(1, x(right)) - Math.max(0, x(left))),
    height: y(low) - y(top),
  });
  return {
    zoom,
    x,
    y,
    sleeve: part(0.424, 0.668, -0.212, 0.028),
    label: part(0.455, 0.585, -0.352, -0.29),
  };
}

/** One rainy evening. */
export class Room extends World {
  readonly cat: Cat;
  readonly bulbs: number[] = Array(BULBS).fill(0);
  turn = 0;
  speed = 0;
  beat = 0;
  /** Where the first carriage of the small train is. */
  train = 1;
  private toTrain = 14;

  constructor(start: Start) {
    super(start, 0.06);
    this.cat = new Cat(start.seed);
  }

  /** It rains most of the time, and stops now and then. */
  rain() {
    const slow = Math.sin(this.time / 97 + this.seed) +
      0.5 * Math.sin(this.time / 41 + this.seed * 2);
    return Math.min(1, Math.max(0, 0.72 + slow * 0.55));
  }

  /** From the last light of the day, 0, to the night, 1. */
  night() {
    return Math.min(1, Math.max(0, 0.32 + this.time / 1500));
  }

  /** The light that falls on the cat. */
  light(): Light {
    const night = this.night();
    return {
      tint: [0.86 - 0.05 * night, 0.71 - 0.07 * night, 0.7 - 0.09 * night],
      lamp: [1, 0.76, 0.46],
      window: [0.62 - 0.3 * night, 0.6 - 0.25 * night, 0.92 - 0.3 * night],
    };
  }

  protected live(dt: number, moments: readonly Moment[], heard?: Heard) {
    const { energy } = this.music;
    for (const moment of moments) {
      if (moment.kind === "end") continue;
      this.beat = Math.max(this.beat, (moment.place === 0 ? 0.8 : 0.5) * (0.35 + 0.65 * energy));
      if (moment.kind === "drop") this.cat.wake();
      // Every other beat the tail goes to one side, and then to the other.
      if (moment.place % 2 === 0) this.cat.beat(0.45 + 0.55 * energy);
    }
    this.beat = follow(this.beat, 0, dt, 4, 4);
    this.speed = follow(this.speed, heard ? SPEED : 0, dt, 1.8, 0.8);
    this.turn = (this.turn + this.speed * dt) % (2 * Math.PI);
    for (let i = 0; i < BULBS; i++) {
      const bands = heard?.bands;
      const level = bands ? bands[Math.floor(i * 3.5)] ?? 0 : (heard?.mid ?? 0) * (1 - i / 40);
      this.bulbs[i] = follow(this.bulbs[i], level, dt, 9, 2.4);
    }
    this.toTrain -= dt;
    if (this.toTrain < 0) {
      this.train = 0.36;
      this.toTrain = 45 + 50 * this.roll();
    }
    this.train = Math.max(-2, this.train - dt * 0.085);
    this.cat.step(Math.min(dt, 0.05), energy, !!heard, this.calm);
  }

  uniforms() {
    const { music, colors } = this;
    const [one, two, three] = [0, 1, 2].map((i) =>
      colors.now[i % Math.max(1, colors.now.length)] ?? [1, 0.6, 0.4]
    );
    const bulbs: number[][] = [];
    for (let i = 0; i < BULBS; i += 4) bulbs.push(this.bulbs.slice(i, i + 4));
    return {
      box: [0, 0, 1, 1],
      view: [0, 0, 0, 0],
      now: [this.time, this.seed, this.turn, this.beat],
      sound: [music.bass, music.mid, music.high, music.energy],
      weather: [this.rain(), this.night(), this.train, 0],
      bulbs,
      one: [...one, 0],
      two: [...two, 0],
      three: [...three, 0],
    };
  }
}
