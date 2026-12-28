import { type JSX, Scroll, Shader, signal, Text, View } from "nsh";
import { Tap } from "../components/Controls";
import { t } from "../i18n";
import { center, ink, radius, reduceMotion, ring, type } from "../theme";

/** A small stand-in for MilkDrop, whose own renderer is too heavy for a picture this small. */
const swirl = /* wgsl */ `
fn shade(uv: vec2f) -> vec4f {
  let p = (uv - 0.5) * vec2f(nsh.size.x / nsh.size.y, 1.0);
  let r = length(p);
  let a = atan2(p.y, p.x) * 3.0 + 5.0 * sin(r * 5.0 - nsh.time * 0.6) + nsh.time * 0.4;
  let glow = 0.5 + 0.5 * sin(a);
  let col = 0.5 + 0.5 * cos(vec3f(0.0, 2.1, 4.2) + r * 7.0 - nsh.time * 0.7 + glow);
  return vec4f(col * glow * smoothstep(1.1, 0.1, r), 1.0);
}
`;
export const Swirl = () => <Shader source={swirl} style={{ flex: 1, pointerEvents: "none" }} />;

/** All visualizers in one row of small moving pictures. */
export function VisualizerStrip<Id extends string>(p: {
  modes: readonly { id: Id; label: string }[];
  shown: Id;
  pick: (id: Id) => void;
  picture: (id: Id) => JSX.Element;
}) {
  return (
    <Scroll
      testID="visualizer-strip"
      accessibilityLabel={t("Visualizers")}
      horizontal
      scrollbar={false}
      style={{ alignSelf: "stretch", flexGrow: 0 }}
      contentStyle={{ flexDirection: "row", gap: 10, padding: 4 }}
    >
      <Each of={[...p.modes]} key={(m) => m.id}>
        {(m) => {
          const on = () => p.shown === m().id;
          return (
            <Tap
              id={"visualizer-" + m().id}
              label={m().label}
              selected={on()}
              press={() => p.pick(m().id)}
              hover={{ opacity: 1 }}
              style={{ gap: 5, flexShrink: 0, opacity: on() ? 1 : 0.72, borderRadius: radius.art }}
            >
              <View
                style={[
                  {
                    width: 118,
                    height: 66,
                    borderRadius: radius.art,
                    overflow: "hidden",
                    backgroundColor: ink.stage,
                  },
                  on() ? ring() : null,
                ]}
              >
                {p.picture(m().id)}
              </View>
              <Text
                style={[type.meta, center, {
                  textAlign: "center",
                  color: on() ? ink.text : ink.secondary,
                  textShadow: pictureShadow,
                }]}
              >
                {m().label}
              </Text>
            </Tap>
          );
        }}
      </Each>
    </Scroll>
  );
}

/** Slides in from below when it opens. */
export function RiseIn(p: { children: JSX.Element }) {
  const up = signal(reduceMotion());
  requestAnimationFrame(() => up.set(true));
  return (
    <View
      style={{
        gap: 8,
        alignItems: "flex-start",
        opacity: up() ? 1 : 0,
        transform: [{ translateY: up() ? 0 : 28 }],
        transitionProperty: "opacity, transform",
        transitionDuration: reduceMotion() ? 0 : 220,
      }}
    >
      {p.children}
    </View>
  );
}

/** Keeps text readable on any picture. */
export const pictureShadow = "0 0 6px #000000cc";
