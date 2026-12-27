// The ring that turns around a button while what it started has not begun yet.
import {
  cleanup,
  effect,
  lifecycle,
  Shader,
  shadersAvailable,
  signal,
  type StyleProp,
  View,
  type ViewStyle,
} from "nsh";
import { ink, reduceMotion } from "../theme";
import { showsStart } from "../starting";
import { toneScope } from "./ArtTone";
import { shaderColor } from "./KindArt";

const source = /* wgsl */ `
struct Uniforms { color: vec4f, corner: f32, still: f32 };

fn shade(uv: vec2f) -> vec4f {
  let half = nsh.size * 0.5;
  let p = (uv - 0.5) * nsh.size;
  let r = min(uniforms.corner, min(half.x, half.y) - 1.0);
  let q = abs(p) - (half - vec2f(1.5)) + r;
  let edge = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
  let soft = 1.0 / max(nsh.scale, 1.0);
  let line = 1.0 - smoothstep(1.25 - soft, 1.25 + soft, abs(edge));
  // The angle on the outline as if it were round, so that a wide button turns evenly too.
  let angle = atan2(p.y / half.y, p.x / half.x) / 6.2831853;
  let tail = fract(angle - nsh.time * 0.9);
  let lit = mix(0.16 + 0.84 * tail * tail, 0.75, uniforms.still);
  return vec4f(uniforms.color.rgb, line * lit);
}
`;

const cornerOf = (style: StyleProp<ViewStyle>): number => {
  if (Array.isArray(style)) {
    return style.reduce<number>((found, one) => {
      const corner = cornerOf(one);
      return corner >= 0 ? corner : found;
    }, -1);
  }
  const corner = style && typeof style === "object" ? (style as ViewStyle).borderRadius : undefined;
  return typeof corner === "number" ? corner : -1;
};

/** A small round one that stands by itself. */
export function Spinner(p: { size: number }) {
  return (
    <View
      style={[
        {
          width: p.size,
          height: p.size,
          borderRadius: p.size / 2,
          borderWidth: 2,
          borderColor: ink.rule,
          borderTopColor: ink.accent,
        },
        reduceMotion() ? null : {
          animationName: "spin",
          animationDuration: 1000,
          animationTimingFunction: "linear",
          animationIterationCount: "infinite",
          animationFrameRate: 30,
        },
      ]}
    />
  );
}

/** Lies around a control with `shape`, or along its edge when it is `inside`, as in a list. */
export function StartRing(p: { shape: StyleProp<ViewStyle>; inside?: boolean }) {
  const tone = toneScope();
  cleanup(showsStart());
  const gap = p.inside ? 0 : 5;
  const corner = Math.max(0, cornerOf(p.shape)) + gap;
  // Without a graphics chip the whole outline fades in and out.
  const lit = signal(true);
  const drawn = shadersAvailable();
  effect(() => {
    if (drawn || reduceMotion()) return lit.set(true);
    const timer = setInterval(() => lit.update((on) => !on), 600);
    return () => clearInterval(timer);
  });
  return (
    <View
      testID="start-ring"
      style={[
        {
          position: "absolute",
          top: -gap,
          left: -gap,
          right: -gap,
          bottom: -gap,
          pointerEvents: "none",
          zIndex: 2,
        },
        drawn ? null : {
          borderWidth: 2,
          borderRadius: corner,
          borderColor: tone().accent,
          opacity: lit() ? 1 : 0.35,
          transitionProperty: "opacity",
          transitionDuration: reduceMotion() ? 0 : 500,
        },
      ]}
    >
      {drawn
        ? (
          <Shader
            source={source}
            paused={reduceMotion() || lifecycle() === "background"}
            uniforms={{
              color: shaderColor(tone().accent),
              corner,
              still: reduceMotion() ? 1 : 0,
            }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          />
        )
        : null}
    </View>
  );
}
