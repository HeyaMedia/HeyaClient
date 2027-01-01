// The cover of a mix: the picture of its leading artist, reworked on the GPU in the mix's own colors.
import {
  computed,
  effect,
  Image,
  lifecycle,
  ShaderEffect,
  shadersAvailable,
  signal,
  untracked,
  View,
} from "nsh";
import { useArt } from "../api/artwork";
import type { Art } from "../model";
import { fill, mixPalettes, reduceMotion } from "../theme";
import { hash, LiquidArt } from "./PlaylistArt";

const mixShader = /* wgsl */ `
struct Uniforms {
  deep: vec4f,
  main: vec4f,
  light: vec4f,
  style: f32,
  seed: f32,
};
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.299, 0.587, 0.114)); }
fn noise(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.547); }
fn photo(uv: vec2f) -> f32 {
  let g = luma(sample_content(clamp(uv, vec2f(0.002), vec2f(0.998))).rgb);
  return clamp((g - levels.x) / max(levels.y - levels.x, 0.15), 0.0, 1.0);
}
// Black, white and middle of the picture, so that a dark photo prints as well as a bright one.
var<private> levels: vec3f = vec3f(0.0, 1.0, 1.0);
var<private> dark: bool = false;
fn measure() {
  var lo = 1.0; var hi = 0.0; var sum = 0.0;
  for (var y = 0; y < 5; y++) { for (var x = 0; x < 5; x++) {
    let g = luma(sample_content(vec2f(0.14 + 0.18 * f32(x), 0.1 + 0.15 * f32(y))).rgb);
    lo = min(lo, g); hi = max(hi, g); sum += g;
  } }
  let mid = clamp((sum / 25.0 - lo) / max(hi - lo, 0.15), 0.08, 0.85);
  dark = sum / 25.0 < 0.13;
  levels = vec3f(lo, mix(hi, 1.0, 0.15), clamp(log(0.48) / log(mid), 0.36, 1.5));
}
fn even(g: f32) -> f32 { return pow(g, levels.z); }
// The mean of a small neighborhood, for smooth tones under dots and paper.
fn soft(uv: vec2f, r: f32) -> f32 {
  var sum = photo(uv) * 2.0;
  for (var i = 0; i < 6; i++) {
    let a = f32(i) * 1.0472;
    sum += photo(uv + vec2f(cos(a), sin(a)) * r);
  }
  return sum / 8.0;
}
fn duo(g: f32) -> vec3f {
  let low = mix(uniforms.deep.rgb, uniforms.main.rgb, smoothstep(0.0, 0.58, g));
  return mix(low, uniforms.light.rgb, smoothstep(0.5, 1.0, g));
}
fn turn(p: vec2f, a: f32) -> vec2f { return vec2f(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)); }

fn shade(uv: vec2f) -> vec4f {
  let t = nsh.time * 0.25;
  let s = uniforms.seed;
  let px = 1.0 / max(nsh.size.y, 1.0);
  var color = vec3f(0.0);
  measure();
  // A photo that is nearly all night leaves only dots here and there: it becomes a Leak.
  var style = uniforms.style;
  if (style > 0.5 && style < 1.5 && dark) { style = 2.0; }
  if (style < 0.5) {
    // Eclipse: a round light falls on the photo. Inside it the same picture has the bright
    // tones, outside the dark ones, so a face at the edge stays whole.
    let g = even(photo(uv));
    let middle = vec2f(0.5 + 0.2 * cos(s * 6.28 + t * 0.4), 0.38 + 0.08 * sin(s * 9.0 + t * 0.3));
    let d = length(uv - middle);
    let disc = 1.0 - smoothstep(0.35 - px, 0.35 + px, d);
    let night = mix(uniforms.deep.rgb, uniforms.main.rgb, smoothstep(0.05, 1.0, g));
    let day = mix(mix(uniforms.deep.rgb, uniforms.main.rgb, smoothstep(0.0, 0.4, g)), uniforms.light.rgb, smoothstep(0.25, 0.85, g));
    color = mix(night + uniforms.main.rgb * 0.35 * exp(-7.0 * max(d - 0.35, 0.0)), day, disc);
  } else if (style < 1.5) {
    // Print: a coarse dot screen in dark ink on paper of the mix's own color.
    let cells = 84.0;
    let q = turn(uv - 0.5, 0.42) * cells;
    let cell = floor(q) + 0.5;
    let at = turn(cell / cells, -0.42) + 0.5;
    let g = smoothstep(0.02, 0.95, even(soft(at, 0.005)));
    let dot_ = length(q - cell);
    let size = sqrt(clamp(1.0 - g, 0.0, 1.0)) * 0.74;
    let ink_ = 1.0 - smoothstep(size - 0.09, size + 0.09, dot_);
    let paper = mix(uniforms.main.rgb, uniforms.light.rgb, smoothstep(0.15, 0.95, 1.0 - uv.y + 0.25 * sin(uv.x * 3.0 + s * 6.0 + t)));
    color = mix(paper, uniforms.deep.rgb, ink_);
  } else if (style < 2.5) {
    // Leak: a dark, grainy photo with light that fell into the camera.
    let shift = vec2f(0.006, 0.0);
    let g = photo(uv);
    color = vec3f(photo(uv + shift), g, photo(uv - shift)) * 0.86;
    color = mix(color, color * uniforms.main.rgb * 1.7, 0.45);
    let along = turn(uv - vec2f(0.5), 0.5 + s * 1.4);
    let a = exp(-7.0 * pow(along.x - 0.42 - 0.05 * sin(along.y * 5.0 + t), 2.0) * 3.0);
    let b = exp(-9.0 * pow(along.x + 0.5 + 0.06 * sin(along.y * 4.0 - t * 0.8), 2.0) * 3.0);
    let leak = uniforms.main.rgb * a * 1.05 + uniforms.light.rgb * pow(a, 4.0) * 0.6 + uniforms.light.rgb * b * 0.45;
    color = 1.0 - (1.0 - clamp(color, vec3f(0.0), vec3f(1.0))) * (1.0 - clamp(leak, vec3f(0.0), vec3f(1.0)));
    color += (noise(floor(uv * nsh.size * 1.4)) - 0.5) * 0.11;
  } else {
    // Cut: the photo inside an arch, on paper with rings that run out from it.
    let c = vec2f(0.56, 0.47);
    let half_ = vec2f(0.34, 0.6);
    let p = uv - c;
    let top = length(p - vec2f(0.0, -0.05)) - half_.x;
    let body = max(abs(p.x) - half_.x, -(p.y + 0.05));
    let d = select(body, top, p.y < -0.05);
    let rings = 0.5 + 0.5 * cos((d * 26.0 - t * 0.6) * 3.14159);
    let ground = mix(uniforms.main.rgb, uniforms.main.rgb * 0.8, smoothstep(0.42, 0.58, rings) * step(0.0, d));
    // The photo stands in the arch as a whole, so that a head at its top or side stays on.
    let g = photo(vec2f(0.5 + p.x / 0.9, (uv.y - 0.06) / 0.94));
    let inside = 1.0 - smoothstep(-px, px, d);
    let print = mix(uniforms.deep.rgb, uniforms.light.rgb, smoothstep(0.04, 0.9, even(g)));
    color = mix(ground * (1.0 - 0.3 * exp(-16.0 * max(d, 0.0))), print, inside);
  }
  // Room for the name, in the mix's own dark tone.
  let cut = step(2.5, style);
  let foot = smoothstep(mix(0.5, 0.46, cut), mix(0.98, 0.84, cut), uv.y);
  color = mix(color, uniforms.deep.rgb * 0.72, foot * mix(0.9, 0.94, cut));
  color += (noise(floor(uv * nsh.size * 2.0) + s * 40.0) - 0.5) * 0.05;
  return vec4f(clamp(color, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;

/** Eclipse, Print, Leak and Cut, by their number in the shader. */
const styles = 4;
export interface MixLook {
  style: number;
  palette: number;
}

/** A look for each mix of a row. It comes from the mix's ID, so it stays with the mix, and
 * moves on only where the neighbor before it has the same style or color. */
export function mixLooks(ids: readonly string[]): Map<string, MixLook> {
  const looks = new Map<string, MixLook>();
  let last: MixLook | undefined;
  for (const id of ids) {
    const seed = hash("mix look " + id);
    let style = seed % styles;
    let palette = Math.floor(seed / styles) % mixPalettes.length;
    if (style === last?.style) style = (style + 1) % styles;
    if (palette === last?.palette) palette = (palette + 1) % mixPalettes.length;
    looks.set(id, last = { style, palette });
  }
  return looks;
}

const channels = (color: string) =>
  [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).concat(1);

/** Fills the view around it. Without a picture, or without a GPU, it is the liquid art. */
export function MixArt(p: {
  id: string;
  look: MixLook;
  /** The leading artist. */
  picture?: Art;
  /** Covers that color the liquid art. */
  covers: readonly Art[];
  still: boolean;
}) {
  const missed = signal<string | undefined>(undefined);
  const picture = useArt(() => p.picture, (path) => missed.set(path));
  const here = computed(() => !!picture());
  // A picture that failed at first can still arrive.
  const drawn = computed(() =>
    shadersAvailable() && !!p.picture && (here() || missed() !== p.picture)
  );
  const colors = () => mixPalettes[p.look.palette];
  // The picture can be decoded after the shader's first frame. At rest the
  // shader draws no other frame, so it runs until the picture is in one.
  const loaded = signal<Art | undefined>(undefined);
  const settled = signal<Art | undefined>(undefined);
  const looks = signal(0);
  effect(() => {
    const src = loaded();
    if (!src || src === settled() || lifecycle() === "background") return;
    // Each look draws the picture again. The first ones show it as soon as it is decoded.
    const timers = [0, 40, 120].map((wait) => setTimeout(() => looks.update((n) => n + 1), wait));
    timers.push(setTimeout(() => settled.set(src), 300));
    return () => timers.forEach(clearTimeout);
  });
  const ready = () => settled() === picture();
  const resting = () => (p.still || reduceMotion()) && ready();
  return (
    <View style={fill}>
      {!drawn()
        ? <LiquidArt id={p.id} covers={p.covers} collage={p.covers} still={p.still} />
        : here()
        ? (
          <ShaderEffect
            source={mixShader}
            paused={resting() || lifecycle() === "background"}
            uniforms={{
              deep: channels(colors().deep),
              main: channels(colors().main),
              light: channels(colors().light),
              style: p.look.style,
              seed: (hash(p.id) % 1000) / 1000,
            }}
            style={[fill, { pointerEvents: "none" }]}
          >
            {
              /* A moving shader keeps its first look at the picture, which can be too early. It looks
                again when what it draws changes, so that happens once, by a trace. */
            }
            <View
              style={[fill, {
                overflow: "hidden",
                opacity: ready() ? 1 : looks() % 2 ? 0.998 : 0.996,
              }]}
            >
              <Image
                src={picture()}
                onLoadEnd={() => loaded.set(untracked(picture))}
                style={[fill, { objectFit: "cover", objectPosition: "50% 22%" }]}
              />
            </View>
          </ShaderEffect>
        )
        : (
          <View
            style={[fill, {
              backgroundImage:
                `linear-gradient(to bottom, ${colors().main} 0%, ${colors().deep} 100%)`,
            }]}
          />
        )}
    </View>
  );
}
