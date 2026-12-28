import { smooth } from "../scenes/colors";
import type { Heard, Moment, Rgb } from "../scenes/music";
import type { Start } from "../scenes/Scene";
import { World } from "../scenes/world";
import type { Pose } from "./figure";

/** Seconds of a whole day outside, from morning to morning. */
export const DAY = 25 * 60;
/** Meters a second between the stations, and past one. */
const FAST = 24;
const SLOW = 7;
export const STARS = 10;
/** The way starts again after this many meters, in the dark of a tunnel. All that repeats fits into it. */
const LAP = 24_000;

type Light = {
  hour: number;
  top: Rgb;
  mid: Rgb;
  low: Rgb;
  /** What falls on the land. */
  land: Rgb;
};

/** The colors of the sky through the day. Between them they go over by degrees. */
const LIGHTS: readonly Light[] = [
  {
    hour: 0,
    top: [0.008, 0.013, 0.045],
    mid: [0.02, 0.032, 0.09],
    low: [0.05, 0.07, 0.15],
    land: [0.05, 0.07, 0.13],
  },
  {
    hour: 4.4,
    top: [0.015, 0.025, 0.08],
    mid: [0.05, 0.07, 0.18],
    low: [0.16, 0.15, 0.28],
    land: [0.07, 0.09, 0.16],
  },
  {
    hour: 5.7,
    top: [0.15, 0.19, 0.42],
    mid: [0.55, 0.41, 0.58],
    low: [1, 0.62, 0.5],
    land: [0.42, 0.33, 0.4],
  },
  {
    hour: 7.5,
    top: [0.27, 0.49, 0.78],
    mid: [0.56, 0.74, 0.89],
    low: [1, 0.88, 0.74],
    land: [0.9, 0.8, 0.68],
  },
  {
    hour: 12,
    top: [0.2, 0.46, 0.8],
    mid: [0.47, 0.72, 0.92],
    low: [0.82, 0.91, 0.95],
    land: [0.95, 0.94, 0.88],
  },
  {
    hour: 16.3,
    top: [0.27, 0.45, 0.73],
    mid: [0.64, 0.71, 0.8],
    low: [1, 0.86, 0.62],
    land: [0.98, 0.84, 0.62],
  },
  {
    hour: 18.2,
    top: [0.24, 0.27, 0.54],
    mid: [0.84, 0.5, 0.52],
    low: [1, 0.64, 0.32],
    land: [0.85, 0.52, 0.34],
  },
  {
    hour: 19.4,
    top: [0.12, 0.14, 0.38],
    mid: [0.5, 0.31, 0.53],
    low: [1, 0.49, 0.43],
    land: [0.42, 0.28, 0.34],
  },
  {
    hour: 20.5,
    top: [0.035, 0.055, 0.2],
    mid: [0.1, 0.13, 0.35],
    low: [0.32, 0.28, 0.48],
    land: [0.13, 0.15, 0.27],
  },
  {
    hour: 22,
    top: [0.008, 0.013, 0.045],
    mid: [0.02, 0.032, 0.09],
    low: [0.05, 0.07, 0.15],
    land: [0.05, 0.07, 0.13],
  },
];

/** Three colors of leaves, and how much snow lies, for autumn, winter, spring and summer. */
const SEASONS: readonly { leaves: [Rgb, Rgb, Rgb]; grass: Rgb; snow: number }[] = [
  {
    leaves: [[0.86, 0.4, 0.1], [0.88, 0.64, 0.16], [0.6, 0.2, 0.1]],
    grass: [0.46, 0.45, 0.2],
    snow: 0,
  },
  {
    leaves: [[0.32, 0.29, 0.27], [0.4, 0.36, 0.32], [0.26, 0.25, 0.26]],
    grass: [0.42, 0.42, 0.36],
    snow: 1,
  },
  {
    leaves: [[0.95, 0.68, 0.76], [0.52, 0.68, 0.28], [0.9, 0.8, 0.82]],
    grass: [0.4, 0.58, 0.22],
    snow: 0,
  },
  {
    leaves: [[0.22, 0.44, 0.17], [0.34, 0.54, 0.19], [0.16, 0.36, 0.19]],
    grass: [0.36, 0.52, 0.2],
    snow: 0,
  },
];

