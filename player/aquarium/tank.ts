import { follow, type Heard, type Moment } from "../scenes/music";
import type { Start } from "../scenes/Scene";
import { World } from "../scenes/world";

const FISH = 30;
const BUBBLES = 28;
/** Seconds from the lamp of the day to the blue one of the night. */
const DUSK = 25 * 60;
/**
 * The stroke of a tail starts over here, or it grows too large for the shader to
 * tell small steps apart. The shader uses only multiples of 0.05 of it.
 */
const TURNS = 20 * 2 * Math.PI;

/** Neon, angelfish, fighter with veils, and one of the ground. */
type Kind = 0 | 1 | 2 | 3;
type Fish = {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  /** From -1, to the left, to 1. Between them it turns. */
  face: number;
  lean: number;
  phase: number;
  /** How far the tail swings, and how the body bends in a turn. */
  swing: number;
  bend: number;
  glow: number;
  hue: number;
  /** 0 is at the front glass. */
  far: number;
  /** Its place in the shoal, or in the tank. */
  a: number;
  b: number;
  goal: { x: number; y: number; until: number };
};
type Bubble = { x: number; y: number; size: number; swing: number };
type Shoal = { x: number; y: number; vx: number; vy: number; far: boolean };

const ease = (now: number, to: number, dt: number, rate: number) => follow(now, to, dt, rate, rate);
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/** The tank of one evening. */
export class Tank extends World {
  night = 0.25;
  /** How far the shy one is out of its gate, 0 to 1. */
  shy = 0;
  readonly fish: Fish[] = [];
  readonly bubbles: Bubble[] = [];
  /** The two shoals of neons, one of them far back. */
  private readonly shoals: Shoal[] = [];
  private quiet = 0;
  private count = 0;
  private breath = 0;
  /** After a drop the shoals fly apart and find together again. */
  private apart = 0;

  constructor(start: Start) {
    super(start, 0.12);
    this.shoals.push(
      { x: 0.35, y: 0.18, vx: -0.08, vy: 0, far: true },
      { x: -0.1, y: 0.08, vx: 0.1, vy: 0, far: false },
    );
    const add = (kind: Kind, size: number, far: number, hue: number) => {
      const [x, y] = [(this.roll() - 0.5) * 1.3, this.roll() * 0.5 - 0.15];
      const turn = this.roll() < 0.5 ? -1 : 1;
      this.fish.push({
        kind,
        x,
        y: kind === 3 ? -0.33 : y,
        vx: 0,
        vy: 0,
        size,
        face: turn,
        lean: 0,
        phase: this.roll() * 20,
        swing: 0.04,
        bend: 0,
        glow: 0.1,
        hue,
        far,
        a: this.roll() * 2 - 1,
        b: this.roll() * 2 - 1,
        goal: { x, y, until: 0 },
      });
    };
    // Far ones first: they are drawn in this order.
    for (let i = 0; i < 8; i++) add(0, 0.016 + this.roll() * 0.004, 0.5 + this.roll() * 0.15, 0);
    add(1, 0.066, 0.3, 0.8);
    add(1, 0.082, 0.14, 0.2);
    for (let i = 0; i < 15; i++) add(0, 0.027 + this.roll() * 0.008, 0.12 * this.roll(), 0);
    add(3, 0.05, 0, 0.3);
    add(3, 0.042, 0, 0.7);
    add(1, 0.108, 0, 0.45);
    add(2, 0.082, 0, 0.1);
    add(2, 0.066, 0, 0.9);
    for (let i = 0; i < BUBBLES; i++) this.bubbles.push({ x: 0, y: 0, size: 0, swing: 0 });
  }

