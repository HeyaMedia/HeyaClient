import { follow, type Heard, type Moment, type Rgb } from "../scenes/music";
import { pitchOf } from "../scenes/pitch";
import type { Start } from "../scenes/Scene";
import { World } from "../scenes/world";

const NOTES = 32;
/** Seconds between two animals, at least. */
const ALONE = 110;

type Walker = { x: number; way: number; go: number; step: number; much: number; at: number };

const ease = (now: number, to: number, dt: number, rate: number) => follow(now, to, dt, rate, rate);
/** The lights of the sky keep a green, blue or violet of their own under the cover's colors. */
const mix = (a: Rgb, b: Rgb, by: number) => a.map((v, i) => v + (b[i] - v) * by);

/** The sky over one night. */
export class Night extends World {
  /** The clock of the curtains: wide and slow for a piano, quicker for more. */
  flow: number;
  strength = 0.75;
  /** How fine and quick the rays are, 0 to 1. */
  quick = 0;
  readonly notes: number[] = Array(NOTES).fill(0.4);
  fox: Walker = { x: 0, way: 1, go: 1, step: 0, much: 0, at: -1 };
  elk: Walker = { x: 0, way: 1, go: 1, step: 0, much: 0, at: -1 };
  star = { x: 0, y: 0, at: -1 };
  /** A wave of light that a drop sends through the sky. */
  flare = 0;
  private goal = 0;
  private alone = 70;
  private last = 20;

  constructor(start: Start) {
    super(start, 0.25);
    this.flow = this.roll() * 200;
  }

  protected live(dt: number, moments: readonly Moment[], heard?: Heard) {
    const { energy, bass, high, build } = this.music;
    const pace = this.calm ? 0.4 : 1;
    let wave = 0;
    for (const moment of moments) {
      if (moment.kind === "drop" && !this.calm) wave = 1;
      else if (moment.kind === "beat" && moment.place === 0) wave = Math.max(wave, 0.22 * energy);
    }
    this.goal = Math.max(wave, this.goal - dt * 0.5);
    this.flare = follow(this.flare, this.goal, dt, 2.4, 0.6);
    // Slow and wide for calm music. Nothing here is ever sudden.
    this.quick = ease(this.quick, Math.min(1, energy * 0.8 + high * 0.35 * energy), dt, 0.5);
    this.flow += dt * pace * (0.5 + 2.1 * this.quick + 2.4 * this.flare);
    // It comes and goes over minutes, as it does in the north.
    const tide = 0.86 + 0.14 * Math.sin(this.time * 0.021) + 0.1 * Math.sin(this.time * 0.0083 + 2);
    const goal = tide * (0.62 + 0.36 * energy + 0.22 * bass - 0.25 * build * (1 - bass)) +
      0.6 * this.flare;
    this.strength = follow(this.strength, goal, dt, this.calm ? 0.7 : 3.2, 0.9);
    if (heard) {
      const by = Math.min(0.9, dt * 5);
      for (let i = 0; i < NOTES - 1; i++) this.notes[i] += (this.notes[i + 1] - this.notes[i]) * by;
      this.notes[NOTES - 1] = ease(this.notes[NOTES - 1], pitchOf(heard), dt, 5);
    }
    this.visit(dt, energy);
  }

  /** A fox, an elk or a falling star, now and then. */
  private visit(dt: number, energy: number) {
    const { fox, elk, star } = this;
    this.alone += dt;
    this.last += dt;
    if (
      fox.at < 0 && elk.at < 0 && this.alone > ALONE && (energy < 0.45 || this.alone > 3 * ALONE)
    ) {
      const way = this.roll() < 0.5 ? -1 : 1;
      const it = this.roll() < 0.6 ? fox : elk;
      Object.assign(it, {
        x: -way * (it === fox ? 1.1 : 0.14),
        way,
        go: 1,
        step: 0,
        much: 0,
        at: 0,
      });
      if (it === elk) it.x = -0.16 - this.roll() * 0.14;
      this.alone = 0;
    }
    if (fox.at >= 0) {
      fox.at += dt;
      // It trots, and stops for a while in the middle to look at the sky.
      const rest = fox.at > 6 && fox.at < 19;
      fox.go = ease(fox.go, rest ? 0 : 1, dt, 2);
      fox.x += fox.way * fox.go * 0.145 * dt;
      fox.step += fox.go * 5.9 * dt;
      fox.much = Math.min(1, fox.at * 2);
      if (Math.abs(fox.x) > 1.15 && fox.at > 5) Object.assign(fox, { at: -1, much: 0 });
    }
    if (elk.at >= 0) {
      elk.at += dt;
      elk.go = ease(elk.go, Math.sin(elk.at * 0.16) > 0.1 ? 1 : 0, dt, 1.5);
      elk.x += elk.way * elk.go * 0.006 * dt;
      elk.step += elk.go * 3 * dt;
      elk.much = Math.max(0, Math.min(1, elk.at / 5, (90 - elk.at) / 5));
      if (elk.at > 90) Object.assign(elk, { at: -1, much: 0 });
    }
    if (star.at >= 0) {
      star.at += dt * 1.5;
      if (star.at > 1) star.at = -1;
    } else if (this.last > 45 && this.roll() < dt / 40) {
      Object.assign(star, { x: this.roll() * 1.1 - 0.3, y: 0.24 + this.roll() * 0.2, at: 0 });
      this.last = 0;
    }
  }

  uniforms() {
    const { music, colors, fox, elk, star } = this;
    const of = (i: number): Rgb => colors.now[i % Math.max(1, colors.now.length)] ?? [0.3, 1, 0.6];
    const melody: number[][] = [];
    for (let i = 0; i < NOTES; i += 4) melody.push(this.notes.slice(i, i + 4));
    const shown = star.at >= 0 ? Math.sin(Math.PI * star.at) : 0;
    return {
      melody,
      now: [this.time, this.seed, this.calm ? 1 : 0, music.energy],
      sound: [music.bass, music.mid, music.high, music.build],
      sky: [this.flow, this.strength, this.quick, this.flare],
      // The second value holds the way it faces and, above a half, how fast it goes.
      fox: [fox.x, fox.way * (0.5 + 0.5 * fox.go), fox.step, fox.much],
      elk: [elk.x, elk.way, elk.step, elk.much],
      star: [star.x, star.y, Math.max(0, star.at), shown],
      low: [...mix([0.12, 1, 0.5], of(0), 0.42), 0],
      mid: [...mix([0.1, 0.62, 0.86], of(1), 0.66), 0],
      top: [...mix([0.62, 0.2, 0.95], of(2), 0.5), 0],
    };
  }
}
