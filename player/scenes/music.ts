/**
 * What every scene hears: the levels, the beats before they come, the way up to
 * a drop, the drop and the end. It draws nothing and knows no player, so a test
 * can run a whole song through it.
 */

/** What one frame of music says. All levels run from 0 to 1. */
export type Heard = {
  /** Seconds into the song. */
  at: number;
  /** Seconds that the song has in all, 0 while unknown. */
  length: number;
  bass: number;
  mid: number;
  high: number;
  /** 64 bands from low to high, for a scene that draws them. */
  bands?: readonly number[];
};

/** The steady beat that the server measured, in seconds. */
export type Grid = { bar: number; beat: number };

export type Rgb = readonly [number, number, number];

/** A repeatable row of numbers from 0 to 1. */
export function dice(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedOf(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

/**
 * Where a song has its drops, in seconds, and how loud each moment is beside
 * its loudest. The waveform is known before the music gets there.
 */
export function plan(peaks: readonly number[], length: number) {
  const step = peaks.length ? length / peaks.length : 0;
  if (!step || length < 20) return { drops: [] as number[], loud: () => undefined };
  const sums = [0];
  for (const peak of peaks) sums.push(sums[sums.length - 1] + peak * peak);
  const mean = (from: number, to: number) => {
    const a = Math.max(0, Math.min(peaks.length, Math.round(from / step)));
    const b = Math.max(0, Math.min(peaks.length, Math.round(to / step)));
    return b > a ? Math.sqrt((sums[b] - sums[a]) / (b - a)) : 0;
  };
  let most = 0;
  for (let at = 0; at < length; at += 2) most = Math.max(most, mean(at, at + 4));
  if (!most) return { drops: [] as number[], loud: () => undefined };
  const rise = (at: number) => mean(at, at + 5) - mean(at - 5, at);
  const drops: number[] = [];
  for (let at = 8; at < length - 8; at += step) {
    const here = rise(at);
    if (here < most * 0.24 || mean(at, at + 5) < most * 0.72) continue;
    const last = drops[drops.length - 1];
    if (last === undefined || at - last > 12) drops.push(at);
    else if (here > rise(last)) drops[drops.length - 1] = at;
  }
  const loud = (at: number): number | undefined => Math.min(1, mean(at - 1, at + 1.5) / most);
  return { drops, loud };
}

/**
 * Follows the beat. The server's grid gives the tempo where it is known; the
 * live bass finds it otherwise, and always corrects the place of the beat.
 */
export class BeatClock {
  /** The sudden sounds of the last seconds: when each was loudest, and how much louder it got. */
  private hits: { at: number; value: number }[] = [];
  private last = 0;
  private climb = 0;
  private before = -1;
  private since = 0;
  private looked = -10;
  private beat: number;
  /** A moment on which a beat falls, and one on which a bar begins. */
  private phase: number;
  private bar: number;
  /** How sure it is, from 0 to 1. */
  sure: number;

  constructor(private grid?: Grid) {
    this.beat = grid?.beat ?? 0;
    this.phase = grid?.bar ?? 0;
    this.bar = grid?.bar ?? 0;
    this.sure = grid ? 0.8 : 0;
  }

  hear(at: number, bass: number) {
    // After a jump in the song the past says nothing.
    if (this.before < 0 || at < this.before || at > this.before + 1) {
      this.hits = [];
      this.climb = 0;
      this.since = at;
    }
    if (bass > this.last) this.climb += bass - this.last;
    else {
      if (this.climb > 0.05) this.hits.push({ at: this.before, value: this.climb });
      this.climb = 0;
    }
    this.last = bass;
    this.before = at;
    while (this.hits.length && this.hits[0].at < at - 7) this.hits.shift();
    if (Math.abs(at - this.looked) < 0.75 || at - this.since < 3 || this.hits.length < 4) return;
    this.looked = at;
    this.look();
  }

  /** How well beats at this pace and place fit what was heard. */
  private fit(beat: number, phase: number) {
    let hit = 0;
    let all = 1e-6;
    for (const one of this.hits) {
      const beats = (one.at - phase) / beat;
      const off = Math.abs(beats - Math.round(beats)) * beat;
      all += one.value;
      if (off < 0.05) hit += one.value * (1 - off / 0.05);
    }
    return hit / all;
  }

  private look() {
    let best = { fit: 0, beat: this.beat, phase: this.phase };
    // A beat falls on one of the strongest sounds. That leaves few places to try.
    const places = [...this.hits].sort((a, b) => b.value - a.value).slice(0, 6);
    const attempt = (beat: number) => {
      for (const { at: phase } of places) {
        // Slower paces hit fewer sounds by chance, so what they hit counts for more.
        const fit = this.fit(beat, phase) * Math.sqrt(beat);
        if (fit > best.fit) best = { fit, beat, phase };
      }
    };
    if (this.grid) attempt(this.grid.beat);
    else {
      // Around the pace that music has most, 70 to 180 beats a minute, and then finer.
      for (let bpm = 70; bpm <= 180; bpm += 2) attempt(60 / bpm);
      const bpm = 60 / best.beat;
      if (best.fit) { for (let by = -1.5; by <= 1.5; by += 0.5) attempt(60 / (bpm + by)); }
    }
    if (!best.fit) return;
    const fit = best.fit / Math.sqrt(best.beat);
    this.sure += (Math.min(1, fit * 1.5) - this.sure) * 0.4;
    if (fit < 0.3) return;
    const same = this.beat && Math.abs(best.beat - this.beat) < 0.012;
    if (!same) {
      this.beat = best.beat;
      this.phase = best.phase;
      this.bar = best.phase;
      return;
    }
    // The same pace: move the place by a part, so that nothing jumps.
    const off = best.phase - this.phase;
    const by = (off - Math.round(off / this.beat) * this.beat) * 0.5;
    this.phase += by;
    this.bar += by;
  }

  /** The first beat after a moment, and its place in the bar. None is known: undefined. */
  next(after: number): { at: number; place: number } | undefined {
    if (!this.beat || this.sure < 0.25) return undefined;
    const n = Math.floor((after - this.phase) / this.beat + 1e-6) + 1;
    const at = this.phase + n * this.beat;
    const place = ((Math.round((at - this.bar) / this.beat) % 4) + 4) % 4;
    return { at, place };
  }
}

/** Follows a level quickly up and slowly down. */
export const follow = (now: number, to: number, dt: number, up: number, down: number) =>
  now + (to - now) * (1 - Math.exp(-dt * (to > now ? up : down)));

/** Seconds between bright flashes of the whole picture: they stay under three a second. */
const FLASH_GAP = 0.36;

/** Lets a bright flash through only when the last one is long enough ago. */
export class Flashes {
  private last = -1;

  /** `at` is when it flashes, in seconds of a clock that no song restarts. */
  allows(at: number) {
    // Two that come together are one flash.
    const bright = Math.abs(at - this.last) < 0.03 || at - this.last >= FLASH_GAP;
    if (bright) this.last = at;
    return bright;
  }
}

/** Something that comes in `wait` seconds. Each is told once. */
export type Moment = {
  /** The end is told a few seconds before the song ends, or when it is mixed into the next. */
  kind: "beat" | "drop" | "end";
  wait: number;
  /** The beat in its bar, from 0. */
  place: number;
};

/** Hears song after song. A new one never resets the levels, so nothing in a picture jumps. */
export class Music {
  bass = 0;
  mid = 0;
  high = 0;
  /** How much goes on beside the song itself, from 0 to 1. */
  energy = 0;
  /** Rises from 0 to 1 in the last seconds before a drop. */
  build = 0;
  private clock = new BeatClock();
  private drops: number[] = [];
  private loud: (at: number) => number | undefined = () => undefined;
  private flashes = new Flashes();
  private ran = 0;
  private asked = -1;
  private before = -1;
  private peak = 0.25;
  private ended = false;
  private mixed = false;
  private left = Infinity;

  /** `lead` is how many seconds before it sounds a scene has to know of a beat. */
  constructor(private lead = 1) {}

  /** The next song. */
  song(grid?: Grid) {
    this.mixed = !this.ended && this.left < 15;
    this.clock = new BeatClock(grid);
    this.drops = [];
    this.loud = () => undefined;
    this.asked = this.before = -1;
    this.ended = false;
    this.left = Infinity;
  }

  /** The beats that the server measured, which come a moment after the song. */
  follow(grid: Grid) {
    this.clock = new BeatClock(grid);
  }

  /** The waveform of the song, once it is there. */
  know(peaks: readonly number[], length: number) {
    const known = plan(peaks, length);
    this.drops = known.drops;
    this.loud = known.loud;
  }

  /** Whether a bright flash may come in `wait` seconds. Ask only for one that then comes. */
  flash(wait = 0) {
    return this.flashes.allows(this.ran + wait);
  }

  /** The time without music. */
  rest(dt: number) {
    this.ran += dt;
    this.bass = follow(this.bass, 0, dt, 20, 3);
    this.mid = follow(this.mid, 0, dt, 20, 3);
    this.high = follow(this.high, 0, dt, 20, 3);
    this.energy = follow(this.energy, 0, dt, 1, 0.5);
    this.build = follow(this.build, 0, dt, 1, 1);
  }

  step(dt: number, heard: Heard): Moment[] {
    const { at, length } = heard;
    this.ran += dt;
    if (this.before >= 0 && (at < this.before - 0.5 || at > this.before + 2)) {
      this.asked = at;
      this.ended = false;
    }
    this.before = at;
    this.left = length > 30 ? length - at : Infinity;
    this.bass = follow(this.bass, heard.bass, dt, 28, 6);
    this.mid = follow(this.mid, heard.mid, dt, 24, 6);
    this.high = follow(this.high, heard.high, dt, 24, 7);
    this.clock.hear(at, heard.bass);
    // How loud it is beside the song itself, or beside the last minutes.
    const live = heard.bass * 0.5 + heard.mid * 0.35 + heard.high * 0.15;
    this.peak = Math.max(live, this.peak * Math.exp(-dt / 60), 0.12);
    const known = this.loud(at + this.lead);
    const level = known === undefined ? live / this.peak : known * 0.75 + (live / this.peak) * 0.25;
    const target = Math.max(0, Math.min(1, (level - 0.25) / 0.6));
    this.energy = follow(this.energy, target, dt, 1.6, 0.8);

    const told: Moment[] = [];
    if (this.mixed) {
      this.mixed = false;
      told.push({ kind: "end", wait: 0, place: 0 });
    }
    if (!this.ended && this.left < this.lead + 3.5 && this.left > 0.5) {
      this.ended = true;
      told.push({ kind: "end", wait: Math.min(this.lead, this.left), place: 0 });
    }
    const drop = this.drops.find((d) => d > at - 0.5);
    this.build = follow(
      this.build,
      drop === undefined ? 0 : 1 - Math.min(1, Math.max(0, drop - at) / 8),
      dt,
      6,
      2,
    );
    const next = this.clock.next(Math.max(at + this.lead * 0.7, this.asked + 0.05));
    if (next && next.at <= at + this.lead) {
      this.asked = next.at;
      const falls = drop !== undefined && next.at > drop - 0.12;
      if (falls) this.drops = this.drops.filter((d) => d !== drop);
      told.push({ kind: falls ? "drop" : "beat", wait: next.at - at, place: next.place });
    } else if (!next && drop !== undefined && drop <= at + this.lead) {
      // No beat to follow, but the waveform tells the drop.
      this.drops = this.drops.filter((d) => d !== drop);
      told.push({ kind: "drop", wait: Math.max(0, drop - at), place: 0 });
    }
    return told;
  }
}
