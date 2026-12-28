import { Canvas, computed, View } from "nsh";
import type { Layered } from "../scenes/Scene";
import type { Journey } from "./journey";
import { fill } from "../../theme";
import { drawTraveller } from "./figure";

/** Drawings a second. An animated film has no more, and it keeps the computer cool. */
const DRAWINGS = 12;

/** She who sits by the window, over the picture of the compartment, and her reflection at night. */
export function Traveller(p: Layered<Journey>) {
  const drawing = (each: number) =>
    computed(() => {
      p.tick();
      return Math.floor(p.it.time * each);
    });
  const now = drawing(p.small ? 2 : DRAWINGS);
  const slowly = drawing(3);
  // The shader measures from the left edge too, and gets smaller on a narrow window.
  const part = () => {
    const { width, height } = p.size();
    const s = Math.max(0.42, Math.min(1, width / Math.max(1, height) * 0.72));
    return { s, k: s * height / 1000, top: 0.72 * (1 - s) * height, width, height };
  };
  const dark = computed(() => {
    slowly();
    return p.small ? 0 : Math.round(p.it.pose().dark * 20) / 20;
  });
  const mirrored = computed(() => dark() > 0.2);
  return (
    <View style={fill}>
      {mirrored()
        ? (
          <View
            style={{
              position: "absolute",
              left: 0.3 * part().s * part().height,
              right: 0.075 * part().s * part().height,
              top: 0.055 * part().height,
              height: 0.645 * part().height,
              borderRadius: 0.06 * part().height,
              overflow: "hidden",
              opacity: 0.17 * dark(),
            }}
          >
            <Canvas
              style={{ width: 0.62 * part().s * part().height, height: "100%" }}
              draw={(cx) => {
                slowly();
                const { k, top, height } = part();
                cx.translate(0, top - 0.055 * height + 85 * k);
                cx.scale(k * 0.86, k * 0.86);
                drawTraveller(cx, { ...p.it.pose(), dark: 0.5, lamp: 1 });
              }}
            />
          </View>
        )
        : null}

      <Canvas
        style={{
          position: "absolute",
          left: 0,
          top: part().top + 220 * part().k,
          width: 720 * part().k,
          bottom: 0,
        }}
        draw={(cx) => {
          now();
          const { k } = part();
          cx.scale(k, k);
          cx.translate(0, -220);
          drawTraveller(cx, p.it.pose());
        }}
      />
    </View>
  );
}
