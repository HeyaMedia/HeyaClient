// The buttons of a page take their color from its picture: the poster of a movie, the cover of an album.
import { computed, context, effect, type JSX, signal } from "nsh";
import { watchPalettes } from "../api/palettes";
import type { Art } from "../model";
import { buttonTone, vividOf } from "../theme";

/** The colors of the buttons here. Outside an `ArtTone` they are those of the theme. */
export const toneScope = context(computed(() => buttonTone()));

/**
 * Buttons inside take their color from the first of these pictures that has a clear one.
 * Without such a picture they keep the color of the theme.
 */
export function ArtTone(p: { from: readonly (Art | null | undefined)[]; children: JSX.Element }) {
  const color = signal<string | undefined>(undefined);
  // The same pictures in a new list are no news.
  const from = computed(() => p.from.filter((art) => typeof art === "string").join("\n"));
  effect(() =>
    watchPalettes(from().split("\n"), (found, settled) => {
      // The next picture of a banner keeps the color before it until its own is known.
      for (const colors of found) {
        if (!colors) break;
        const vivid = vividOf(colors);
        if (vivid) return color.set(vivid);
      }
      if (settled) color.set(undefined);
    })
  );
  const tone = computed(() => buttonTone(color()));
  return <toneScope.Provider value={tone}>{p.children}</toneScope.Provider>;
}
