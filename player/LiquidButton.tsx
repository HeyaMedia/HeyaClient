// The flowing color of the play button, from the cover of what plays.
import {
  createAnimatedValue,
  effect,
  lifecycle,
  Shader,
  shadersAvailable,
  untracked,
  View,
} from "nsh";
import { toneScope } from "../components/ArtTone";
import { shaderColor } from "../components/KindArt";
import { fill, light, raised, reduceMotion } from "../theme";

const source = /* wgsl */ `
struct Uniforms {
  one: vec4f,
  two: vec4f,
  three: vec4f,
  paper: f32,
  rest: f32,
};

fn shade(uv: vec2f) -> vec4f {
  let t = nsh.time * 0.7;
  var p = (uv - 0.5) * 2.0;
  let far = length(p);

  // It turns around the middle, faster toward the center, so the colors wind up.
  let turn = t * 0.8 + (1.0 - far) * 2.4;
  p = vec2f(p.x * cos(turn) - p.y * sin(turn), p.x * sin(turn) + p.y * cos(turn)) * 1.5;
  for (var i = 1; i <= 3; i++) {
    let k = f32(i);
    p.x += 0.6 / k * sin(k * 1.6 * p.y + t);
    p.y += 0.6 / k * cos(k * 1.5 * p.x - t * 0.7);
  }

  let a = 0.5 + 0.5 * sin(p.x * 1.5);
  let b = 0.5 + 0.5 * sin(p.y * 1.7 + 1.3);
  // The first color leads, and the others only lean away from it.
  let two = mix(uniforms.one.rgb, uniforms.two.rgb, 0.68);
  let three = mix(uniforms.one.rgb, uniforms.three.rgb, 0.62);
  var color = mix(uniforms.one.rgb, two, smoothstep(0.15, 0.95, a));
  color = mix(color, three, smoothstep(0.4, 1.0, b) * 0.8);

  // The folds catch light on a dark page. On paper they deepen, as the sign on it is white.
  let fold = pow(0.5 + 0.5 * sin(p.x * 1.6 + p.y * 1.3), 4.0);
  color = mix(color + fold * 0.07, color * (1.0 - fold * 0.18), uniforms.paper);
  color += (0.5 - uv.y) * 0.1 * (1.0 - uniforms.paper);
  // At rest the colors step back toward the page, and the sign on them is light, or deep on paper.
  color = mix(color, mix(color * 0.36, mix(color, vec3f(1.0), 0.76), uniforms.paper), uniforms.rest);
  // Its own round edge: Native Shell draws no shader inside a clipped circle.
  let soft = 2.0 / max(nsh.size.x * nsh.scale, 1.0);
  return vec4f(clamp(color, vec3f(0.0), vec3f(1.0)), 1.0 - smoothstep(1.0 - soft, 1.0 + soft, far));
}
`;

/** A round surface in the colors around it, behind the icon of a button that is `inset` larger. */
export function LiquidDisc(p: { id: string; inset: number; size: number; moves: boolean }) {
  const tone = toneScope();
  return (
    <View
      testID={p.id}
      style={[raised("primary", tone()), {
        position: "absolute",
        left: p.inset,
        top: p.inset,
        width: p.size,
        height: p.size,
        borderRadius: p.size / 2,
        backgroundColor: tone().accent,
        pointerEvents: "none",
      }]}
    >
      <LiquidButton moves={p.moves} />
    </View>
  );
}

/** Fills a round button with the colors of the cover. They swirl while `moves`, and stand still
 * without a cost otherwise. `rest` dims them. Without a graphics chip the button keeps its color. */
export function LiquidButton(p: { moves: boolean; rest?: boolean }) {
  const tone = toneScope();
  let at = untracked(() => p.rest) ? 1 : 0;
  const rest = createAnimatedValue(at);
  effect(() => {
    const to = p.rest ? 1 : 0;
    if (to === at) return;
    at = to;
    void rest.timing(to, { duration: untracked(reduceMotion) ? 0 : 220 });
  });
  return (
    <>
      {shadersAvailable()
        ? (
          <Shader
            source={source}
            paused={!p.moves || reduceMotion() || lifecycle() === "background"}
            uniforms={{
              one: shaderColor(tone().flow[0]),
              two: shaderColor(tone().flow[1]),
              three: shaderColor(tone().flow[2]),
              paper: light() ? 1 : 0,
              rest,
            }}
            style={[fill, { pointerEvents: "none" }]}
          />
        )
        : null}
    </>
  );
}
