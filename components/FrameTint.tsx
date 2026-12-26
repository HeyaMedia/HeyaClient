// The tint of the bars and side panels. It is deepest at the window's edge and fades out a
// little beyond the bar, so no line shows where the bar ends.
import { untracked, View } from "nsh";
import { fill, ink, shownPanel } from "../theme";

/** How far the tint reaches over the page beside it. */
const REACH = 44;
/** The panel at the right also lies over the bright picture of a page's header. */
const PANEL_REACH = 120;
/** Side panels go on behind the bars above and below them; the window cuts the rest. */
const BEHIND = 240;
const towards = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;
/** How deep the tint is, by its place in percent. */
type Stops = [at: number, alpha: string][];
const soft: Stops = [[0, "99"], [35, "80"], [65, "4d"], [87, "1a"], [100, "00"]];
/** Small text needs the full depth up to the panel's own edge, so all of the fade lies outside. */
const deep = (): Stops => {
  const panel = shownPanel();
  const at = (points: number) => (panel + points) / (panel + PANEL_REACH) * 100;
  return [[0, "eb"], [at(-10), "e3"], [at(12), "c7"], [at(45), "80"], [at(80), "33"], [100, "00"]];
};

/** Goes first into a bar or panel at this side of the window, in place of a background. */
export function FrameTint(p: { side: keyof typeof towards }) {
  const side = untracked(() => p.side);
  const across = side === "left" || side === "right";
  const solid = () => ink.frame.length < 9;
  const tone = () => ink.page.slice(0, 7);
  const stops = () => side === "right" ? deep() : soft;
  return (
    <View
      style={[
        fill,
        { pointerEvents: "none" },
        solid() ? { backgroundColor: ink.frame } : {
          top: side === "bottom" ? -REACH : across ? -BEHIND : 0,
          bottom: side === "top" ? -REACH : across ? -BEHIND : 0,
          left: side === "right" ? -PANEL_REACH : 0,
          right: side === "left" ? -REACH : 0,
          backgroundImage: `linear-gradient(to ${towards[side]}, ${
            stops().map(([at, alpha]) => tone() + alpha + " " + at.toFixed(1) + "%").join(", ")
          })`,
        },
      ]}
    />
  );
}
