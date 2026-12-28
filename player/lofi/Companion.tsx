import { Canvas, computed } from "nsh";
import type { Layered } from "../scenes/Scene";
import { drawCat } from "./catart";
import { lies, type Room } from "./room";

/** Drawings a second. An animated film has no more, and it keeps the computer cool. */
const DRAWINGS = 15;
/** Where the cat lies on the sill, and how large it is beside the room. */
export const PLACE = { x: 0.035, y: -0.113, scale: 0.00105 };

/** The cat on the window sill, drawn over the picture of the room. */
export function Companion(p: Layered<Room>) {
  const now = computed(() => {
    p.tick();
    return Math.floor(p.it.time * (p.small ? 4 : DRAWINGS));
  });
  const box = () => {
    const { width, height } = p.size();
    const room = lies(width / Math.max(1, height));
    const k = PLACE.scale * room.zoom * height;
    return { k, x: room.x(PLACE.x) * width, y: room.y(PLACE.y) * height };
  };
  return (
    <Canvas
      style={{
        position: "absolute",
        left: box().x - 260 * box().k,
        top: box().y - 330 * box().k,
        width: 540 * box().k,
        height: 530 * box().k,
      }}
      draw={(cx) => {
        now();
        const { k } = box();
        cx.scale(k, k);
        cx.translate(260, 330);
        drawCat(cx, p.it.cat, p.it.light());
      }}
    />
  );
}
