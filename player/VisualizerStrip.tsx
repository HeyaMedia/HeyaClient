import { computed, type JSX, Scroll, Shader, signal, Text, View, windowSize } from "nsh";
import { toneScope } from "../components/ArtTone";
import { Circle, Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { t } from "../i18n";
import { paused } from "../store";
import { center, ink, radius, reduceMotion, ring, type } from "../theme";
import { visualizerFrames } from "./VisualizerModes";

/** A small stand-in for MilkDrop, whose own renderer is too heavy for a picture this small. */
const swirl = /* wgsl */ `
struct Uniforms {
  time: f32,
};
fn shade(uv: vec2f) -> vec4f {
  let p = (uv - 0.5) * vec2f(nsh.size.x / nsh.size.y, 1.0);
  let r = length(p);
  let a = atan2(p.y, p.x) * 3.0 + 5.0 * sin(r * 5.0 - uniforms.time * 0.6) + uniforms.time * 0.4;
  let glow = 0.5 + 0.5 * sin(a);
  let col = 0.5 + 0.5 * cos(vec3f(0.0, 2.1, 4.2) + r * 7.0 - uniforms.time * 0.7 + glow);
  return vec4f(col * glow * smoothstep(1.1, 0.1, r), 1.0);
}
`;
export function Swirl() {
  const time = signal(0);
  visualizerFrames((elapsed) => {
    time.update((at) => at + elapsed);
    return !paused();
  }, true);
  return (
    <Shader
      source={swirl}
      paused
      uniforms={{ time: time() }}
      style={{ flex: 1, pointerEvents: "none" }}
    />
  );
}

const WIDTH = 118;
const GAP = 10;

/** All visualizers in one row of small pictures. Only those in sight are there and move. */
export function VisualizerStrip<Id extends string>(p: {
  modes: readonly { id: Id; label: string }[];
  shown: Id;
  pick: (id: Id) => void;
  picture: (id: Id) => JSX.Element;
  liked: readonly string[];
  like: (id: Id) => void;
  /** Another visualizer comes after some songs. */
  changes: boolean;
  change: () => void;
}) {
  const tone = toneScope();
  const from = signal(0);
  const room = signal(windowSize().width);
  return (
    <View style={{ flexDirection: "row", alignSelf: "stretch", alignItems: "center", gap: 6 }}>
      <Circle
        id="visualizer-changes"
        label={p.changes
          ? t("Stop changing the visualizer")
          : t("Change the visualizer after every three songs")}
        icon="shuffle"
        size={18}
        selected={p.changes}
        press={p.change}
      />
      <Scroll
        testID="visualizer-strip"
        accessibilityLabel={t("Visualizers")}
        horizontal
        scrollbar={false}
        onLayout={(e) => room.set(e.bounds.size.width)}
        onScroll={(e) => from.set(e.offset.x)}
        style={{ flex: 1, minWidth: 0 }}
        contentStyle={{ flexDirection: "row", gap: GAP, padding: 4 }}
      >
        <Each of={[...p.modes]} key={(m) => m.id}>
          {(m) => {
            const on = () => p.shown === m().id;
            const likes = () => p.liked.includes(m().id);
            // One more on each side, so that a picture is there when it comes into sight.
            const near = computed(() => {
              const x = p.modes.findIndex((other) => other.id === m().id) * (WIDTH + GAP);
              return x > from() - 2 * WIDTH && x < from() + room() + WIDTH;
            });
            return (
              <View style={{ flexShrink: 0 }}>
                <Tap
                  id={"visualizer-" + m().id}
                  label={m().label}
                  selected={on()}
                  press={() => p.pick(m().id)}
                  hover={{ opacity: 1 }}
                  style={{
                    gap: 5,
                    flexShrink: 0,
                    opacity: on() ? 1 : 0.72,
                    borderRadius: radius.art,
                  }}
                >
                  <View
                    style={[
                      {
                        width: WIDTH,
                        height: 66,
                        borderRadius: radius.art,
                        overflow: "hidden",
                        backgroundColor: ink.stage,
                      },
                      on() ? { ...ring(), outlineColor: tone().accent } : null,
                    ]}
                  >
                    {near() ? p.picture(m().id) : null}
                  </View>
                  <Text
                    style={[type.meta, center, {
                      textAlign: "center",
                      color: on() ? tone().accent : ink.secondary,
                      textShadow: pictureShadow,
                    }]}
                  >
                    {m().label}
                  </Text>
                </Tap>
                <Tap
                  id={"like-visualizer-" + m().id}
                  label={likes()
                    ? t("Remove {name} from favorites", { name: m().label })
                    : t("Favorite {name}", { name: m().label })}
                  selected={likes()}
                  press={() => p.like(m().id)}
                  tip
                  style={[center, {
                    position: "absolute",
                    top: 0,
                    right: 0,
                    width: 30,
                    height: 30,
                    borderRadius: radius.round,
                    opacity: likes() ? 1 : 0.6,
                  }]}
                  hover={{ opacity: 1 }}
                >
                  <Icon name={likes() ? "heartFilled" : "heart"} size={14} color={ink.text} />
                </Tap>
              </View>
            );
          }}
        </Each>
      </Scroll>
    </View>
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
