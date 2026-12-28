import { follow, type Heard, type Moment } from "../scenes/music";
import { pitchOf } from "../scenes/pitch";
import type { Start } from "../scenes/Scene";
import { World } from "../scenes/world";
import { type Goal, Jelly } from "./jelly";

/** Seconds from the sunlit water down into the dark. */
const FALL = 30 * 60;
/** Seconds that the whale needs to cross, and at most between two of them. */
const CROSSING = 75;
/** After this many seconds one looks for another goal, reached or not. */
const PATIENCE = 28;
const LONGEST_WAIT = 7 * 60;
/** Seconds before a beat in which a push begins, so that the bell is closed on it. */
const PUSH = 0.2;
const NOTES = 32;

const ease = (now: number, to: number, dt: number, rate: number) => follow(now, to, dt, rate, rate);

/** The water of one evening. No song starts it anew. */
export class Sea extends World {
  /** How deep the eye is, from 0 near the surface to 1, and how far it sank, in heights of the picture. */
  depth = 0.1;
  sunk = 0;
  beat = 0;
  readonly jellies: Jelly[] = [];
  readonly notes: number[] = Array(NOTES).fill(0.45);
  /** A wave that wakes the small lights: place, age and strength. */
  burst = { x: 0, y: 0, age: 99, much: 0 };
  whale = { x: 0, y: 0, much: 0, way: 1, at: -1 };
  private quiet = 0;
  private alone = 60;

  constructor(start: Start) {
    super(start, PUSH);
    const side = this.roll() < 0.5 ? -1 : 1;
    const places: [x: number, y: number, z: number, every: number][] = [
      [-0.12, 0.06, 1.05, 4],
      [0.5, -0.12, 1.5, 0],
      [-0.6, -0.05, 1.9, 2],
      [0.3, 0.26, 2.5, 0],
      [-0.42, 0.28, 3.1, 2],
      [0.72, 0.22, 3.7, 0],
      [0.04, 0.32, 4.5, 1],
    ];
    places.forEach(([x, y, z, every], i) => {
      const own = (i * 0.618 + this.roll() * 0.2) % 1;
      const hue = [1, 2, 5].includes(i) ? 0.75 + this.roll() * 0.25 : 0.1 + this.roll() * 0.2;
      const wide = 0.15 + 0.035 * this.roll();
      const goal = { x: x * side, y, z, until: 0 };
      this.jellies.push(
        new Jelly(x * side, y, z, wide, Math.floor(this.roll() * 4000), hue, every, own, goal),
      );
      this.jellies[i].goal = this.somewhere(this.jellies[i]);
    });
  }

  protected live(dt: number, moments: readonly Moment[], heard?: Heard) {
    const { energy, bass } = this.music;
    for (const moment of moments) {
      if (moment.kind === "drop" && !this.calm) this.wake(1);
      else if (moment.kind !== "end") {
        this.pulse(0.3 + 0.35 * bass + 0.4 * energy, moment.place);
      }
    }
    if (heard) {
      // The melody comes in at the right and drifts to the left.
      const by = Math.min(0.9, dt * 7);
      for (let i = 0; i < NOTES - 1; i++) this.notes[i] += (this.notes[i + 1] - this.notes[i]) * by;
      this.notes[NOTES - 1] = ease(this.notes[NOTES - 1], pitchOf(heard), dt, 7);
    }
    this.beat = ease(this.beat, 0, dt, 4);
    this.burst.age += dt;

    // It sinks into the dark, and then rests there, now a little higher, now lower.
    const goal = 0.98 - 0.9 * Math.exp(-this.time / (FALL * 0.45)) -
      0.06 * Math.sin(this.time / 240);
    this.depth = ease(this.depth, goal, dt, 0.2);
    this.sunk += dt * (0.012 + 0.01 * energy) * (this.calm ? 0.5 : 1);
    const lively = Math.min(1, 0.25 + 0.75 * energy);
    for (const j of this.jellies) {
      const { goal } = j;
      const there = Math.hypot(goal.x - j.x, goal.y - j.y) < 0.12 + j.size * 0.5;
      if (there || this.time > goal.until) j.goal = this.somewhere(j);
      j.step(dt, this.water, this.jellies, lively, this.calm);
    }
    this.pass(dt, energy);
  }

