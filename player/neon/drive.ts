import { follow, type Heard, type Moment } from "../scenes/music";
import { pitchOf } from "../scenes/pitch";
import type { Start } from "../scenes/Scene";
import { World } from "../scenes/world";

/** One row of houses for each so many units, as in the shader. One unit is about four meters. */
const GAP = 5;
/** Rows that are seen ahead. */
const AHEAD = 14;
/** The road is told to the shader at each fourth unit. */
const KNOTS = 20;
const KNOT = 4;
const BANDS = 16;
/** Seconds that a build-up lasts, which `Music` tells from 0 to 1. */
const BUILD = 8;
/** Rows of the bridge. */
const BRIDGE = 42;
/** Seconds from one evening sun to the next. */
const DAY = 1500;

type Car = { z: number; lane: number; way: number; pace: number };

const ease = (now: number, to: number, dt: number, rate: number) => follow(now, to, dt, rate, rate);

/** One night on the road. */
export class Drive extends World {
  /** How far it has gone, in units. */
  distance = 0;
  speed = 6;
  /** How much the road turns, for each `GAP` of it. The melody writes it far ahead. */
  private turns = new Map<number, number>();
  private wish = 0;
  private planned = 0;
  /** The way the road goes, against the sun. */
  heading = 0;
  readonly bands: number[] = Array(BANDS).fill(0);
  readonly cars: Car[] = [];
  /** Rows in which the tunnel begins, where the bridge begins, and where the city goes on. */
  tunnel = -100;
  bridge = -99;
  city = -98;
  open = 0;
  beat = 0;
  flash = 0;
  private rising = false;
  private lane = 0;
  private side = 0.5;
  private lean = 0;
  private bounce = 0;
  private pitch = 0.5;
  private usual = 0.5;

  constructor(start: Start) {
    super(start, 0.1);
    this.distance = 40 + Math.floor(this.roll() * 400) * GAP;
    for (let i = 0; i < 5; i++) {
      const way = i < 3 ? -1 : 1;
      this.cars.push({ z: 12 + 13 * i, lane: way * 0.52, way, pace: 5 + 2 * this.roll() });
    }
  }

  private turnAt(row: number) {
    let turn = this.turns.get(row);
    if (turn === undefined) {
      // Each piece of road is born at the far end. It follows the melody, and comes back to the sun.
      const back = -this.planned * 0.09;
      const before = this.turns.get(row - 1) ?? 0;
      const straight = row >= this.tunnel - 1 && row < this.city;
      const want = straight
        ? back * 0.8
        : this.wish * 0.06 + 0.026 * Math.sin(row * 0.19 + this.seed) + back;
      turn = before + (Math.max(-0.065, Math.min(0.065, want)) - before) * 0.3;
      this.planned += turn;
      this.turns.set(row, turn);
      this.turns.delete(row - AHEAD * 3);
    }
    return turn;
  }

  /** How much the road turns at a distance, without corners. */
  private turning(at: number) {
    const x = at / GAP;
    const row = Math.floor(x);
    const f = x - row;
    const a = this.turnAt(row);
    return a + (this.turnAt(row + 1) - a) * f * f * (3 - 2 * f);
  }

  /** How far the road is to the side, at each knot ahead. */
  private road() {
    const knots: number[] = [];
    let [x, slope] = [0, 0];
    for (let i = 0; i < KNOTS; i++) {
      knots.push(x);
      for (let k = 0; k < 2; k++) {
        const more = this.turning(this.distance + (i + k / 2 + 0.25) * KNOT) / GAP * (KNOT / 2);
        x += (slope + more / 2) * KNOT / 2;
        slope += more;
      }
    }
    return knots;
  }

