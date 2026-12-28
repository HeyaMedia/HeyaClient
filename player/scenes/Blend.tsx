import { effect, type JSX, type Signal, signal, untracked, View } from "nsh";
import { fill, reduceMotion } from "../../theme";

/** Long enough to see one place turn into the other. */
const BLEND_MS = 1200;
/** The choice of last time is read from the disk just after opening. That is no change. */
const OPENING_MS = 800;

type Layer = { n: number; id: string; up: Signal<boolean> };

/**
 * Shows one picture and blends softly into the next. The old one goes on
 * moving until the new one covers it, and only then it ends.
 */
export function Blend(p: { id: () => string; view: (id: string) => JSX.Element }) {
  const opened = performance.now();
  let count = 0;
  const layer = (id: string, up: boolean): Layer => ({ n: count++, id, up: signal(up) });
  let current = layer(untracked(p.id), true);
  const layers = signal([current]);

  effect(() => {
    const id = p.id();
    if (id === current.id) return;
    const soft = !untracked(reduceMotion) && performance.now() - opened > OPENING_MS;
    const before = current;
    const known = untracked(layers).find((l) => l.id === id);
    current = known ?? layer(id, !soft);
    if (!soft) {
      current.up.set(true);
      layers.set([current]);
      return;
    }
    if (known) {
      // Back to the one that is still there: the other one goes as it came.
      current.up.set(true);
      if (before.n > known.n) before.up.set(false);
    } else {
      layers.set([before, current]);
      const next = current;
      requestAnimationFrame(() => next.up.set(true));
    }
  });
  // Runs anew with each change, so that a quick second one gets its full time.
  effect(() => {
    p.id();
    const timer = setTimeout(() => layers.set([current]), BLEND_MS + 100);
    return () => clearTimeout(timer);
  });

  return (
    <View style={fill}>
      <Each of={layers()} key={(l) => l.n}>
        {(l) => (
          <View
            style={[fill, {
              opacity: l().up() ? 1 : 0,
              transitionProperty: "opacity",
              transitionDuration: reduceMotion() ? 0 : BLEND_MS,
            }]}
          >
            {untracked(() => p.view(l().id))}
          </View>
        )}
      </Each>
    </View>
  );
}