  protected live(dt: number, moments: readonly Moment[], heard?: Heard) {
    const { energy, bass, build, mid } = this.music;
    const goal = 0.25 + 0.7 * (0.5 - 0.5 * Math.cos(Math.PI * (this.time % (2 * DUSK)) / DUSK));
    this.night = ease(this.night, goal, dt, 0.05);
    for (const moment of moments) {
      if (moment.kind === "end") continue;
      const drop = moment.kind === "drop";
      const strong = 0.3 + 0.7 * energy;
      this.count = moment.place === 0 ? 0 : this.count + 1;
      this.breathe(drop ? 10 : Math.round((moment.place % 2 ? 0 : 1) + strong * 2.2 * this.roll()));
      if (drop && !this.calm) this.apart = 1;
      for (const f of this.fish) {
        // A flick of the tail on the beat, and a light that runs through the shoal.
        if (f.kind === 0) f.glow = Math.max(f.glow, (drop ? 1 : 0.55 * strong) * (0.7 + 0.3 * f.a));
        else if (moment.place === 0 || drop) f.glow = Math.max(f.glow, 0.25 + 0.6 * strong);
      }
      if (moment.place === 0) {
        for (const shoal of this.shoals) this.turn(shoal, strong);
        for (const f of this.fish) {
          if (f.kind === 3 && this.roll() < 0.3 + 0.4 * energy) this.scuttle(f);
        }
      } else if (moment.place === 2 && energy > 0.6) this.turn(this.shoals[1], strong);
    }
    if (!heard || !moments.length) {
      // Air comes on without music too, only less.
      this.breath += dt;
      if (this.breath > 1.7) {
        this.breath = 0;
        this.breathe(1);
      }
    }
    this.apart = Math.max(0, this.apart - dt * 0.55);
    this.quiet = energy < 0.3 ? this.quiet + dt : 0;
    // Out it comes slowly, and back in it is gone at once.
    this.shy = this.quiet > 5
      ? ease(this.shy, 0.88 + 0.12 * Math.sin(this.time * 0.4), dt, 0.28)
      : ease(this.shy, 0, dt, 2.6);

    for (const shoal of this.shoals) {
      const speed = 0.05 + 0.1 * energy + 0.12 * build;
      const now = Math.hypot(shoal.vx, shoal.vy) || 1e-3;
      const by = (speed / now - 1) * Math.min(1, dt * 1.5);
      shoal.vx += shoal.vx * by -
        Math.sign(shoal.x) * Math.max(0, Math.abs(shoal.x) - 0.5) * dt * 2;
      shoal.vy += shoal.vy * by - (shoal.y - 0.1) * dt * 0.12;
      shoal.x += shoal.vx * dt;
      shoal.y = clamp(shoal.y + shoal.vy * dt, -0.12, 0.3);
    }
    for (let i = 0; i < this.fish.length; i++) {
      this.move(this.fish[i], i, dt, energy, build, bass, mid);
    }
    for (const b of this.bubbles) {
      if (!b.size) continue;
      b.y += (0.13 + b.size * 5) * dt;
      b.x += 0.012 * Math.cos(this.time * 4.2 + b.swing) * dt * 3;
      b.size *= 1 + dt * 0.06;
      if (b.y > 0.49) b.size = 0;
    }
  }

  /** The whole shoal goes another way, together. */
  private turn(shoal: Shoal, much: number) {
    const back = Math.abs(shoal.x) > 0.3
      ? -Math.sign(shoal.x)
      : this.roll() < 0.6
      ? -Math.sign(shoal.vx)
      : Math.sign(shoal.vx);
    const angle = (this.roll() - 0.5) * 1.5 - (shoal.y - 0.1) * 1.8;
    const speed = 0.09 + 0.13 * much;
    shoal.vx = back * Math.cos(angle) * speed;
    shoal.vy = Math.sin(angle) * speed * 0.7;
  }

  private scuttle(f: Fish) {
    const way = Math.abs(f.x) > 0.5 ? -Math.sign(f.x) : this.roll() < 0.5 ? -1 : 1;
    f.vx = way * (0.1 + this.roll() * 0.12);
    f.vy = 0.05 * this.roll();
  }

  private breathe(count: number) {
    for (let n = 0; n < count; n++) {
      const free = this.bubbles.find((b) => !b.size);
      if (!free) return;
      // From a stone in the sand at the right, and now and then from the ruin.
      const ruin = this.roll() < 0.22;
      free.x = (ruin ? -0.42 : 0.2) + (this.roll() - 0.5) * 0.03;
      free.y = (ruin ? -0.06 : -0.36) - this.roll() * 0.05;
      free.size = 0.0035 + 0.0075 * this.roll() ** 2;
      free.swing = this.roll() * 6.3;
    }
  }