  /** Where one goes next. Some goals lie outside the picture, or far away. */
  private somewhere(j: Jelly): Goal {
    const others = this.jellies.filter((other) => other !== j);
    // One is always near, and not all are.
    const near = others.filter((other) => other.goal.z < 1.5).length;
    const z = near === 0
      ? 0.95 + this.roll() * 0.3
      : near > 1
      ? 2 + this.roll() * 2.8
      : 1.2 + this.roll() ** 1.4 * 3.4;
    const until = this.time + PATIENCE * (1 + this.roll());
    if (near > 0 && this.roll() < (j.z < 1.7 ? 0.1 : 0.25)) {
      const x = (this.roll() - 0.5) * 1.2;
      return this.roll() < 0.4
        ? { until, x, y: -0.62, z }
        : { until, x: Math.sign(j.x || 1) * 1.15, y: -0.1 + this.roll() * 0.35, z };
    }
    // Of some places the one that has most water around it, on a way that is not too short.
    let best = { room: -1, x: 0, y: 0 };
    for (let i = 0; i < 6; i++) {
      const [x, y] = [(this.roll() - 0.5) * 1.35, -0.2 + this.roll() * 0.42];
      let room = Math.min(0.5, Math.hypot(x - j.x, y - j.y));
      for (const { goal } of others) {
        room = Math.min(room, Math.hypot(x - goal.x, (y - goal.y) * 1.4));
      }
      if (room > best.room) best = { room, x, y };
    }
    return { until, x: best.x, y: best.y, z };
  }

  /** Slow currents that all of them feel, and what a large one stirs as it passes. */
  private readonly water = (x: number, y: number) => {
    const t = this.time;
    let fx = 0.016 * Math.sin(y * 4.1 + t * 0.23) + 0.01 * Math.sin(y * 9 - x * 3 + t * 0.41);
    let fy = 0.011 * Math.sin(x * 4.7 - t * 0.19) + 0.008 * Math.sin(x * 8 + y * 5 + t * 0.37);
    for (const one of [this.jellies[0], this.jellies[1], this.jellies[2]]) {
      if (!one || one.size < 0.09) continue;
      const [dx, dy] = [x - one.x, y - one.y];
      const by = Math.exp(-(dx * dx + dy * dy) / (one.size * one.size * 5)) * 0.22;
      fx += one.vx * by;
      fy += one.vy * by;
    }
    const { whale } = this;
    if (whale.at >= 0) {
      const [dx, dy] = [x - whale.x, y - whale.y];
      const by = whale.much * Math.exp(-dx * dx * 2.4 - dy * dy * 9);
      fx += whale.way * 0.05 * by;
      fy += 0.045 * by * Math.sin(dx * 5 + t * 0.6) * Math.sign(dy || 1);
    }
    return { x: fx, y: fy };
  };

  /** A beat: some of them push on it. The others go on in their own time. */
  private pulse(much: number, place: number) {
    this.beat = Math.max(this.beat, much * (place === 0 ? 1 : 0.5));
    for (const j of this.jellies) {
      if (j.every && (place + j.seed) % j.every === 0) j.push(Math.min(1, much));
    }
  }

  /** A wave of light goes out from the nearest one. */
  wake(much: number) {
    const from = this.jellies.reduce((a, b) => b.z < a.z ? b : a);
    this.burst = { x: from.x, y: from.y, age: 0, much };
    for (const j of this.jellies) {
      j.push(1);
      j.glow = 1;
      j.bead = -0.3;
    }
  }

  /** Something enormous goes by when the music is quiet, or at the latest after some minutes. */
  private pass(dt: number, energy: number) {
    const w = this.whale;
    if (w.at < 0) {
      this.alone += dt;
      this.quiet = energy < 0.3 ? this.quiet + dt : 0;
      if ((this.quiet > 7 && this.alone > 100) || this.alone > LONGEST_WAIT) {
        this.whale = {
          x: 0,
          y: -0.2 + this.roll() * 0.3,
          much: 0,
          way: this.roll() < 0.5 ? -1 : 1,
          at: 0,
        };
        this.alone = this.quiet = 0;
      }
      return;
    }
    w.at += dt / CROSSING;
    w.x = w.way * (w.at * 2 - 1) * 1.75;
    w.y += Math.sin(this.time * 0.1) * 0.0016 * dt;
    w.much = Math.min(1, w.at * 6, (1 - w.at) * 6) * 0.92;
    if (w.at >= 1) w.at = -1;
  }

  uniforms() {
    const colors = this.colors.now;
    // Far ones first, so that near ones are drawn over them.
    const jellies = [...this.jellies].sort((a, b) => b.z - a.z).flatMap((j) => j.rows());
    const melody: number[][] = [];
    for (let i = 0; i < NOTES; i += 4) melody.push(this.notes.slice(i, i + 4));
    const { whale, burst, music } = this;
    return {
      jellies,
      melody,
      now: [this.time, this.seed, this.calm ? 1 : 0, music.energy],
      sound: [music.bass, music.mid, music.high, this.beat],
      place: [this.depth, whale.x, whale.y, Math.max(0, whale.much)],
      burst: [burst.x, burst.y, burst.age, burst.much],
      tint: [...(colors[0] ?? [0.95, 0.35, 0.65]), this.sunk],
      other: [...(colors[1] ?? [0.35, 0.6, 1]), whale.way],
    };
  }
}
