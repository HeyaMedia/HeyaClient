import { follow, type Heard, type Moment } from "../scenes/music";
import type { Start } from "../scenes/Scene";
import { World } from "../scenes/world";

const JELLIES = 7;
const NOTES = 32;
/** Seconds from the sunlit water down into the dark. */
const FALL = 30 * 60;
/** Seconds that the whale needs to cross, and that lie between two of them. */
const CROSSING = 75;
const LONGEST_WAIT = 7 * 60;

type Jelly = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  /** The part of the water that it returns to. */
  homeX: number;
  homeY: number;
  /** Where up is for it, in radians to the right. */
  tilt: number;
  bend: number;
  /** From 1 at the push back to 0. */
  push: number;
  squeeze: number;
  phase: number;
  glow: number;
  /** How far down the threads the bead of light is. */
  bead: number;
  seed: number;
  hue: number;
  /** 0 is near, 1 lost in the water. */
  far: number;
  /** Swims on every, every second or every fourth beat. */
  every: number;
  turn: number;
};

/** Seconds that a push needs, so that the bell is closed on the beat. */
const PUSH = 0.24;

const ease = (now: number, to: number, dt: number, rate: number) => follow(now, to, dt, rate, rate);

/** Where the loudest of the notes lie, from 0 for low to 1. */
function pitchOf(heard: Heard) {
  const bands = heard.bands;
  if (!bands?.length) return 0.25 + heard.mid * 0.6;
  let sum = 0;
  let all = 1e-4;
  // Below are the drums, and above only hiss.
  const [low, top] = [Math.floor(bands.length * 0.16), Math.floor(bands.length * 0.75)];
  for (let i = low; i < top; i++) {
    const much = (bands[i] ?? 0) ** 3;
    sum += much * (i - low) / (top - low);
    all += much;
  }
  return Math.min(1, Math.max(0, (sum / all - 0.12) * 1.5));
}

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
  private own = 0;

  constructor(start: Start) {
    super(start, PUSH);
    // Far ones first, so that near ones are drawn over them.
    const sizes = [0.034, 0.042, 0.056, 0.074, 0.092, 0.115, 0.165];
    // Around the middle, with the largest a little beside it.
    const side = this.roll() < 0.5 ? -1 : 1;
    const places = [
      [0.1, 0.32],
      [-0.66, 0.27],
      [0.7, 0.25],
      [-0.3, 0.3],
      [0.42, -0.02],
      [-0.56, 0.0],
      [-0.08, 0.13],
    ];
    for (let i = 0; i < JELLIES; i++) {
      const size = sizes[i] * (0.92 + this.roll() * 0.16);
      const [homeX, homeY] = [places[i][0] * side, places[i][1]];
      this.jellies.push({
        // Spread over the picture, the largest beside its middle.
        x: homeX,
        y: homeY,
        homeX,
        homeY,
        vx: 0,
        vy: 0,
        size,
        tilt: (this.roll() - 0.5) * 0.7,
        bend: 0,
        push: 0,
        squeeze: 0.2,
        phase: this.roll() * 20,
        glow: 0.2,
        bead: 99,
        seed: Math.floor(this.roll() * 4000),
        hue: i % 2 ? 0.1 + this.roll() * 0.2 : 0.75 + this.roll() * 0.25,
        far: Math.max(0, 1 - size / 0.105),
        every: size > 0.1 ? 4 : size > 0.05 ? 2 : 1,
        turn: this.roll() * 50,
      });
    }
  }

  protected live(dt: number, moments: readonly Moment[], heard?: Heard) {
    const { energy, bass } = this.music;
    this.own += dt;
    for (const moment of moments) {
      if (moment.kind === "drop" && !this.calm) this.wake(1);
      else if (moment.kind !== "end") this.pulse(0.35 + 0.65 * energy, moment.place);
    }
    if (moments.length) this.own = 0;
    else if (this.own > 1.6) {
      // Without a beat they swim on, each in its own time.
      this.own = 0;
      this.pulse(0.3 + 0.5 * energy, Math.floor(this.roll() * 4));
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
    for (const j of this.jellies) this.swim(j, dt, bass);
    this.pass(dt, energy);
  }

  /** A beat: some of them push. */
  private pulse(much: number, place = 0) {
    this.beat = Math.max(this.beat, much * (place === 0 ? 1 : 0.5));
    for (const j of this.jellies) {
      if ((place + j.seed) % j.every !== 0) continue;
      j.push = 1;
      j.glow = Math.max(j.glow, (this.calm ? 0.25 : 0.35) + 0.65 * much);
      if (j.every > 1 && much > 0.55) j.bead = 0;
      const speed = (0.055 + 0.075 * much) * (0.35 + j.size * 6) * (this.calm ? 0.6 : 1);
      j.vx += Math.sin(j.tilt) * speed;
      j.vy += Math.cos(j.tilt) * speed;
    }
  }

  /** A wave of light goes out from the largest one. */
  wake(much: number) {
    const from = this.jellies[JELLIES - 1];
    this.burst = { x: from.x, y: from.y, age: 0, much };
    for (const j of this.jellies) {
      j.glow = 1;
      j.bead = 0;
      j.push = 1;
    }
  }

  private swim(j: Jelly, dt: number, bass: number) {
    // A quick push and a long glide.
    j.push = Math.max(0, j.push - dt * 1.15);
    const closed = j.push > 0.72 ? (1 - j.push) / 0.28 : j.push / 0.72;
    j.squeeze = ease(j.squeeze, closed * closed * (3 - 2 * closed), dt, 12);
    j.phase += dt * (1.1 + 2.2 * j.squeeze);
    j.glow = follow(j.glow, 0.12 + 0.35 * bass, dt, 9, 1.8);
    j.bead += dt * 3.1;
    const drag = Math.exp(-dt * 1.1);
    j.vx *= drag;
    j.vy *= drag;
    // Each has its own part of the water, which wanders slowly, and keeps away from the others.
    const near = j.size > 0.14;
    const homeX = j.homeX + 0.16 * Math.sin(this.time * 0.021 + j.turn);
    const homeY = j.homeY + 0.09 * Math.sin(this.time * 0.033 + j.turn * 2);
    let away = 0;
    for (const other of this.jellies) {
      if (other === j) continue;
      const [dx, dy] = [j.x - other.x, j.y - other.y];
      const room = (j.size + other.size) * 1.9;
      const apart = Math.hypot(dx, dy * 0.6);
      if (apart < room) away += (dx < 0 ? -1 : 1) * (1 - apart / room);
    }
    const wish = Math.max(
      -0.75,
      Math.min(
        0.75,
        0.32 * Math.sin(this.time * 0.09 + j.turn) + (homeX - j.x) * 1.3 + away * 0.9,
      ),
    );
    const before = j.tilt;
    j.tilt = ease(j.tilt, wish, dt, 0.35);
    j.x += (j.vx + away * 0.03 + (homeX - j.x) * 0.05) * dt;
    // The eye sinks with them, faster while one is high in the picture.
    j.y += (j.vy - (near ? 0.05 : 0.055) + (homeY - j.y) * 0.55) * dt;
    // What trails lags behind the way and the turn.
    const across = j.vx * Math.cos(j.tilt) - j.vy * Math.sin(j.tilt);
    j.bend = ease(j.bend, -across * 9 - ((j.tilt - before) / Math.max(dt, 1e-3)) * 3.5, dt, 0.9);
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
    const jellies: number[][] = [];
    for (const j of this.jellies) {
      jellies.push(
        [j.x, j.y, j.size, j.tilt],
        [j.squeeze, j.phase, j.bend, j.glow],
        [j.seed, j.hue, j.far, j.bead],
      );
    }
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
