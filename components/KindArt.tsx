// Light in a kind's color, in place of a picture. A page can show many of
// them, and each moving one repaints the window with every frame. So one
// drifts only while its owner says so, such as under the pointer.
import { computed, lifecycle, Shader, shadersAvailable, View } from "nsh";
import { fill, reduceMotion, tint, type TintName } from "../theme";

const drift = /* wgsl */ `
struct Uniforms {
  color: vec4f,
  seed: f32,
};

fn shade(uv: vec2f) -> vec4f {
  let wide = nsh.size.x / max(nsh.size.y, 1.0);
  let t = nsh.time * 0.4;
  let p = vec2f(uv.x * wide, uv.y) + vec2f(uniforms.seed * 7.0, uniforms.seed * 3.0);
  let a = sin(p.x * 1.7 + t + 1.4 * sin(p.y * 2.1 - t * 0.7));
  let b = sin(p.y * 3.1 - t * 0.8 + 1.2 * sin(p.x * 1.3 + t * 0.6));
  let light = 0.5 + 0.25 * (a + b);
  // A thin bright crest where the two waves meet.
  let crest = pow(1.0 - abs(a - b) * 0.5, 14.0);
  let base = vec3f(0.045, 0.045, 0.065);
  let color = mix(base, uniforms.color.rgb * 0.95, 0.12 + 0.88 * light) + uniforms.color.rgb * crest * 0.4;
  return vec4f(color * (1.0 - 0.3 * uv.y), 1.0);
}
`;

/** `#rrggbb` as a shader's straight sRGB color. */
export const shaderColor = (css: string) => {
  const n = parseInt(css.slice(1, 7), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
};
// The golden ratio keeps IDs that differ in one letter apart.
const seed = (text: string) =>
  [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) * 0.61803 % 1;

export function KindArt(p: { tint: TintName; id: string; moves?: boolean }) {
  const color = computed(() => tint(p.tint));
  return shadersAvailable()
    ? (
      <Shader
        source={drift}
        paused={!p.moves || reduceMotion() || lifecycle() === "background"}
        uniforms={{ color: shaderColor(color()), seed: seed(p.id) }}
        style={[fill, { pointerEvents: "none" }]}
      />
    )
    : (
      <View
        style={[fill, {
          backgroundColor: "#0c0c11",
          backgroundImage: `linear-gradient(120deg, ${color()}80 0%, ${color()}14 100%)`,
        }]}
      />
    );
}
