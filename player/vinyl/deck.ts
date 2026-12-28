import { follow, type Heard, type Moment } from "../scenes/music";
import type { Start } from "../scenes/Scene";
import { World } from "../scenes/world";

/** Rings of the record that hold the waveform. */
const RINGS = 128;
/** 33⅓ turns a minute, in radians a second. */
const SPEED = (100 / 3 / 60) * 2 * Math.PI;
/** The same places as in the shader: the pivot from the middle of the record, and the grooves. */
const PIVOT = [1.08, 0.7] as const;
const [FIRST, LAST] = [0.955, 0.43];
const ARM = 1.2;
/** Beside the record, where the needle rests. */
const REST = 1.13;

/** Where the needle is when it stands `r` from the middle: on the arm's circle, at the near side. */
export function needle(r: number): [number, number] {
  const [px, py] = PIVOT;
  const d = Math.hypot(px, py);
  const along = (r * r - ARM * ARM + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, r * r - along * along));
  return [(px * along + py * off) / d, (py * along - px * off) / d];
}

type Point = readonly [number, number, number];
/** Where a point of the room is in the box, from 0 to 1. The same camera as in the shader. */
function seen(at: Point, look: Point, aspect: number): [number, number] {
  const zoom = Math.min(1.15, Math.max(0.56, aspect / 1.6));
  const eye = [look[0], 1.02 + look[1], -1.5 + look[2]];
  const unit = (v: number[]) => v.map((n) => n / Math.hypot(...v));
  const ahead = unit([look[0] * 0.35 + 0.03 - eye[0], 0.22 - eye[1], 0.86 - eye[2]]);
  const right = unit([ahead[2], 0, -ahead[0]]);
  const up = [
    ahead[1] * right[2] - ahead[2] * right[1],
    ahead[2] * right[0] - ahead[0] * right[2],
    ahead[0] * right[1] - ahead[1] * right[0],
  ];
  const d = at.map((n, i) => n - eye[i]);
  const dot = (v: number[]) => d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
  const aside = 0.25 * Math.min(1, Math.max(0, (1.4 - aspect) / 0.8));
  const x = (dot(right) / dot(ahead) * 1.35 - aside) * zoom;
  const y = (dot(up) / dot(ahead) * 1.35 - 0.05 * (1 / zoom - 1)) * zoom;
  return [0.5 + x / aspect, 0.5 - y];
}

/** How far the camera drifts, slowly, to each side. */
const DRIFT = [0.11, 0.05, 0.09] as const;
const sleeve: Point[] = [[-1.12, 0, 1.62], [-0.14, 0, 1.62], [-1.12, 0.98, 1.79], [
  -0.14,
  0.98,
  1.79,
]];
const label: Point[] = Array.from({ length: 16 }, (_, i) => [
  0.12 + 0.335 * Math.cos(i * Math.PI / 8),
  0,
  0.36 + 0.335 * Math.sin(i * Math.PI / 8),
]);

/** The parts of the box that hold the sleeve and the label, wherever the camera drifts. */
export function papers(aspect: number) {
  return [sleeve, label].map((points) => {
    const all: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const look: Point = [
        i & 1 ? DRIFT[0] : -DRIFT[0],
        i & 2 ? DRIFT[1] : -DRIFT[1],
        i & 4 ? DRIFT[2] : -DRIFT[2],
      ];
      for (const at of points) all.push(seen(at, look, aspect));
    }
    const [xs, ys] = [0, 1].map((k) => all.map((one) => one[k]));
    const [x, y] = [xs, ys].map((of) => Math.max(0, Math.min(...of) - 0.008));
    return {
      x,
      y,
      width: Math.max(0.01, Math.min(1, Math.max(...xs) + 0.008) - x),
      height: Math.max(0.01, Math.min(1, Math.max(...ys) + 0.008) - y),
    };
  });
}

/** One evening at the record player. */
export class Deck extends World {
  /** The song in the grooves, from outside to inside. */
  readonly rings: number[] = Array(RINGS).fill(0.12);
  private wanted: number[] = Array(RINGS).fill(0.12);
  turn = 0;
  speed = 0;
  /** The needle: how far it is from the middle, and how high above the record. */
  radius = REST;
  height = 0.09;
  /** How much of the side is played. */
  done = 0;
  beat = 0;
  private glow = 0;
  private waited = 0;

