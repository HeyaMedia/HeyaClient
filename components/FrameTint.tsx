// The tint of the bars and side panels. It is deepest at the window's edge and fades out a
// little beyond the bar, so no line shows where the bar ends.
import { View } from "nsh";
import { fill, ink } from "../theme";

/** How far the tint reaches over the page beside it. */
const REACH = 44;
/** Side panels go on behind the bars above and below them; the window cuts the rest. */
const BEHIND = 240;
const towards = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;

/** Goes first into a bar or panel at this side of the window, in place of a background. */
export function FrameTint(p: { side: keyof typeof towards }) {
  const solid = () => ink.frame.length < 9;
  const tone = () => ink.page.slice(0, 7);
  const beyond = () => {
    const across = p.side === "left" || p.side === "right";
    return {
      top: p.side === "bottom" ? -REACH : across ? -BEHIND : 0,
      bottom: p.side === "top" ? -REACH : across ? -BEHIND : 0,
      left: p.side === "right" ? -REACH : 0,
      right: p.side === "left" ? -REACH : 0,
    };
  };
  return (
    <View
      style={[
        fill,
        { pointerEvents: "none" },
        solid() ? { backgroundColor: ink.frame } : {
          ...beyond(),
          backgroundImage: `linear-gradient(to ${
            towards[p.side]
          }, ${tone()}99 0%, ${tone()}80 35%, ${tone()}4d 65%, ${tone()}1a 87%, ${tone()}00 100%)`,
        },
      ]}
    />
  );
}
