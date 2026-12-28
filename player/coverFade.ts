// Interpolate display colors in OKLCH. Convert each endpoint once per transition.
// The shortest hue arc keeps complementary covers from passing through gray.
import { type ButtonTone, channels, paintedTone } from "../theme";

const linear = (byte: number) => {
  const x = byte / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
const byte = (value: number) => {
  const x = Math.max(0, Math.min(1, value));
  return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
};

function lch(color: string) {
  const [r, g, b] = channels(color).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    light: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    chroma: Math.hypot(a, y),
    hue: Math.atan2(y, a),
  };
}

function rgb(light: number, a: number, b: number) {
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const tau = Math.PI * 2;
export function colorRamp(from: string, to: string) {
  if (from === to) return () => to;
  const start = lch(from);
  const end = lch(to);
  if (start.chroma < 0.0001) start.hue = end.hue;
  if (end.chroma < 0.0001) end.hue = start.hue;
  const turn = (end.hue - start.hue + tau * 1.5) % tau - Math.PI;
  return (t: number) => {
    if (t <= 0) return from;
    if (t >= 1) return to;
    const light = start.light + (end.light - start.light) * t;
    const hue = start.hue + turn * t;
    const chroma = start.chroma + (end.chroma - start.chroma) * t;
    const a = Math.cos(hue) * chroma;
    const b = Math.sin(hue) * chroma;
    // Keep hue and lightness when a saturated arc leaves the sRGB gamut.
    let result = rgb(light, a, b);
    if (result.some((v) => v < 0 || v > 1)) {
      let lo = 0, hi = 1;
      for (let n = 0; n < 7; n++) {
        const mid = (lo + hi) / 2;
        if (rgb(light, a * mid, b * mid).some((v) => v < 0 || v > 1)) hi = mid;
        else lo = mid;
      }
      result = rgb(light, a * lo, b * lo);
    }
    const n = (byte(result[0]) << 16) | (byte(result[1]) << 8) | byte(result[2]);
    return "#" + n.toString(16).padStart(6, "0");
  };
}

export const ease = (t: number) => t * t * (3 - 2 * t);

export function toneRamp(from: ButtonTone, to: ButtonTone, paper: boolean) {
  const accent = colorRamp(from.accent, to.accent);
  const text = colorRamp(from.onPrimary, to.onPrimary);
  const flow = to.flow.map((end, i) => colorRamp(from.flow[i] ?? from.flow[0], end));
  return (t: number) =>
    t <= 0
      ? from
      : t >= 1
      ? to
      : paintedTone(accent(t), text(t), flow.map((sample) => sample(t)), paper, true, true);
}