  constructor(start: Start) {
    super(start, 0.05);
  }

  override know(peaks: readonly number[], length: number) {
    super.know(peaks, length);
    if (!peaks.length) return;
    const most = Math.max(0.05, ...peaks);
    this.wanted = Array.from({ length: RINGS }, (_, i) => {
      const from = Math.floor(i * peaks.length / RINGS);
      const to = Math.max(from + 1, Math.floor((i + 1) * peaks.length / RINGS));
      let sum = 0;
      for (let k = from; k < to; k++) sum += peaks[k] ?? 0;
      return Math.pow(sum / (to - from) / most, 1.4);
    });
  }

  protected live(dt: number, moments: readonly Moment[], heard?: Heard) {
    for (const moment of moments) {
      if (moment.kind !== "end") {
        const much = moment.kind === "drop" ? 1 : moment.place === 0 ? 0.75 : 0.5;
        this.beat = Math.max(this.beat, much * (0.3 + 0.7 * this.music.energy));
      }
    }
    this.beat = follow(this.beat, 0, dt, 6, 4.2);
    for (let i = 0; i < RINGS; i++) {
      this.rings[i] = follow(this.rings[i], this.wanted[i], dt, 1.3, 1.3);
    }
    // The platter is heavy: it takes a moment to start, and longer to stand still.
    this.speed = follow(this.speed, heard ? SPEED : 0, dt, 1.8, 0.7);
    this.turn = (this.turn + this.speed * dt) % (2 * Math.PI);

    this.waited = heard ? 0 : this.waited + dt;
    if (heard) this.done = heard.length > 0 ? Math.min(1, heard.at / heard.length) : 0;
    // A short stop leaves the needle in its groove. After a longer one it rests beside the record.
    const goal = this.waited > 20 ? REST : FIRST - (FIRST - LAST) * this.done;
    const away = Math.abs(goal - this.radius);
    // For another place it is lifted, carried there, and set down softly.
    const lifted = away > 0.012 || goal > 1;
    const top = goal > 1 && away < 0.012 ? 0.05 : 0.11;
    this.height = follow(this.height, lifted ? top : 0, dt, 4.5, 2.6);
    if (this.height > 0.06 || !lifted) {
      const most = lifted ? 0.42 * dt : 0.02 * dt;
      this.radius += Math.max(-most, Math.min(most, (goal - this.radius) * Math.min(1, dt * 5)));
    }
    const plays = heard && this.height < 0.02;
    this.glow = follow(this.glow, plays ? 1 : 0, dt, 3, 3);
  }

  uniforms() {
    const { music, colors, time } = this;
    const [one, two, three] = [0, 1, 2].map((i) =>
      colors.now[i % Math.max(1, colors.now.length)] ?? [1, 0.6, 0.3]
    );
    const peaks: number[][] = [];
    for (let i = 0; i < RINGS; i += 4) peaks.push(this.rings.slice(i, i + 4));
    const [x, y] = needle(this.radius);
    // A record is never quite round and flat, so the needle rides a little.
    const ride = this.height < 0.02
      ? 0.0035 * (1 + Math.sin(this.turn * 2)) + 0.0025 * music.bass
      : 0;
    const drift = this.calm ? 0.25 : 1;
    return {
      box: [0, 0, 1, 1],
      view: [0, 0, 0, 0],
      now: [time, this.seed, this.turn, this.glow],
      sound: [music.bass, music.mid, music.high, this.beat],
      arm: [x, y, this.height + ride, (FIRST - this.radius) / (FIRST - LAST)],
      look: [
        DRIFT[0] * Math.sin(time * 0.047 + this.seed) * drift,
        DRIFT[1] * Math.sin(time * 0.031 + 1) * drift,
        DRIFT[2] * Math.sin(time * 0.039 + 2) * drift,
        0,
      ],
      peaks,
      one: [...one, 0],
      two: [...two, 0],
      three: [...three, 0],
    };
  }
}
