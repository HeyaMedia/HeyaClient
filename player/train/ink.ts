import type { CanvasRenderingContext2D } from "nsh";

export type Move = (x: number, y: number) => [number, number];
export type Paint = string | ReturnType<CanvasRenderingContext2D["createLinearGradient"]>;

const known = new Map<string, (string | number)[]>();
/** Walks along a path of M, L, C, Q and Z, and may bend each of its points. */
export function trace(cx: CanvasRenderingContext2D, d: string, bend?: Move) {
  let parts = known.get(d);
  if (!parts) {
    parts = (d.match(/[MLCQZ]|-?[\d.]+/g) ?? []).map((s) => /[MLCQZ]/.test(s) ? s : Number(s));
    known.set(d, parts);
  }
  let command = "M";
  let i = 0;
  const point = (): [number, number] => {
    const x = parts[i++] as number;
    const y = parts[i++] as number;
    return bend ? bend(x, y) : [x, y];
  };
  while (i < parts.length) {
    if (typeof parts[i] === "string") command = parts[i++] as string;
    if (command === "M") {
      cx.moveTo(...point());
      command = "L";
    } else if (command === "L") cx.lineTo(...point());
    else if (command === "Q") cx.quadraticCurveTo(...point(), ...point());
    else if (command === "C") cx.bezierCurveTo(...point(), ...point(), ...point());
    else cx.closePath();
  }
}

export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const css = (c: readonly number[], a = 1) =>
  `rgba(${c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(",")},${a})`;
export const blend = (a: readonly number[], b: readonly number[], k: number) =>
  a.map((v, i) => mix(v, b[i] ?? 0, k));

/** The light that falls on every color, and the colors that it gave. */
let tint: readonly number[] = [1, 1, 1];
const lit = new Map<string, string>();
/** The same color in the light of the hour. */
export function under(color: string) {
  const known = lit.get(color);
  if (known) return known;
  const hex = color.startsWith("#");
  const part = hex
    ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    : (color.match(/[\d.]+/g) ?? []).map((v, i) => i < 3 ? Number(v) / 255 : Number(v));
  const out = css(part.slice(0, 3).map((v, i) => v * (tint[i] ?? 1)), hex ? 1 : part[3] ?? 1);
  if (lit.size > 400) lit.clear();
  lit.set(color, out);
  return out;
}

export const LINE = "#4a2430";
export const HAIR = {
  base: "#7a4038",
  shade: "#51283a",
  deep: "#3a1d30",
  light: "#b0694c",
  ring: "#e6a573",
};
export const SKIN = { base: "#ffe3d2", shade: "#f0b3a4", line: "#a8574f" };
export const KNIT = { base: "#f6e6d3", shade: "#d9b9ab", deep: "#b48f90", line: "#8d6266" };

export type Fill = (d: string, paint: Paint, bend?: Move) => void;
export type Line = (d: string, width: number, color: string, bend?: Move) => void;
export type Shape = (
  d: string,
  paint: Paint,
  color: string,
  inside?: () => void,
  bend?: Move,
  width?: number,
) => void;

/** What draws a flat shape, a line, and a shape with a line round it. */
export type Tools = { fill: Fill; line: Line; shape: Shape };

/** Sets the light of the hour. */
export function lightUp(now: readonly number[]) {
  if (now.every((v, i) => v === tint[i])) return;
  tint = now;
  lit.clear();
}
