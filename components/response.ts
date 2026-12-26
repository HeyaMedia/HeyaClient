// How loud the engine's filters make each frequency, in decibels. The formulas
// are the ones in ext/heya-native/src/audio/dsp.rs.
import type { AudioCorrection } from "heya-native";

const RATE = 48000;
export const bandFrequencies = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export type FilterKind = "PK" | "LSC" | "HSC";

/** A filter's two polynomials at a sample rate: b0, b1, b2, a0, a1, a2. */
export function coefficients(
  kind: FilterKind,
  frequency: number,
  q: number,
  db: number,
  rate: number,
) {
  const a = 10 ** (db / 40);
  const w = 2 * Math.PI * frequency / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const k = 2 * Math.sqrt(a) * alpha;
  const sign = kind === "HSC" ? -1 : 1;
  return kind === "PK"
    ? [1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a]
    : [
      a * (a + 1 - sign * (a - 1) * cos + k),
      sign * 2 * a * (a - 1 - sign * (a + 1) * cos),
      a * (a + 1 - sign * (a - 1) * cos - k),
      a + 1 + sign * (a - 1) * cos + k,
      sign * -2 * (a - 1 + sign * (a + 1) * cos),
      a + 1 + sign * (a - 1) * cos - k,
    ];
}

/** One filter's gain at each of `at`, in hertz. */
function filter(kind: FilterKind, frequency: number, q: number, db: number, at: number[]) {
  const [b0, b1, b2, a0, a1, a2] = coefficients(kind, frequency, q, db, RATE);
  return at.map((hertz) => {
    const x = 2 * Math.PI * hertz / RATE;
    const power = (c0: number, c1: number, c2: number) =>
      (c0 + c1 * Math.cos(x) + c2 * Math.cos(2 * x)) ** 2 +
      (c1 * Math.sin(x) + c2 * Math.sin(2 * x)) ** 2;
    return 10 * Math.log10(power(b0, b1, b2) / power(a0, a1, a2));
  });
}
const sum = (curves: number[][], at: number[]) =>
  at.map((_, i) => curves.reduce((total, curve) => total + curve[i], 0));

/** The ten bands together. */
export const toneResponse = (gains: number[], at: number[]) =>
  sum(
    gains.map((db, i) =>
      i === 0 || i === 9
        ? filter(i ? "HSC" : "LSC", bandFrequencies[i], 0.7, db, at)
        : filter("PK", bandFrequencies[i], 1.4, db, at)
    ),
    at,
  );
/** A headphone correction, without the preamp that only makes room for it. */
export const correctionResponse = (correction: AudioCorrection, at: number[]) =>
  sum(
    correction.filters.map((f) => filter(f.kind as FilterKind, f.frequency, f.q, f.gainDb, at)),
    at,
  );
