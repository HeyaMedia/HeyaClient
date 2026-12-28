/**
 * How a jellyfish swims. Its bell is soft: a push closes the crown first and the
 * rim after it, and it opens wider than at rest. Only that closing drives it.
 * What trails is a line in the water, of which each point follows the one above.
 */

/** Points of the line, and the way between two of them in halves of the bell's width. */
export const LINE = 8;
const STEP = 0.7;
/** Heights of the picture a second that a full push gives. */
const DRIVE = 0.2;

export type Point = { x: number; y: number };
/** What the water does at a place, in heights of the picture a second. */
export type Current = (x: number, y: number) => Point;
/** `until` is when it gives up on it, by the clock of the sea. */
export type Goal = Point & { z: number; until: number };

/** A weight on a spring. It swings past its goal and comes back. */
class Spring {
  v = 0;
  constructor(public at: number) {}
  /** `swing` is how many seconds one swing takes, and `calm` 1 stops it without one. */
  step(goal: number, dt: number, swing: number, calm: number) {
    const w = 6.283 / swing;
    // Small steps, so that a slow frame cannot throw it out.
    const parts = Math.max(1, Math.ceil(dt / 0.012));
    const d = dt / parts;
    for (let i = 0; i < parts; i++) {
      this.v += (w * w * (goal - this.at) - 2 * calm * w * this.v) * d;
      this.at += this.v * d;
    }
    return this.at;
  }
}

export class Jelly {
  readonly top = new Spring(0);
  readonly left = new Spring(0);
  readonly right = new Spring(0);
  readonly lean: Spring;
  readonly line: (Point & { open: number })[] = [];
  vx = 0;
  vy = 0;
  vz = 0;
  /** Seconds since the last push, and its strength. */
  private since = 9;
  private much = 0;
  private wish: number;
  bend = 0;
  phase: number;
  glow = 0.2;
  /** How far down the threads the bead of light is. */
  bead = 99;
  /** Seconds until it pushes by itself. */
  rest: number;

  constructor(
    public x: number,
    public y: number,
    /** How far away it is: 1 is near, and at 4 it is four times as small. */
    public z: number,
    readonly wide: number,
    readonly seed: number,
    readonly hue: number,
    /** Pushes on every, every second or every fourth beat, or in its own time: 0. */
    readonly every: number,
    /** From 0 to 1, what makes it unlike the others. */
    readonly own: number,
    public goal: Goal,
  ) {
    this.phase = own * 40;
    this.rest = own * 2;
    const tilt = (own - 0.5) * 0.9;
    this.lean = new Spring(tilt);
    this.wish = tilt;
    for (let i = 0; i < LINE; i++) {
      const down = (0.25 + i * STEP) * this.size;
      this.line.push({ x: x - Math.sin(tilt) * down, y: y - Math.cos(tilt) * down, open: 1 });
    }
  }

  get size() {
    return this.wide / this.z;
  }

  /** Large ones are slower in all that they do. */
  get pace() {
    return 0.8 + this.wide * 3.2 + this.own * 0.25;
  }

  push(much: number) {
    // One that has hardly opened again waits for the next.
    if (this.since < 0.55 * this.pace) return;
    this.since = 0;
    this.much = much;
    this.rest = (1.5 + 1.3 * this.own) * this.pace * (1.35 - 0.55 * much);
    this.glow = Math.max(this.glow, 0.3 + 0.6 * much);
    if (much > 0.5) this.bead = -0.3;
  }

