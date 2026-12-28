// Something that slides over the app from one edge and follows the finger: the menu from the
// left, the player from below. It moves by a transform alone, so nothing is laid out again.
import { AnimatedValue, computed, PanResponder, signal, untracked, type ViewStyle } from "nsh";
import { reduceMotion } from "../theme";

const spring = { stiffness: 320, damping: 34, mass: 1 };
/** A flick this fast decides, in points per second. */
const FLICK = 500;

export function createSlide(from: "left" | "bottom", size: () => number) {
  /** It is in the tree: open, or on its way. */
  const mounted = signal(false);
  /** Where it goes: open or shut. */
  const open = signal(false);
  const at = new AnimatedValue(10_000);
  const sign = from === "bottom" ? 1 : -1;
  const shut = () => sign * untracked(size);
  let run = 0;
  async function settle(to: boolean, velocity = 0) {
    const mine = ++run;
    if (to && !untracked(mounted)) {
      at.set(shut());
      mounted.set(true);
    }
    if (untracked(open) !== to) open.set(to);
    const target = to ? 0 : shut();
    if (untracked(reduceMotion)) at.set(target);
    else await at.spring(target, { ...spring, velocity });
    if (mine === run && !to) mounted.set(false);
  }
  const along = (g: { dx: number; dy: number }) => (from === "bottom" ? g.dy : g.dx) * sign;
  const across = (g: { dx: number; dy: number }) => Math.abs(from === "bottom" ? g.dx : g.dy);
  const speed = (g: { vx: number; vy: number }) => (from === "bottom" ? g.vy : g.vx);

  /** Goes on what pulls it in: the edge of the window, or the small player. */
  const puller = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => -along(g) > 7 && -along(g) > across(g),
    onPanResponderGrant: () => {
      run++;
      at.set(shut());
      mounted.set(true);
    },
    onPanResponderMove: (_, g) => {
      const size = Math.abs(shut());
      at.set(sign * Math.max(0, Math.min(size, size + along(g))));
    },
    onPanResponderRelease: (_, g) => {
      const v = speed(g) * sign;
      void settle(v < -FLICK || (v < FLICK && -along(g) > Math.abs(shut()) * 0.25), speed(g));
    },
    onPanResponderTerminate: () => void settle(false),
    onPanResponderTerminationRequest: () => false,
  }).panHandlers;
  /** Goes on the thing itself, to push it out. */
  const pusher = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => along(g) > 9 && along(g) > across(g) * 1.3,
    onPanResponderGrant: () => {
      run++;
    },
    onPanResponderMove: (_, g) => at.set(sign * Math.max(0, along(g))),
    onPanResponderRelease: (_, g) => {
      const v = speed(g) * sign;
      void settle(!(v > FLICK || (v > -FLICK && along(g) > Math.abs(shut()) * 0.25)), speed(g));
    },
    onPanResponderTerminate: () => void settle(true),
    onPanResponderTerminationRequest: () => false,
  }).panHandlers;

  /** On its way out it lets touches through: the end of the spring is long and not seen. */
  const touch = computed((): ViewStyle => ({ pointerEvents: open() ? "auto" : "none" }));
  /** The panel's place, and how much of the page behind it is dimmed. */
  const place = computed((): ViewStyle => ({
    ...touch(),
    transform: from === "bottom" ? [{ translateY: at }] : [{ translateX: at }],
  }));
  const dim = computed(() =>
    from === "bottom"
      ? at.interpolate({ inputRange: [0, size()], outputRange: [1, 0], extrapolate: "clamp" })
      : at.interpolate({ inputRange: [-size(), 0], outputRange: [0, 1], extrapolate: "clamp" })
  );
  return {
    mounted,
    open,
    show: () => void settle(true),
    hide: () => void settle(false),
    puller,
    pusher,
    place,
    touch,
    dim,
  };
}
export type Slide = ReturnType<typeof createSlide>;
