/** A playlist's own artwork: slow liquid color, drawn on the GPU from the covers of a few of its songs. */
import {
  computed,
  effect,
  lifecycle,
  Shader,
  shadersAvailable,
  signal,
  untracked,
  View,
} from "nsh";
import { toneScope } from "./ArtTone";
import { watchPalettes } from "../api/palettes";
import type { Art } from "../model";
import { shadeOf, toHsl } from "../player/VisualizerModes";
import { compact, fill, radius, reduceMotion, rounding } from "../theme";
import { Collage } from "./Cards";
import { ArtView } from "./Controls";

/** Songs that color a playlist. */
const PICKED = 8;
const MAX_COLORS = 10;
const ENOUGH_COLORS = 5;

/** FNV-1a with Murmur's final mix, 0 to 2^32, so similar IDs land far apart. */
export function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Random songs of a playlist that stay the same between visits and devices.
 * Each song has a fixed rank in its playlist, so an edit changes few of them. */
export function pickedSongs(playlist: string, songs: readonly string[], count = PICKED) {
  return songs
    .map((id) => ({ id, rank: hash(playlist + " " + id) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, count)
    .map(({ id }) => id);
}

/** Colors for a playlist whose covers offer none, from its ID. */
function ownColors(playlist: string) {
  // Loved songs keeps the pinks and violets of its heart.
  const hue = playlist === "loved" ? 325 : hash("hue " + playlist) % 360;
  return [0, 26, 58, 300, 332].map((turn, i) =>
    shadeOf([(hue + turn) % 360, 0.62, 0.34 + (i % 3) * 0.12]).rgb
  );
}

/** Every cover's main color, then its lesser ones until there are enough to
 * flow between. Near-black and near-white move toward the middle. */
function blend(palettes: readonly (readonly string[])[]) {
  const found = new Set<string>();
  for (let depth = 0; depth < 5; depth++) {
    if (depth && found.size >= ENOUGH_COLORS) break;
    for (const palette of palettes) {
      if (palette[depth] && found.size < MAX_COLORS) found.add(palette[depth]);
    }
  }
  return [...found]
    .flatMap((css) => {
      const hsl = toHsl(css);
      return hsl ? [hsl] : [];
    })
    .sort((a, b) => a[0] - b[0])
    .map(([h, s, l]) => shadeOf([h, Math.min(1, s * 1.15), Math.max(0.2, Math.min(0.72, l))]).rgb);
}

const liquidShader = /* wgsl */ `
struct Uniforms {
  colors: array<vec4f, 10>,
  count: f32,
  seed: f32,
  mark: f32,
  rise: f32,
};

// The colors in a ring, so the flow never meets a seam.
fn ring(at: f32) -> vec3f {
  let n = max(uniforms.count, 1.0);
  let x = fract(at) * n;
  let i = u32(x) % u32(n);
  let j = (i + 1u) % u32(n);
  return mix(uniforms.colors[i].rgb, uniforms.colors[j].rgb, smoothstep(0.15, 0.85, fract(x)));
}

// The folded flow at a point, without the edge shade and grain.
fn liquid(uv: vec2f) -> vec3f {
  let t = nsh.time * 0.16;
  let s = uniforms.seed * 6.2831853;
  var p = (uv - 0.5) * vec2f(nsh.size.x / max(nsh.size.y, 1.0), 1.0) * 2.6;
  p = vec2f(p.x * cos(s) - p.y * sin(s), p.x * sin(s) + p.y * cos(s)) + vec2f(s * 1.7, s * 2.3);

  // Each pass folds the plane along the last one's waves.
  for (var i = 1; i <= 5; i++) {
    let k = f32(i);
    p.x += 0.75 / k * sin(k * 1.25 * p.y + t + s * k);
    p.y += 0.75 / k * cos(k * 1.35 * p.x - t * 0.8 + s);
  }

  let flow = 0.5 + 0.25 * (sin(p.x * 0.9) + sin(p.y * 0.8 + p.x * 0.4));
  var color = ring(flow + uniforms.seed + t * 0.05);
  // Depth in the folds, and a sheen along their crests.
  let fold = 0.5 + 0.5 * sin(p.x * 1.6 + p.y * 1.2);
  color *= 0.62 + 0.5 * fold;
  color += ring(flow + uniforms.seed + 0.35) * pow(fold, 9.0) * 0.45;
  return color;
}

fn segment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let along = clamp(dot(p - a, b - a) / dot(b - a, b - a), 0.0, 1.0);
  return length(p - a - (b - a) * along);
}

// Signed distance to the mark, with y up and the mark about one unit tall.
fn mark(at: vec2f) -> f32 {
  if (uniforms.mark < 1.5) {
    // A heart: two round lobes over a square corner.
    // A rounded fold keeps the glass smooth where the halves meet.
    let p = vec2f(sqrt(at.x * at.x + 0.0035) - 0.02, at.y + 0.56);
    if (p.x + p.y > 1.0) {
      return length(p - vec2f(0.25, 0.75)) - 0.35355;
    }
    let tip = p - vec2f(0.0, 1.0);
    let side = p - vec2f(0.5 * max(p.x + p.y, 0.0));
    return sqrt(min(dot(tip, tip), dot(side, side))) * sign(p.x - p.y);
  }
  if (uniforms.mark < 2.5) {
    // A leaf: two circles crossed, leaning right, with a vein and a stem.
    let p = vec2f(at.x * 0.7071 - at.y * 0.7071, at.x * 0.7071 + at.y * 0.7071);
    let leaf = max(length(p - vec2f(0.38, 0.06)) - 0.66, length(p + vec2f(0.38, -0.06)) - 0.66);
    let vein = segment(p, vec2f(0.0, -0.72), vec2f(0.0, 0.2)) - 0.022;
    return min(max(leaf, -vein), max(vein - 0.012, p.y + 0.46));
  }
  if (uniforms.mark < 3.5) {
    // A clock.
    let face = abs(length(at) - 0.44) - 0.065;
    let hands = min(segment(at, vec2f(0.0), vec2f(0.0, 0.25)), segment(at, vec2f(0.0), vec2f(0.17, -0.1)));
    return min(face, hands - 0.055);
  }
  // A plus.
  let q = abs(at);
  let bar = vec2f(max(q.x, q.y), min(q.x, q.y)) - vec2f(0.36, 0.0);
  return length(max(bar, vec2f(0.0))) - 0.1;
}

fn shade(uv: vec2f) -> vec4f {
  var color = liquid(uv);
  let edge = distance(uv, vec2f(0.5));
  color *= 1.0 - 0.45 * smoothstep(0.35, 0.8, edge);

  if (uniforms.mark > 0.5) {
    // The mark is a drop of glass on the flow: it bends the colors below it,
    // catches light from the top left and beats slowly.
    let beat = 1.0 + 0.025 * sin(nsh.time * 1.9) * step(uniforms.mark, 1.5);
    let scale = 2.15 / beat;
    let at = vec2f(uv.x - 0.5, 0.47 - uniforms.rise - uv.y) * scale;
    let d = mark(at);
    let e = 0.012;
    let slope = vec2f(
      mark(at + vec2f(e, 0.0)) - mark(at - vec2f(e, 0.0)),
      mark(at + vec2f(0.0, e)) - mark(at - vec2f(0.0, e)),
    );
    let normal = slope / max(length(slope), 0.0001);
    let soft = 1.5 * scale / max(nsh.size.y, 1.0);
    let inside = 1.0 - smoothstep(-soft, soft, d);

    // A shadow below it, and its own glow around it.
    let shadow = mark(at + vec2f(0.0, 0.07));
    color *= 1.0 - 0.5 * exp(-9.0 * max(shadow, 0.0)) * (1.0 - inside);
    color += ring(uniforms.seed + 0.5) * 0.28 * exp(-7.0 * max(d, 0.0)) * (1.0 - inside);

    let bevel = exp(select(9.0, 15.0, uniforms.mark < 1.5) * min(d, 0.0));
    let bent = uv - vec2f(normal.x, -normal.y) * bevel * 0.16;
    var glass = mix(liquid(bent) * 1.25, vec3f(1.0), 0.46);
    let light = dot(normal, normalize(vec2f(-0.6, 0.8)));
    glass += vec3f(1.0) * bevel * max(light, 0.0) * 0.55;
    glass *= 1.0 - bevel * max(-light, 0.0) * 0.42;
    // A slow sheen crosses it.
    let sheen = fract(nsh.time * 0.07 + 0.35) * 3.4 - 1.7;
    glass += vec3f(1.0) * 0.16 * exp(-40.0 * pow(at.x + at.y * 0.45 - sheen, 2.0));
    color = mix(color, glass, inside);
  }

  // Fine grain hides banding in the slow gradients.
  let grain = fract(sin(dot(floor(uv * nsh.size * 2.0), vec2f(12.9898, 78.233))) * 43758.547) - 0.5;
  return vec4f(clamp(color + grain * 0.035, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;

/** A shape cast in the flow. */
export type LiquidMark = "heart" | "leaf" | "clock" | "plus";
const marks: Record<LiquidMark, number> = { heart: 1, leaf: 2, clock: 3, plus: 4 };

/** The liquid colors, filling the view around them. Where the GPU cannot draw
 * it shows the covers themselves. */
export function LiquidArt(p: {
  /** What the art belongs to. It fixes the shape of the flow. */
  id: string;
  /** Covers that give the colors. */
  covers: readonly Art[];
  /** Covers for the still collage. */
  collage: readonly Art[];
  mark?: LiquidMark;
  /** Hold the flow still, as on a card the pointer is not over. */
  still?: boolean;
  /** Raise the mark to leave room for a title below it. */
  titled?: boolean;
}) {
  const key = computed(() => p.covers.join("\n"));
  const colors = signal<number[][] | undefined>(undefined);
  effect(() => {
    key();
    const id = p.id;
    return watchPalettes(untracked(() => p.covers), (palettes, settled) => {
      const found = blend(palettes.flatMap((palette) => palette ? [palette] : []));
      if (found.length > 1) colors.set(found);
      else if (settled) colors.set([...found, ...ownColors(id)]);
    });
  });
  const drawn = computed(() => shadersAvailable() && !!colors());
  const grid = computed(() => p.collage.length >= 4);
  // A view of its own as the root. As a fragment, what is read below also counts for the
  // expression around this component, which then makes it anew each time the colors arrive.
  return (
    <View style={fill}>
      {drawn()
        ? (
          <Shader
            source={liquidShader}
            paused={!!p.still || reduceMotion() || lifecycle() === "background"}
            uniforms={{
              colors: Array.from({ length: MAX_COLORS }, (_, i) => colors()![i % colors()!.length]),
              count: colors()!.length,
              seed: (hash(p.id) % 1000) / 1000,
              mark: p.mark ? marks[p.mark] : 0,
              rise: p.titled ? 0.09 : 0,
            }}
            style={[fill, { pointerEvents: "none" }]}
          />
        )
        : grid() && !shadersAvailable()
        ? <Collage items={p.collage} />
        : (
          <ArtView
            src={shadersAvailable() ? undefined : p.collage[0]}
            fallbackIcon={p.mark === "heart" ? "heart" : "queue"}
          />
        )}
    </View>
  );
}

/** The square artwork at the top of a playlist page. */
export function PlaylistArt(p: {
  /** The playlist's ID, which fixes its shape. */
  id: string;
  /** The listener's own picture, in place of the drawn art. */
  picture?: Art;
  /** Covers of its picked songs. */
  covers: readonly Art[];
  /** Covers for the still collage where the GPU cannot draw. */
  collage: readonly Art[];
  mark?: LiquidMark;
  size?: number;
}) {
  const tone = toneScope();
  return (
    <View
      testID="playlist-art"
      style={{
        width: p.size ?? (compact() ? 104 : 184),
        aspectRatio: 1,
        flexShrink: 0,
        ...rounding.card,
        overflow: "hidden",
        boxShadow: tone().cast,
      }}
    >
      {p.picture
        ? <ArtView src={p.picture} radius={radius.card} />
        : <LiquidArt id={p.id} covers={p.covers} collage={p.collage} mark={p.mark} />}
    </View>
  );
}