  protected live(dt: number, moments: readonly Moment[], heard?: Heard) {
    const { energy, build, bass } = this.music;
    const row = Math.floor(this.distance / GAP);
    for (const moment of moments) {
      if (moment.kind === "end") continue;
      const drop = moment.kind === "drop";
      this.beat = Math.max(
        this.beat,
        (drop ? 1 : moment.place === 0 ? 0.85 : 0.55) * (0.3 + 0.7 * energy),
      );
      if (drop) {
        if (this.music.flash(moment.wait) && !this.calm) this.flash = 0.5;
        this.rising = false;
        // Without a tunnel before it, the bridge begins where the eye does not reach.
        if (this.city < row) {
          this.tunnel = this.bridge = row + AHEAD;
          this.city = this.bridge + BRIDGE;
        }
      }
    }
    this.beat = ease(this.beat, 0, dt, 4.6);
    this.flash = ease(this.flash, 0, dt, 2.2);

    if (heard) {
      this.pitch = ease(this.pitch, pitchOf(heard), dt, 0.9);
      this.usual = ease(this.usual, this.pitch, dt, 0.07);
    }
    this.wish = Math.max(-1, Math.min(1, (this.pitch - this.usual) * 7));

    // Slow songs are driven slowly. After a pause the car rolls on, a little.
    const pace = heard ? 4.6 + 5.4 * energy + 1.5 * build : 2.4;
    this.speed = ease(this.speed, this.calm ? pace * 0.5 : pace, dt, 0.55);
    this.distance += this.speed * dt;

    // The way up to a drop goes through a tunnel that ends at the drop, on a bridge.
    const left = (1 - build) * BUILD;
    if (heard && build > 0.03 && build < 0.6 && !this.rising && this.city < row) {
      this.rising = true;
      this.tunnel = row + Math.max(3, Math.round(this.speed * Math.min(2.4, left * 0.35) / GAP));
      this.bridge = this.tunnel + 100;
      this.city = this.bridge + BRIDGE;
    }
    if (this.rising) {
      const end = Math.round((this.distance + this.speed * left) / GAP);
      // As long as its end is not seen it can still move.
      if (this.bridge > row + 5) {
        this.bridge = Math.max(this.tunnel + 2, end);
        this.city = this.bridge + BRIDGE;
      }
      if (build < 0.02) this.rising = false;
    }
    const here = this.distance / GAP;
    const onBridge = here > this.bridge - 1 && here < this.city - 5;
    this.open = follow(this.open, onBridge ? 1 : 0, dt, 1.1, 0.35);

    const bands = heard?.bands;
    for (let i = 0; i < BANDS; i++) {
      const from = Math.floor(i * 3.4);
      let level = heard ? heard.mid * (1.1 - i / 30) : 0;
      if (bands) level = Math.max(...bands.slice(from, from + 4));
      this.bands[i] = follow(this.bands[i], Math.min(1, level * 1.1), dt, 13, 2.6);
    }

    const turn = this.turning(this.distance + 3);
    this.heading += this.turning(this.distance) / GAP * this.speed * dt;
    // The car leans out of a bend, wanders in its lane and dips with the bass.
    this.lane = ease(this.lane, turn * 3.2, dt, 1.6);
    this.side = 0.5 + 0.07 * Math.sin(this.time * 0.31) + 0.05 * Math.sin(this.time * 0.83);
    this.lean = ease(this.lean, this.calm ? 0 : turn * 0.45, dt, 1.4);
    this.bounce = follow(this.bounce, bass, dt, 16, 7);

    for (const car of this.cars) {
      car.z += (car.way * car.pace - this.speed) * dt;
      if (car.z < 0.4 || car.z > 72) {
        const near = car.z > 72;
        car.z = near ? 71 : 58 + 13 * this.roll();
        car.pace = car.way > 0 ? this.speed * (0.55 + 0.25 * this.roll()) : 5 + 3 * this.roll();
      }
      // The one ahead keeps its distance: nobody is driven through.
      if (car.way > 0) {
        car.lane = 0.52;
        if (car.z < 9) car.pace = ease(car.pace, this.speed * 1.12 + 0.6, dt, 2.2);
      }
    }
  }

  /** 0 when the sun goes down, as each evening begins, and 1 deep in the night. */
  private night() {
    return 0.5 - 0.5 * Math.cos((this.time / DAY) * 2 * Math.PI);
  }

  uniforms() {
    const { music, colors } = this;
    const [one, two, three] = [0, 1, 2].map((i) =>
      colors.now[i % Math.max(1, colors.now.length)] ?? [1, 0.3, 0.6]
    );
    const four = (of: number[]) => {
      const rows: number[][] = [];
      for (let i = 0; i < of.length; i += 4) rows.push(of.slice(i, i + 4));
      return rows;
    };
    const row = Math.floor(this.distance / GAP);
    return {
      road: four(this.road()),
      bands: four(this.bands),
      cars: this.cars.map((c) => [c.z, c.lane, c.way, Math.min(1, (72 - c.z) / 8)]),
      now: [this.time, this.seed, row, this.distance / GAP - row],
      sound: [music.bass, music.mid, music.high, this.beat],
      zone: [this.tunnel, this.bridge, this.city, this.open],
      sky: [this.night(), music.build, this.heading, this.flash],
      car: [this.side, this.lane * 0.35, 0.006 - 0.012 * this.bounce, this.lean],
      one: [...one, 0],
      two: [...two, 0],
      three: [...three, 0],
    };
  }
}