const mix = (a: number, b: number, by: number) => a + (b - a) * by;
const blend = (a: Rgb, b: Rgb, by: number): Rgb => [
  mix(a[0], b[0], by),
  mix(a[1], b[1], by),
  mix(a[2], b[2], by),
];
const ramp = (from: number, to: number, x: number) =>
  smooth(Math.max(0, Math.min(1, (x - from) / (to - from))));

/** The light at an hour from 0 to 24. */
export function lightAt(hour: number): Omit<Light, "hour"> {
  const next = LIGHTS.findIndex((one) => one.hour > hour);
  const b = LIGHTS[next < 0 ? 0 : next];
  const a = LIGHTS[next < 0 ? LIGHTS.length - 1 : next - 1];
  const by = smooth((hour - a.hour) / ((next < 0 ? 24 : b.hour) - a.hour));
  return {
    top: blend(a.top, b.top, by),
    mid: blend(a.mid, b.mid, by),
    low: blend(a.low, b.low, by),
    land: blend(a.land, b.land, by),
  };
}

/** What lies outside, each from 0 to 1. */
type Land = { sea: number; wood: number; town: number; hills: number };
const LANDS: readonly Land[] = [
  { sea: 1, wood: 0.2, town: 0, hills: 0.25 },
  { sea: 0, wood: 1, town: 0, hills: 0.8 },
  { sea: 0, wood: 0.45, town: 0.25, hills: 1 },
  { sea: 0, wood: 0.25, town: 1, hills: 0.5 },
];

export type Star = {
  x: number;
  y: number;
  age: number;
  life: number;
  dx: number;
  dy: number;
  bright: number;
};

/** A journey by train that goes on, day after day and through the seasons. */
export class Journey extends World {
  /** From 0 to 24. */
  hour: number;
  /** Meters. */
  way = 0;
  speed = FAST;
  land: Land = { ...LANDS[0] };
  rain = 0;
  snow = 0;
  mist = 0;
  /** Where the next tunnel and the next station begin and end, in meters from the train. */
  tunnel: [number, number];
  station: [number, number];
  readonly stars: Star[] = [];
  /** From 0 for the book to 1 for the window. */
  look = 0;
  /** A flock that crosses the sky, from 0 to 1. Outside of that there is none. */
  birds = -1;
  private flight = 0.5;
  private days = 0;
  private goal: Land = LANDS[0];
  private landFor = 100;
  private wanted = { rain: 0, snow: 0, mist: 0 };
  private weatherFor: number;
  private lookFor = 40;
  /** When the last beat sounds, and when she turned the last page. */
  private beatAt = -10;
  private pageAt = 0;
  private lastStar = -10;
  private lastBirds = -60;

  constructor(start: Start) {
    super(start, 1);
    // It begins in the golden evening, so that the night comes soon.
    this.hour = 17.6;
    this.weatherFor = 150 + this.roll() * 120;
    this.tunnel = [3800, 4060];
    this.station = [1900, 2030];
  }

  /** From 0 by day to 1 at night. */
  get night() {
    return this.hour > 12 ? ramp(19.3, 21.3, this.hour) : 1 - ramp(4.3, 6, this.hour);
  }

  /** The season is that of the day, and goes over to the next at night. */
  get season() {
    const by = this.hour > 12 ? ramp(22, 24, this.hour) : 1;
    const day = this.hour > 12 ? this.days : this.days - 1;
    const [a, b] = [0, 1].map((n) => SEASONS[(((day + n) % 4) + 4) % 4]);
    return {
      leaves: a.leaves.map((leaf, i) => blend(leaf, b.leaves[i], by)),
      grass: blend(a.grass, b.grass, by),
      snow: mix(a.snow, b.snow, by),
    };
  }

  protected live(dt: number, moments: readonly Moment[], heard?: Heard) {
    this.ride(dt);
    this.change(dt);
    for (const star of this.stars) star.age += dt;
    for (let i = this.stars.length - 1; i >= 0; i--) {
      if (this.stars[i].age > this.stars[i].life) this.stars.splice(i, 1);
    }
    for (const moment of moments) this.answer(moment);
    // Now and then one falls also when nothing plays.
    if (!heard && this.time - this.lastStar > 14) this.fall(0, 0.6);

    if (this.birds >= 0) {
      this.birds += dt / 26;
      if (this.birds > 1) this.birds = -1;
    } else if (this.night < 0.2 && this.rain + this.snow < 0.3 && this.time - this.lastBirds > 75) {
      this.flock();
    }
    this.lookFor -= dt;
    // She dreams at the window for about a minute, then reads a page or so.
    if (this.lookFor < -20) this.lookFor = 45 + this.roll() * 25;
    const to = this.lookFor > 0 ? 1 : 0;
    if (this.look < 0.1 && this.time - this.pageAt > 34) this.pageAt = this.time;
    this.look += (to - this.look) * (1 - Math.exp(-dt * 0.9));
  }