  step(dt: number, water: Current, others: readonly Jelly[], lively: number, calm: boolean) {
    this.since += dt;
    this.rest -= dt;
    if (this.rest <= 0) this.push(0.3 + 0.45 * lively);
    const pace = this.pace * (calm ? 1.5 : 1);

    // The muscle pulls for a moment and lets go. Then the bell opens by itself, slowly.
    const pull = 0.34 * pace;
    const t = this.since;
    const muscle = t < pull
      ? this.much * Math.sin(Math.PI * Math.min(1, t / pull) * 0.62) / 0.93
      : 0;
    const goal = (0.62 + 0.5 * this.much) * muscle + 0.035 * Math.sin(this.phase * 0.9);
    const before = this.top.at;
    this.top.step(goal, dt, (t < pull ? 0.52 : 1.75) * pace, t < pull ? 0.75 : 0.42);
    // The rim comes late, and the outer side of a turn pulls more.
    const turn = Math.max(-0.35, Math.min(0.35, this.lean.v * 0.7));
    const swing = (this.top.at > this.left.at ? 0.62 : 1.5) * pace;
    this.left.step(this.top.at * (1 + turn) + 0.05 * Math.sin(this.phase * 1.3), dt, swing, 0.48);
    this.right.step(
      this.top.at * (1 - turn) + 0.05 * Math.sin(this.phase * 1.1 + 2),
      dt,
      swing * (1.06 + 0.1 * this.own),
      0.46,
    );

    // Where it wants to go. Up is always a part of it, since it sinks between the pushes.
    const [gx, gy] = [this.goal.x - this.x, this.goal.y - this.y];
    let [wx, wy] = [gx * 1.5, Math.max(-0.35, gy * 1.5) + 0.75];
    for (const other of others) {
      if (other === this) continue;
      const [ox, oy] = [this.x - other.x, this.y - other.y];
      const room = (this.size + other.size) * 1.7;
      const apart = Math.hypot(ox, oy) || 1e-3;
      if (apart < room && other.size > this.size * 0.5) {
        const by = (1 - apart / room) * 1.3;
        wx += ox / apart * by;
        wy += oy / apart * by * 0.6;
      }
    }
    const aim = Math.max(-1, Math.min(1, Math.atan2(wx, wy)));
    this.wish += (aim + 0.22 * Math.sin(this.phase * 0.23 + this.own * 9) - this.wish) *
      Math.min(1, dt * 0.7);
    this.lean.step(this.wish, dt, 6.5 * pace, 0.85);
    this.bend += (Math.max(-0.4, Math.min(0.4, this.lean.v * 0.55)) - this.bend) *
      Math.min(1, dt * 3);

    // Closing throws water back. Opening again brakes a little.
    const closing = (this.top.at - before) / Math.max(dt, 1e-3);
    const drive = (closing > 0 ? closing : closing * 0.12) * (calm ? 0.7 : 1);
    const [dx, dy] = [Math.sin(this.lean.at), Math.cos(this.lean.at)];
    this.vx += dx * drive * dt * DRIVE;
    this.vy += dy * drive * dt * DRIVE;
    this.vz += Math.max(-1, Math.min(1, this.goal.z - this.z)) * Math.max(0, drive) * dt * 0.24;
    const drag = Math.exp(-dt * (0.95 + 0.5 * Math.max(0, -this.top.at)) / pace);
    this.vx *= drag;
    this.vy *= drag;
    this.vz *= drag;
    const flow = water(this.x, this.y);
    // What is far away moves less across the picture.
    const near = 1.35 / (0.35 + this.z);
    this.x += (this.vx * near + flow.x * near) * dt;
    // It lets itself sink where its goal lies below, and the eye goes with it a little.
    const sink = 0.036 + Math.max(0, -gy) * 0.2 - Math.max(0, gy) * 0.05;
    this.y += ((this.vy - sink) * near + flow.y * near) * dt;
    this.z = Math.max(0.8, Math.min(5, this.z + this.vz * dt));

    this.phase += dt * (1.15 + 0.9 * lively + 1.6 * Math.max(0, this.top.at)) / pace;
    this.glow += (0.14 + 0.3 * lively - this.glow) * (1 - Math.exp(-dt * 1.5));
    this.bead += dt * 2.7 / pace;
    this.trail(dt, water, dx, dy);
  }

  /** The line of the threads. Each point keeps its distance to the one above, and nothing else. */
  private trail(dt: number, water: Current, dx: number, dy: number) {
    const size = this.size;
    const line = this.line;
    const root = 0.27 + 0.08 * this.top.at;
    line[0].x = this.x - dx * root * size;
    line[0].y = this.y - dy * root * size;
    line[0].open = 1 - (this.left.at + this.right.at) * 0.5;
    const near = 1.35 / (0.35 + this.z);
    for (let i = 1; i < LINE; i++) {
      const at = line[i];
      const up = line[i - 1];
      const flow = water(at.x, at.y);
      // The jet of a push blows the threads away behind it, those near the bell most.
      const jet = Math.max(0, this.top.v) * 0.05 * Math.exp(-i * 0.5) * size * 6;
      const idle = 0.5 + i * 0.12;
      at.x += (flow.x * near * idle * 1.6 - dx * jet) * dt;
      at.y += (flow.y * near * idle * 1.6 - dy * jet - 0.022 * near) * dt;
      // Near the bell it is stiff, and further down it is loose.
      const stiff = i === 1 ? 1 - Math.exp(-dt * 9) : 1 - Math.exp(-dt * (5.5 / i ** 1.6));
      const over = i === 1 ? { x: line[0].x + dx * size, y: line[0].y + dy * size } : line[i - 2];
      const [sx, sy] = [up.x - over.x, up.y - over.y];
      const straight = Math.hypot(sx, sy) || 1;
      const length = STEP * size;
      at.x += (up.x + sx / straight * length - at.x) * stiff;
      at.y += (up.y + sy / straight * length - at.y) * stiff;
      let [x, y] = [at.x - up.x, at.y - up.y];
      const now = Math.hypot(x, y) || 1e-4;
      // It never folds: from one piece to the next it turns only so much.
      const off = Math.atan2(sx * y - sy * x, sx * x + sy * y);
      const most = i === 1 ? 0.3 : 0.52;
      if (Math.abs(off) > most) {
        const by = Math.sign(off) * most;
        const [cx, cy] = [sx / straight * now, sy / straight * now];
        x = cx * Math.cos(by) - cy * Math.sin(by);
        y = cx * Math.sin(by) + cy * Math.cos(by);
      }
      // It gives a little, so that a push stretches it and it draws together after.
      const keep = Math.max(0.86, Math.min(1.16, now / length));
      const by = keep + (1 - keep) * Math.min(1, dt * 5);
      at.x = up.x + x / now * length * by;
      at.y = up.y + y / now * length * by;
      at.open += (up.open - at.open) * (1 - Math.exp(-dt * 7 / this.pace));
    }
  }

  /** Twelve rows of four for the shader. */
  rows(): number[][] {
    const size = this.size;
    const far = Math.max(0, Math.min(1, (this.z - 1.15) / 3.4));
    return [
      [this.x, this.y, size, this.lean.at],
      [this.top.at, this.left.at, this.right.at, this.phase],
      [this.seed, this.hue, far, this.glow],
      [this.bead, this.bend, 0, 0],
      ...this.line.map((p) => [(p.x - this.x) / size, (p.y - this.y) / size, p.open, 0]),
    ];
  }
}
