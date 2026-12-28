import {
  Canvas,
  type CanvasRenderingContext2D,
  computed,
  effect,
  lifecycle,
  Shader,
  shadersAvailable,
  signal,
  type StyleProp,
  untracked,
  type ViewStyle,
} from "nsh";
import { currentWindow, isAvailable } from "nsh/desktop";
import { t } from "../i18n";
import type { AudioLevels } from "heya-native";
import { Audio } from "./audio";
import { artPalette } from "../api/palettes";
import { paused, playing } from "../store";
import { ink, reduceMotion, type } from "../theme";
import { isMusic, nativeActive } from "./engine";
import { Colors } from "./scenes/colors";
import type { Rgb } from "./scenes/music";

const FRAME_MS = 1000 / 60;
const REDUCED_MS = 250;
const FEW_MS = 120;

/** Runs only for the mounted, visible visualizer. Return false when it has settled. */
export function visualizerFrames(
  step: (seconds: number, reduced: boolean) => boolean,
  /** Only a few frames a second, for the small pictures from which one chooses. */
  few = false,
) {
  const length = few ? FEW_MS : FRAME_MS;
  const win = isAvailable ? currentWindow() : null;
  effect(() => {
    paused();
    playing();
    nativeActive();
    const reduced = reduceMotion();
    const state = win?.state();
    if (lifecycle() === "background" || state?.minimized || state?.visible === false) return;

    if (reduced) {
      if (!untracked(() => step(REDUCED_MS / 1000, true))) return;
      const timer = setInterval(() => {
        if (!step(REDUCED_MS / 1000, true)) clearInterval(timer);
      }, REDUCED_MS);
      return () => clearInterval(timer);
    }

    let last: number | undefined;
    let next = 0;
    let frame = requestAnimationFrame(function tick(now) {
      if (now + 0.75 >= next) {
        const elapsed = last === undefined ? length : Math.min(now - last, REDUCED_MS);
        // Keep the cadence on high-refresh screens and skip time lost to a stall.
        next = (last !== undefined && now < next + length ? next : now) + length;
        last = now;
        if (!step(elapsed / 1000, false)) return;
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  });
}

const ALL_BANDS = 64;
let bandsAt = -1;
let bands: number[] = [];

/**
 * Spectrum levels, 0 to 1, low to high. The engine smooths them for each time that it is asked, so
 * it is asked once a frame, for all pictures together.
 */
export function soundBands(count: number): number[] {
  const at = performance.now();
  if (at - bandsAt > 8 || at < bandsAt) {
    bandsAt = at;
    bands = Audio.spectrum(ALL_BANDS);
  }
  if (count === ALL_BANDS) return bands;
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor(i * ALL_BANDS / count);
    const to = Math.max(from + 1, Math.floor((i + 1) * ALL_BANDS / count));
    let most = 0;
    for (let n = from; n < to; n++) most = Math.max(most, bands[n] ?? 0);
    return most;
  });
}

const silence: AudioLevels = { leftRms: 0, rightRms: 0, leftPeak: 0, rightPeak: 0 };
const musicPlaying = () => isMusic(playing()) && !paused();

function stereoLevels(): AudioLevels {
  if (nativeActive()) return Audio.levels();
  if (!musicPlaying()) return silence;
  // Around -18 dBFS of RMS, where music sits on a 0 VU meter.
  const phase = Date.now() / 1000;
  const pulse = Math.max(0, Math.sin(phase * 2 * Math.PI * 1.9)) ** 4;
  const leftRms = 0.08 + 0.09 * pulse + 0.02 * Math.sin(phase * 5);
  const rightRms = 0.08 + 0.09 * pulse + 0.02 * Math.sin(phase * 4 + 0.8);
  return { leftRms, rightRms, leftPeak: leftRms * 3.2, rightPeak: rightRms * 3.2 };
}

type Shade = { rgb: number[]; css: string };
/** `stars` colors the starfield's tinted fifth; the rest stay white-blue. */
export type VisualizerPalette = {
  low: Shade;
  mid: Shade;
  high: Shade;
  stars: string[];
  /** For the scenes such as Matsuri, as red, green and blue from 0 to 1. */
  fires: Rgb[];
};

/** Hibiki's star hues: reds, ambers, teals, blues and pinks. */
const STAR_HUES = [5, 15, 40, 50, 175, 190, 215, 225, 310, 330];

/** Heya's own colors, green to yellow to red as level meters run. */
const meterPalette: VisualizerPalette = {
  low: { rgb: [0.20, 0.93, 0.50, 1], css: "#33ed80" },
  mid: { rgb: [0.99, 0.87, 0.27, 1], css: "#fcde45" },
  high: { rgb: [1, 0.31, 0.34, 1], css: "#ff4f57" },
  stars: STAR_HUES.map((hue) => shadeOf([hue, 0.7, 0.75]).css),
  fires: [350, 205, 275, 130].map((hue) => lightOf([hue, 0.9, 0.6])),
};

type Hsl = [hue: number, saturation: number, lightness: number];

export function toHsl(hex: string): Hsl | undefined {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function shadeOf([h, s, l]: Hsl): Shade {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const rgb = [f(0), f(8), f(4)];
  const css = "#" + rgb.map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("");
  return { rgb: [...rgb, 1], css };
}

function rgbOf(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function lightOf(color: Hsl): Rgb {
  const [r, g, b] = shadeOf(color).rgb;
  return [r, g, b];
}

const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/** The cover's colorful ones, lifted and saturated to glow on the dark stage. Undefined
 * for a cover with no clear color, which keeps Heya's own. */
function coverPalette(colors: string[]): VisualizerPalette | undefined {
  const vivid = colors.map(toHsl).filter((c): c is Hsl => !!c && c[1] >= 0.22 && c[2] >= 0.1);
  if (!vivid.length) return undefined;
  const [first] = vivid;
  const second = vivid.find(([h]) => hueGap(h, first[0]) >= 36) ??
    [(first[0] + 36) % 360, first[1], first[2]];
  const lift = ([h, s]: Hsl, lightness: number): Hsl => [h, Math.max(s, 0.62), lightness];
  const low = lift(first, 0.58);
  const mid = lift(second, 0.66);
  return {
    low: shadeOf(low),
    mid: shadeOf(mid),
    high: shadeOf(lift(second, 0.84)),
    stars: [
      shadeOf(lift(first, 0.75)).css,
      shadeOf(lift(second, 0.75)).css,
      shadeOf([first[0], 0.5, 0.86]).css,
    ],
    fires: [lift(first, 0.6), lift(second, 0.6), lift([(first[0] + 180) % 360, 0.7, 0], 0.66)]
      .map(lightOf),
  };
}

/** The playing cover's main colors as the server reads them, most prominent first. */
const coverColors = signal<string[]>([]);

/** The visualizer's colors: the playing cover's, else Heya's own. */
export const visualizerPalette = computed(() => coverPalette(coverColors()) ?? meterPalette);

/** Follow the playing cover's colors while the visualizer shows. */
export function followCoverColors() {
  effect(() => {
    const item = playing();
    let current = true;
    void artPalette(isMusic(item) ? item.image : undefined).then((colors) => {
      if (current) coverColors.set(colors);
    });
    return () => {
      current = false;
    };
  });
}

/** 0 VU sits at -18 dBFS of RMS, the usual digital alignment. */
const VU_REFERENCE = -18;
const VU_SPREAD = (47 * Math.PI) / 180;
/** Scale marks in VU; the major ones carry labels. */
const VU_MARKS: [vu: number, major: boolean][] = [
  [-20, true],
  [-10, true],
  [-7, true],
  [-5, true],
  [-3, true],
  [-2, false],
  [-1, false],
  [0, true],
  [1, false],
  [2, false],
  [3, true],
];
const VU_FONT = type.mono.fontFamily;

/** Where a reading sits on the scale, 0 at -20 and 1 at +3. The scale runs linear in
 * voltage, as a real meter's does, so 0 VU lands about two thirds along. */
function vuPosition(vu: number) {
  const low = 10 ** (-20 / 20);
  const high = 10 ** (3 / 20);
  return Math.max(-0.04, Math.min(1.06, (10 ** (vu / 20) - low) / (high - low)));
}

type Needle = { position: number; speed: number; led: number };

/** A damped spring: a real needle's 300 ms rise, with a touch of overshoot. */
function moveNeedle(needle: Needle, rms: number, peak: number, elapsed: number, reduced: boolean) {
  const target = vuPosition(20 * Math.log10(Math.max(rms, 1e-6)) - VU_REFERENCE);
  if (reduced) {
    needle.position = target;
    needle.speed = 0;
  } else {
    for (let left = elapsed; left > 0; left -= 1 / 240) {
      const dt = Math.min(left, 1 / 240);
      needle.speed += ((target - needle.position) * 190 - needle.speed * 21) * dt;
      needle.position += needle.speed * dt;
    }
  }
  // The peak light: within 3 dB of full scale, held long enough to see.
  needle.led = peak >= 10 ** (-3 / 20) ? 0.6 : Math.max(0, needle.led - elapsed);
  return Math.abs(needle.speed) > 0.002 || Math.abs(needle.position - target) > 0.002 ||
    needle.led > 0;
}

function roundedRect(
  cx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  cx.beginPath();
  cx.moveTo(x + r, y);
  cx.arcTo(x + w, y, x + w, y + h, r);
  cx.arcTo(x + w, y + h, x, y + h, r);
  cx.arcTo(x, y + h, x, y, r);
  cx.arcTo(x, y, x + w, y, r);
  cx.closePath();
}

const alpha = (css: string, a: number) =>
  css + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");

/** One analog meter: a backlit face, the dB scale with its red zone, the needle and a peak light. */
function drawMeter(
  cx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  needle: Needle,
  channel: string,
  colors: VisualizerPalette,
) {
  const { x, y, w, h } = box;
  const s = Math.max(0.55, Math.min(1.7, h / 230));
  const px = x + w / 2;
  const py = y + h * 0.88;
  const r = Math.min(w * 0.44, h * 0.74);
  const at = (position: number) => -Math.PI / 2 - VU_SPREAD + position * 2 * VU_SPREAD;
  const hot = meterPalette.high.css;
  const lit = Math.max(0, Math.min(1, needle.position));

  roundedRect(cx, x, y, w, h, 16 * s);
  const face = cx.createLinearGradient(0, y, 0, y + h);
  face.addColorStop(0, "#1b1c24");
  face.addColorStop(1, "#0e0f14");
  cx.fillStyle = face;
  cx.fill();
  // The backlight swells with the music.
  cx.save();
  cx.clip();
  const glow = cx.createRadialGradient(px, py - r * 0.5, 0, px, py - r * 0.5, r * 1.15);
  glow.addColorStop(0, alpha(colors.low.css, 0.12 + 0.26 * lit));
  glow.addColorStop(1, alpha(colors.low.css, 0));
  cx.fillStyle = glow;
  cx.fillRect(x, y, w, h);
  cx.restore();
  roundedRect(cx, x + 0.5, y + 0.5, w - 1, h - 1, 16 * s);
  cx.strokeStyle = ink.rule;
  cx.lineWidth = 1;
  cx.stroke();

  // The scale to 0 VU, then the red zone.
  const zero = vuPosition(0);
  cx.lineCap = "butt";
  cx.beginPath();
  cx.arc(px, py, r, at(0), at(zero));
  cx.strokeStyle = alpha(ink.text, 0.55);
  cx.lineWidth = 1.5 * s;
  cx.stroke();
  cx.beginPath();
  cx.arc(px, py, r + 3 * s, at(zero), at(1));
  cx.strokeStyle = hot;
  cx.lineWidth = 6 * s;
  cx.stroke();

  cx.textAlign = "center";
  cx.textBaseline = "middle";
  for (const [vu, major] of VU_MARKS) {
    const a = at(vuPosition(vu));
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const inner = r - (major ? 13 : 7) * s;
    cx.beginPath();
    cx.moveTo(px + cos * inner, py + sin * inner);
    cx.lineTo(px + cos * r, py + sin * r);
    cx.strokeStyle = vu > 0 ? hot : alpha(ink.text, 0.7);
    cx.lineWidth = (major ? 2 : 1.2) * s;
    cx.stroke();
    if (!major) continue;
    const label = r + 20 * s;
    cx.fillStyle = vu > 0 ? hot : alpha(ink.text, 0.8);
    cx.font = "600 " + Math.round(13 * s) + "px " + VU_FONT;
    cx.fillText(vu > 0 ? "+" + vu : String(Math.abs(vu)), px + cos * label, py + sin * label);
  }

  cx.fillStyle = alpha(ink.text, 0.5);
  cx.font = "700 " + Math.round(26 * s) + "px " + VU_FONT;
  cx.fillText("VU", px, py - r * 0.4);
  cx.font = "600 " + Math.round(13 * s) + "px " + VU_FONT;
  cx.textAlign = "left";
  cx.fillText(channel, x + 18 * s, y + 22 * s);

  // The peak light, top right.
  const ledX = x + w - 22 * s;
  const ledY = y + 22 * s;
  cx.textAlign = "right";
  cx.font = "600 " + Math.round(10 * s) + "px " + VU_FONT;
  cx.fillStyle = alpha(ink.text, 0.45);
  cx.fillText("PEAK", ledX - 11 * s, ledY);
  cx.save();
  if (needle.led > 0) {
    cx.shadowColor = hot;
    cx.shadowBlur = 14 * s;
  }
  cx.beginPath();
  cx.arc(ledX, ledY, 5 * s, 0, Math.PI * 2);
  cx.fillStyle = needle.led > 0 ? hot : "#3a1d22";
  cx.fill();
  cx.restore();

  // The needle, rising from under its housing.
  const a = at(needle.position);
  cx.save();
  cx.shadowColor = colors.low.css;
  cx.shadowBlur = 12 * s;
  cx.lineCap = "round";
  cx.beginPath();
  cx.moveTo(px + Math.cos(a) * r * 0.1, py + Math.sin(a) * r * 0.1);
  cx.lineTo(px + Math.cos(a) * r * 1.04, py + Math.sin(a) * r * 1.04);
  cx.strokeStyle = "#f6f3ec";
  cx.lineWidth = 2.2 * s;
  cx.stroke();
  cx.restore();
  // A low dome over the pivot, from the face's bottom edge.
  const bottom = y + h - 1;
  cx.beginPath();
  cx.ellipse(px, bottom, r * 0.3, bottom - py + r * 0.12, 0, Math.PI, 0);
  cx.closePath();
  cx.fillStyle = "#08090c";
  cx.fill();
  cx.strokeStyle = ink.rule;
  cx.lineWidth = 1;
  cx.stroke();
}

/** Two analog VU meters, side by side where the stage is wide and stacked where it is tall. */
export function VuMeters(p: { small?: boolean; style?: StyleProp<ViewStyle> }) {
  const needles: Needle[] = [
    { position: -0.04, speed: 0, led: 0 },
    { position: -0.04, speed: 0, led: 0 },
  ];
  const drawTick = signal(0);
  visualizerFrames((elapsed, reduced) => {
    const levels = stereoLevels();
    const left = moveNeedle(needles[0], levels.leftRms, levels.leftPeak, elapsed, reduced);
    const right = moveNeedle(needles[1], levels.rightRms, levels.rightPeak, elapsed, reduced);
    drawTick.update((n) => n + 1);
    return left || right || musicPlaying();
  }, p.small);
  return (
    <Canvas
      accessible
      accessibilityLabel={t("Stereo VU visualizer")}
      style={[{ pointerEvents: "none" }, p.style]}
      draw={(cx, { width, height }) => {
        drawTick();
        const colors = visualizerPalette();
        const pad = 32;
        const gap = 32;
        const aspect = 1.75;
        const side = width >= height * 1.5;
        const roomW = side ? (width - 2 * pad - gap) / 2 : width - 2 * pad;
        const roomH = side ? height - 2 * pad : (height - 2 * pad - gap) / 2;
        const w = Math.min(roomW, roomH * aspect, 640);
        const h = w / aspect;
        if (w <= 0) return;
        const x = side ? (width - 2 * w - gap) / 2 : (width - w) / 2;
        const y = side ? (height - h) / 2 : (height - 2 * h - gap) / 2;
        needles.forEach((needle, i) => {
          const box = side ? { x: x + i * (w + gap), y, w, h } : { x, y: y + i * (h + gap), w, h };
          drawMeter(cx, box, needle, i ? "R" : "L", colors);
        });
      }}
    />
  );
}

// Hibiki's starfield: 800 stars flying out of a fixed backdrop of 300, a fifth
// of them tinted. A beat kicks the speed up and it eases back to a cruise.
const STAR_COUNT = 800;
const BACKDROP_COUNT = 300;
const MAX_DEPTH = 1500;
const FOV = 256;
const TINTED = 0.2;
const DEPTH_LEVELS = 8;
const WHITE = "#dce6ff";
const WHITE_TRAIL = "#c8d2ff";
/** How far above its running average the bass must jump to count as a beat. */
const BEAT_THRESHOLD = 0.04;

/** `x` and `y` run -1 to 1 across the view at depth `z`; `tint` below TINTED picks a color. */
type Star = { x: number; y: number; z: number; tint: number };
type BackdropStar = { x: number; y: number; size: number; level: number; tint: number };

const makeStar = (z: number): Star => ({
  x: Math.random() * 2 - 1,
  y: Math.random() * 2 - 1,
  z,
  tint: Math.random(),
});

/** The colors' index for a tint, or -1 for white. */
const colorIndex = (tint: number, count: number) =>
  tint < TINTED ? Math.min(count - 1, Math.floor((tint / TINTED) * count)) : -1;

/** Low-band energy, about 0 to 0.3. */
function bassEnergy(rms: number) {
  if (!nativeActive()) return Math.max(0, rms - 0.05) * 2;
  const bands = soundBands(16);
  return (0.3 * ((bands[0] ?? 0) + (bands[1] ?? 0) + (bands[2] ?? 0))) / 3;
}

/**
 * The same starfield on the GPU. Each star flies out along its own line from
 * the center, so a point checks only the stars whose lines pass near it: one
 * per angular sector in each of six layers (840 in all), and the neighbors.
 * A star's depth runs down from `travel`; each pass through gives it a new line,
 * reach and tint.
 */
const starsShader = /* wgsl */ `
struct Uniforms {
  colors: array<vec4f, 10>,
  count: f32,
  travel: f32,
  streak: f32,
};

const MAX_DEPTH = 1500.0;
const FOV = 256.0;
const LAYERS = 6u;
const SECTORS = 140.0;
const TAU = 6.2831853;

fn pcg(v: u32) -> u32 {
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

fn rand(a: u32, b: u32, c: u32) -> f32 {
  return f32(pcg(a ^ pcg(b ^ pcg(c)))) / 4294967295.0;
}

// White-blue, or one of the colors for the tinted fifth.
fn tint(h: f32) -> vec3f {
  if (h >= 0.2 || uniforms.count < 1.0) {
    return vec3f(0.863, 0.902, 1.0);
  }
  let i = min(u32(h / 0.2 * uniforms.count), u32(uniforms.count) - 1u);
  return uniforms.colors[i].rgb;
}

fn shade(uv: vec2f) -> vec4f {
  let point = uv * nsh.size;
  let p = point - nsh.size * 0.5;
  let r = length(p);
  let angle = atan2(p.y, p.x) / TAU + 0.5;
  var light = vec3f(0.0);

  // The fixed backdrop: at most one faint star in each 48-point cell.
  let cell = floor(point / 48.0);
  let cx = u32(cell.x);
  let cy = u32(cell.y);
  if (rand(cx, cy, 7u) < 0.6) {
    let at = (cell + vec2f(rand(cx, cy, 11u), rand(cx, cy, 13u))) * 48.0;
    let size = 0.3 + rand(cx, cy, 17u);
    let glow = 1.0 - smoothstep(size - 0.5, size + 0.5, distance(point, at));
    light += tint(rand(cx, cy, 23u) * 0.75) * glow * (0.03 + 0.15 * rand(cx, cy, 19u));
  }

  for (var layer = 0u; layer < LAYERS; layer++) {
    let u = angle * SECTORS + f32(layer) * 0.37;
    let home = floor(u);
    for (var k = -1; k <= 1; k++) {
      let s = home + f32(k);
      let id = u32((s + SECTORS) % SECTORS);
      let progress = rand(id, layer, 1u) + uniforms.travel / MAX_DEPTH;
      let cycle = u32(floor(progress));
      let z = MAX_DEPTH * (1.0 - fract(progress));
      if (z < 1.0) {
        continue;
      }
      let offset = rand(id, layer, cycle * 3u + 101u);
      let reach = sqrt(rand(id, layer, cycle * 3u + 102u)) * length(nsh.size);
      let turn = (u - (s + offset)) / SECTORS * TAU;
      let along = r * cos(turn);
      let across = abs(r * sin(turn));
      let head = reach / z * FOV;
      let depth = 1.0 - z / MAX_DEPTH;
      let brightness = min(1.0, depth * depth * 1.5);
      let size = max(0.5, depth * 3.0);
      let dot = 1.0 - smoothstep(size - 0.6, size + 0.6, length(vec2f(along - head, across)));
      var trail = 0.0;
      if (uniforms.streak > 0.0) {
        let tail = reach / min(MAX_DEPTH, z + uniforms.streak) * FOV;
        let width = size * 0.3;
        if (along >= tail && along <= head) {
          trail = (1.0 - smoothstep(width - 0.5, width + 0.5, across)) * 0.6;
        }
      }
      light += tint(rand(id, layer, cycle * 3u + 103u)) * brightness * max(dot, trail);
    }
  }
  let a = clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0);
  if (a <= 0.0) {
    return vec4f(0.0);
  }
  return vec4f(min(light / a, vec3f(1.0)), a);
}
`;

/** Group drawing by key so each color and brightness takes one path. */
function grouped() {
  const groups = new Map<number, number[]>();
  return {
    add(key: number, ...values: number[]) {
      let group = groups.get(key);
      if (!group) groups.set(key, group = []);
      group.push(...values);
    },
    groups,
  };
}

export function Starfield(p: {
  reactivity: number;
  speed: number;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const stars = Array.from({ length: STAR_COUNT }, () => makeStar(Math.random() * MAX_DEPTH));
  const backdrop: BackdropStar[] = Array.from({ length: BACKDROP_COUNT }, () => ({
    x: Math.random(),
    y: Math.random(),
    size: 0.3 + Math.random(),
    level: Math.floor(Math.random() * 4),
    tint: Math.random() * 0.75,
  }));
  const drawTick = signal(0);
  // Another cover changes the colors by degrees. The stars stay where they are.
  const wanted = () => {
    const all = visualizerPalette().stars;
    return Array.from({ length: 10 }, (_, i) => rgbOf(all[i % all.length]));
  };
  const tints = new Colors(untracked(wanted));
  let speed = 0;
  let bassAverage = 0;
  let beat = 0;
  // Depth flown, which the shader draws from. It wraps long before floats lose precision.
  let travel = 0;
  const gpu = shadersAvailable();

  visualizerFrames((elapsed, reduced) => {
    tints.step(elapsed, wanted());
    if (reduced || !musicPlaying()) {
      drawTick.update((n) => n + 1);
      return false;
    }
    // Hibiki steps once a frame at 60 fps; scale its rates to the time passed.
    const frames = elapsed * 60;
    const react = p.reactivity / 100;
    const cruise = 0.5 + p.speed * 0.0625;
    const { leftRms, rightRms } = stereoLevels();
    const rms = Math.max(leftRms, rightRms);
    const bass = bassEnergy(rms);
    bassAverage += (1 - 0.95 ** frames) * (bass - bassAverage);
    beat = bass > bassAverage + BEAT_THRESHOLD ? 1 : beat * 0.92 ** frames;
    const target = cruise + (beat * 40 + bass * 30 + rms * 15) * react;
    speed += (1 - 0.85 ** frames) * (target - speed);
    travel = (travel + speed * frames) % (MAX_DEPTH * 4096);
    if (!gpu) {
      for (let i = 0; i < stars.length; i++) {
        stars[i].z -= speed * frames;
        if (stars[i].z <= 0) stars[i] = makeStar(MAX_DEPTH);
      }
    }
    drawTick.update((n) => n + 1);
    return true;
  }, p.small);

  if (gpu) {
    const uniforms = () => {
      drawTick();
      return {
        colors: tints.now.map((color) => [...color, 1]),
        count: tints.now.length,
        travel,
        // Trails about four frames long once the stars move fast enough.
        streak: speed > 2 ? speed * 4 : 0,
      };
    };
    return (
      <Shader
        source={starsShader}
        paused
        accessible
        accessibilityLabel={t("Starfield visualizer")}
        uniforms={uniforms()}
        style={[{ pointerEvents: "none" }, p.style]}
      />
    );
  }

  return (
    <Canvas
      accessible
      accessibilityLabel={t("Starfield visualizer")}
      style={[{ pointerEvents: "none" }, p.style]}
      draw={(cx, { width, height }) => {
        drawTick();
        if (!width || !height) return;
        const colors = tints.now.map((color) =>
          `rgb(${color.map((c) => Math.round(c * 255)).join(",")})`
        );
        const color = (index: number, trail = false) =>
          index < 0 ? (trail ? WHITE_TRAIL : WHITE) : colors[index];
        const midX = width / 2;
        const midY = height / 2;

        // The backdrop: faint fixed stars in four brightness steps.
        const dim = grouped();
        for (const star of backdrop) {
          const key = (colorIndex(star.tint, colors.length) + 1) * 4 + star.level;
          dim.add(key, star.x * width, star.y * height, star.size);
        }
        for (const [key, values] of dim.groups) {
          cx.globalAlpha = 0.04 + (key % 4) * 0.045;
          cx.fillStyle = color(Math.floor(key / 4) - 1);
          cx.beginPath();
          for (let i = 0; i < values.length; i += 3) {
            cx.moveTo(values[i] + values[i + 2], values[i + 1]);
            cx.arc(values[i], values[i + 1], values[i + 2], 0, Math.PI * 2);
          }
          cx.fill();
        }

        // The flying stars, brighter and bigger as they near, with trails
        // about four frames long once they move fast enough.
        const trails = speed > 2;
        const near = grouped();
        for (const star of stars) {
          const x = star.x * width;
          const y = star.y * height;
          const sx = midX + (x / star.z) * FOV;
          const sy = midY + (y / star.z) * FOV;
          if (sx < -10 || sx > width + 10 || sy < -10 || sy > height + 10) continue;
          const depth = 1 - star.z / MAX_DEPTH;
          const level = Math.min(DEPTH_LEVELS - 1, Math.floor(depth * DEPTH_LEVELS));
          const key = (colorIndex(star.tint, colors.length) + 1) * DEPTH_LEVELS + level;
          const tailZ = Math.min(MAX_DEPTH, star.z + speed * 4);
          near.add(
            key,
            sx,
            sy,
            Math.max(0.5, depth * 3),
            midX + (x / tailZ) * FOV,
            midY + (y / tailZ) * FOV,
          );
        }
        cx.lineCap = "round";
        for (const [key, values] of near.groups) {
          const index = Math.floor(key / DEPTH_LEVELS) - 1;
          const depth = ((key % DEPTH_LEVELS) + 0.5) / DEPTH_LEVELS;
          const brightness = Math.min(1, depth * depth * 1.5);
          if (trails) {
            cx.globalAlpha = brightness * 0.6;
            cx.strokeStyle = color(index, true);
            cx.lineWidth = Math.max(0.5, depth * 3) * 0.6;
            cx.beginPath();
            for (let i = 0; i < values.length; i += 5) {
              cx.moveTo(values[i + 3], values[i + 4]);
              cx.lineTo(values[i], values[i + 1]);
            }
            cx.stroke();
          }
          cx.globalAlpha = brightness;
          cx.fillStyle = color(index);
          cx.beginPath();
          for (let i = 0; i < values.length; i += 5) {
            cx.moveTo(values[i] + values[i + 2], values[i + 1]);
            cx.arc(values[i], values[i + 1], values[i + 2], 0, Math.PI * 2);
          }
          cx.fill();
        }
        cx.globalAlpha = 1;
      }}
    />
  );
}