  private ride(dt: number) {
    // It slows down for a station, and nobody feels it.
    const [from, until] = this.station;
    const near = Math.max(from - 40, -until, 0);
    const wish = mix(SLOW, FAST, Math.min(1, near / 330));
    this.speed += (wish - this.speed) * (1 - Math.exp(-dt * 0.5));
    const by = this.speed * dt;
    this.way += by;
    this.tunnel = [this.tunnel[0] - by, this.tunnel[1] - by];
    this.station = [this.station[0] - by, this.station[1] - by];
    if (this.station[1] < -60) {
      const at = 3600 + this.roll() * 3200;
      this.station = [at, at + 110 + this.roll() * 50];
    }
    if (this.tunnel[1] < -60) {
      const at = 5200 + this.roll() * 5000;
      this.tunnel = [at, at + 220 + this.roll() * 160];
    }
    // Never both at once.
    if (this.tunnel[1] > this.station[0] - 300 && this.tunnel[0] < this.station[1] + 300) {
      const on = this.station[1] + 500 - this.tunnel[0];
      if (this.tunnel[0] > 200) this.tunnel = [this.tunnel[0] + on, this.tunnel[1] + on];
      else {
        const later = this.tunnel[1] + 500 - this.station[0];
        this.station = [this.station[0] + later, this.station[1] + later];
      }
    }
    if (this.way > LAP && this.tunnel[0] < -90 && this.tunnel[1] > 90) this.way -= LAP;
  }

  private change(dt: number) {
    // The evening takes its time.
    const pace = this.hour > 17.5 && this.hour < 21.5
      ? 0.62
      : this.hour < 4 || this.hour > 23
      ? 1.2
      : 1.12;
    this.hour += dt * 24 / DAY * pace;
    if (this.hour >= 24) {
      this.hour -= 24;
      this.days++;
    }

    this.landFor -= dt;
    if (this.landFor < 0) {
      this.landFor = 80 + this.roll() * 80;
      const others = LANDS.filter((one) => one !== this.goal);
      this.goal = others[Math.floor(this.roll() * others.length)];
    }
    for (const key of ["sea", "wood", "town", "hills"] as const) {
      const by = dt / 34;
      this.land[key] += Math.max(-by, Math.min(by, this.goal[key] - this.land[key]));
    }

    this.weatherFor -= dt;
    if (this.weatherFor < 0) {
      const dry = !this.wanted.rain && !this.wanted.snow && !this.wanted.mist;
      const roll = this.roll();
      const cold = this.season.snow > 0.5;
      this.wanted = { rain: 0, snow: 0, mist: 0 };
      if (dry) {
        if (roll < 0.55) this.wanted[cold ? "snow" : "rain"] = 0.6 + this.roll() * 0.4;
        else this.wanted.mist = 0.7 + this.roll() * 0.3;
      }
      this.weatherFor = dry ? 110 + this.roll() * 90 : 170 + this.roll() * 190;
    }
    for (const key of ["rain", "snow", "mist"] as const) {
      const by = dt / 40;
      this[key] += Math.max(-by, Math.min(by, this.wanted[key] - this[key]));
    }
  }

  private answer({ kind, wait, place }: Moment) {
    const { energy } = this.music;
    if (kind === "beat") {
      if (place % 2 === 0) this.beatAt = this.time + wait;
      // One on a strong beat, and not on each.
      const pause = 7 - energy * 4.5;
      if (place === 0 && energy > 0.2 && this.time + wait - this.lastStar > pause) {
        this.fall(wait, 0.55 + energy * 0.35);
      }
      return;
    }
    // A shower for the drop, and a last one for the end.
    const count = kind === "end" || this.calm ? 1 : 8;
    for (let i = 0; i < count; i++) {
      this.fall(wait + i * 0.17 + this.roll() * 0.1, 0.7 + this.roll() * 0.3);
    }
    if (kind === "drop") {
      this.lookFor = 11;
      if (this.night < 0.2) this.flock();
    }
  }

