import { cleanup, computed, inputModality, signal, untracked, type ViewStyle } from "nsh";
import { reduceMotion } from "../theme";

/**
 * Controls over a picture that go when nobody needs them. A move brings them back, and so does the
 * keyboard's focus on one of them, which also keeps them.
 */
export function awakeControls(p: {
  /** Milliseconds without a move until they go. */
  after: () => number;
  /** Something is open that the person still uses. */
  held: () => boolean;
  asleep?: () => void;
}) {
  const awake = signal(true);
  const focused = signal(0);
  const byKeyboard = () => focused() > 0 && inputModality() === "keyboard";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wake = () => {
    if (!untracked(awake)) awake.set(true);
    clearTimeout(timer);
    timer = setTimeout(() => {
      awake.set(false);
      p.asleep?.();
    }, untracked(p.after));
  };
  wake();
  cleanup(() => clearTimeout(timer));
  const shown = computed(() => awake() || p.held() || byKeyboard());
  return {
    shown,
    wake,
    /** For each group of controls, so that its focus counts. */
    group: {
      onFocusIn: () => {
        focused.update((n) => n + 1);
        wake();
      },
      onFocusOut: () => focused.update((n) => Math.max(0, n - 1)),
    },
    /** They fade, and stay there for screen readers. */
    fade: (on: () => boolean = shown): ViewStyle => ({
      opacity: on() ? 1 : 0,
      transitionProperty: "opacity",
      transitionDuration: reduceMotion() ? 0 : on() ? 160 : 700,
    }),
  };
}