  private move(
    f: Fish,
    i: number,
    dt: number,
    energy: number,
    build: number,
    bass: number,
    mid: number,
  ) {
    f.glow = follow(f.glow, 0.06 + (f.kind === 2 ? 0.3 * mid : 0.12 * bass), dt, 12, 2.4);
    let [wx, wy, hurry] = [0, 0, 1.4];
    if (f.kind === 0) {
      const shoal = this.shoals[f.far > 0.4 ? 0 : 1];
      // Closer together on the way up to a drop, and apart after it.
      const room = (shoal.far ? 0.11 : 0.17) * (1 - 0.55 * build) * (1 + 1.9 * this.apart) *
        (1.12 - 0.25 * energy);
      const t = this.time * 0.35;
      const x = shoal.x + (f.a + 0.25 * Math.sin(t + f.b * 9)) * room * 1.35;
      const y = shoal.y + (f.b + 0.25 * Math.cos(t * 1.2 + f.a * 9)) * room * 0.62;
      wx = shoal.vx + (x - f.x) * 1.5;
      wy = shoal.vy + (y - f.y) * 1.5;
      hurry = 3.4 + 1.4 * Math.abs(f.a);
    } else if (f.kind === 3) {
      const floor = -0.345 - 0.045 * Math.abs(f.b);
      wx = 0;
      wy = (floor - f.y) * 1.2;
      hurry = 1.5;
    } else {
      f.goal.until -= dt;
      const near = Math.hypot(f.goal.x - f.x, f.goal.y - f.y) < 0.06;
      if (f.goal.until <= 0 || near) {
        const side = Math.sign(f.x || f.a);
        f.goal = {
          x: clamp((this.roll() < 0.7 ? -side : side) * this.roll() * 0.62, -0.62, 0.62),
          y: (f.kind === 1 ? 0.1 : 0.02) + (this.roll() - 0.45) * 0.42,
          until: 12 + this.roll() * 14,
        };
      }
      const [dx, dy] = [f.goal.x - f.x, f.goal.y - f.y];
      const far = Math.hypot(dx, dy) || 1;
      const pace = (f.kind === 1 ? 0.035 : 0.045) * (1 + 0.9 * energy);
      wx = dx / far * pace;
      wy = dy / far * pace * 0.8;
      hurry = 0.7;
      // They give way to one another.
      for (const other of this.fish) {
        if (other === f || other.kind === 0 || other.kind === 3) continue;
        const [ox, oy] = [f.x - other.x, f.y - other.y];
        const room = (f.size + other.size) * 2.3;
        const apart = Math.hypot(ox, oy) || 1e-3;
        if (apart < room) {
          wx += ox / apart * 0.06 * (1 - apart / room);
          wy += oy / apart * 0.09 * (1 - apart / room);
        }
      }
    }
    if (this.calm) [wx, wy] = [wx * 0.6, wy * 0.6];
    const [bx, by] = [f.vx, f.vy];
    // It swims in strokes: some beats of the tail, then it glides.
    const stroke = 0.62 +
      0.6 * Math.max(0, Math.sin(this.time * (f.kind === 0 ? 2.6 : 1.1) + f.b * 9));
    f.vx = ease(f.vx, wx * stroke, dt, hurry);
    f.vy = ease(f.vy, wy * stroke, dt, hurry);
    // Who gains speed swings its tail wide. Who glides hardly moves it.
    const gain = Math.hypot(wx * stroke - bx, wy * stroke - by) / (f.size * 3);
    const wide = [0.2, 0.1, 0.17, 0.2][f.kind];
    f.swing = follow(f.swing, wide * (0.3 + Math.min(1, gain)), dt, 7, 1.6);
    const to = clamp((f.vy - by) / Math.max(dt, 1e-3) / (f.size * 9), -0.4, 0.4);
    // While it turns round it is bent like a bow.
    f.bend = ease(f.bend, to + (1 - Math.abs(f.face)) * 0.35 * Math.sign(f.b || 1), dt, 5);
    f.x += f.vx * dt;
    f.y = clamp(
      f.y + f.vy * dt,
      f.kind === 3 ? -0.4 : -0.2,
      f.kind === 1 ? 0.46 - f.size * 1.75 : 0.4,
    );
    const speed = Math.hypot(f.vx, f.vy);
    if (Math.abs(f.vx) > 0.012) {
      f.face = clamp(f.face + Math.sign(f.vx) * dt * (f.kind === 0 ? 7 : 2.2), -1, 1);
    }
    // Nose up or down with the way that it takes.
    const lean = clamp(Math.atan2(f.vy, Math.abs(f.vx) + 0.05), -0.5, 0.5) *
      (f.kind === 1 ? 0.4 : 0.8);
    f.lean = ease(f.lean, lean, dt, 4);
    f.phase += dt * (3 + (speed / f.size) * (f.kind === 0 ? 3.4 : 2.6)) * (i % 2 ? 1 : 1.13);
  }

  uniforms() {
    const { music, colors } = this;
    const [one, two, three] = [0, 1, 2].map((i) =>
      colors.now[i % Math.max(1, colors.now.length)] ?? [0.2, 0.8, 1]
    );
    const fish: number[][] = [];
    for (let i = 0; i < FISH; i++) {
      const f = this.fish[i];
      if (!f) {
        fish.push([0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]);
        continue;
      }
      fish.push(
        [f.x, f.y, f.size, f.face],
        // Two values in one: the hue in steps of a hundred, and the light below 2.
        [
          f.lean,
          f.phase % TURNS,
          Math.round(f.hue * 100) * 2 + clamp(f.glow, 0, 1.6),
          f.kind + clamp(f.far, 0, 0.95),
        ],
        [f.swing, f.bend, 0, 0],
      );
    }
    return {
      fish,
      bubbles: this.bubbles.map((b) => [b.x, b.y, b.size, 0.1 * Math.sin(this.time * 6 + b.swing)]),
      now: [this.time, this.seed, this.calm ? 1 : 0, music.energy],
      sound: [music.bass, music.mid, music.high, music.build],
      tank: [this.night, this.shy, 0, this.apart],
      one: [...one, 0],
      two: [...two, 0],
      three: [...three, 0],
    };
  }
}
