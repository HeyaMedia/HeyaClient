import type { Rgb } from "./music";

/** Seconds in which the colors go over to the next cover. */
const BLEND = 5;
/** A cover's colors come in two steps, first Heya's own. Only what stays this long counts. */
const SETTLE = 0.6;
const same = (a: readonly Rgb[], b: readonly Rgb[]) =>
  a.length === b.length && a.every((c, i) => c.every((v, j) => Math.abs(v - b[i][j]) < 1e-4));
export const smooth = (x: number) => x * x * (3 - 2 * x);

/** Colors that go over to the next cover's by degrees. */
export class Colors {
  now: readonly Rgb[];
  private from: readonly Rgb[];
  private to: readonly Rgb[];
  private done = 1;
  private waiting = 0;

  constructor(first: readonly Rgb[]) {
    this.now = this.from = this.to = first;
  }

  step(dt: number, wanted: readonly Rgb[]) {
    if (same(wanted, this.to)) this.waiting = 0;
    else {
      this.waiting += dt;
      if (this.waiting >= SETTLE) {
        this.from = this.now;
        this.to = wanted;
        this.done = this.waiting = 0;
      }
    }
    if (this.done >= 1) return;
    this.done = Math.min(1, this.done + dt / BLEND);
    const by = smooth(this.done);
    const at = (all: readonly Rgb[], i: number) => all[i % Math.max(1, all.length)] ?? [1, 1, 1];
    this.now = this.to.map((_, i) => {
      const [a, b] = [at(this.from, i), at(this.to, i)];
      return [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * by) as unknown as Rgb;
    });
  }
}