  /** Lets a star fall in `wait` seconds, when the sky is dark and clear enough. */
  private fall(wait: number, bright: number) {
    if (this.night < 0.6 || this.rain + this.snow + this.mist > 1.1) return;
    if (this.stars.length >= STARS) return;
    this.lastStar = this.time + wait;
    // She looks up to see it.
    this.lookFor = Math.max(this.lookFor, 5);
    const steep = 0.28 + this.roll() * 0.3;
    const quick = 0.55 + this.roll() * 0.35;
    this.stars.push({
      x: -0.35 + this.roll() * 1.05,
      y: 0.24 + this.roll() * 0.18,
      age: -wait,
      life: 0.9 + this.roll() * 0.5,
      dx: -quick * Math.cos(steep),
      dy: -quick * Math.sin(steep),
      bright,
    });
  }

  private flock() {
    if (this.birds >= 0) return;
    this.birds = 0;
    this.lastBirds = this.time;
    this.flight = this.roll();
  }

  /** What she who sits by the window does now, and in which light. */
  pose(): Pose {
    const light = lightAt(this.hour);
    const t = this.time;
    const inside = this.tunnel[0] < 0 && this.tunnel[1] > 0 ? 1 : 0;
    const dark = Math.max(this.night, inside);
    const since = Math.max(0, t - this.beatAt) * 7;
    const blink = t % 5.3 < 0.24 ? Math.sin((t % 5.3) / 0.24 * Math.PI) : 0;
    const page = (t - this.pageAt) / 1.3;
    const rides = this.calm ? 0 : this.speed / FAST;
    return {
      time: this.calm ? 0 : t,
      look: this.look,
      blink: this.calm ? 0 : blink,
      nod: this.calm || t < this.beatAt ? 0 : this.music.energy * since * Math.exp(1 - since),
      page: page < 1 && !this.calm ? smooth(page) : -1,
      lamp: mix(0.45, 1, Math.max(dark, ramp(17.5, 19.5, this.hour))),
      dark,
      sky: blend(light.low, light.mid, 0.4).map((v) => v * (1 - 0.9 * inside)),
      cloth: this.colors.now[0] ?? [0.8, 0.3, 0.2],
      other: this.colors.now[1] ?? [0.9, 0.7, 0.4],
      rock: [
        rides * (0.0011 * Math.sin(t * 1.9) + 0.0006 * Math.sin(t * 4.3)),
        rides * (0.0013 * Math.sin(t * 2.6 + 1) + 0.0007 * Math.sin(t * 6.1)),
      ],
    };
  }

  uniforms() {
    const light = lightAt(this.hour);
    const { leaves, grass, snow } = this.season;
    const { bass, high, energy } = this.music;
    // The sun goes from left to right over the window, and the moon after it.
    const sun = (this.hour - 5.6) / 13.9;
    const moon = ((this.hour + 24 - 20.4) % 24) / 8.6;
    const stars: number[][] = [];
    for (let i = 0; i < STARS; i++) {
      const s = this.stars[i];
      if (!s) stars.push([0, 0, 0, 0], [0, 0, 0, 0]);
      else stars.push([s.x, s.y, s.age, s.life], [s.dx, s.dy, s.bright, 1]);
    }
    const colors = this.colors.now;
    return {
      now: [this.time, this.seed, this.way, this.calm ? 0 : 1],
      skyTop: [...light.top, this.night],
      skyMid: [...light.mid, this.mist],
      skyLow: [...light.low, this.rain],
      landLight: [...light.land, this.snow],
      sun: [
        mix(-0.3, 0.3, sun),
        Math.sin(sun * Math.PI) * 0.72 - 0.02,
        mix(0.4, -0.3, moon),
        Math.sin(Math.min(1, moon) * Math.PI) * 0.34 - 0.03,
      ],
      land: [this.land.sea, this.land.wood, this.land.town, this.land.hills],
      places: [...this.tunnel, ...this.station],
      sound: [bass, high, energy, this.look],
      more: [this.speed, snow, this.birds, this.flight],
      leafA: [...leaves[0], 1],
      leafB: [...leaves[1], 1],
      leafC: [...leaves[2], 1],
      grass: [...grass, 1],
      cloth: [...(colors[0] ?? [0.8, 0.3, 0.2]), 1],
      other: [...(colors[1] ?? [0.9, 0.7, 0.4]), 1],
      stars,
    };
  }
}
