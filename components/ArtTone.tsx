// The buttons of a page take their color from its picture: the poster of a movie, the cover of an album.
import { computed, context, effect, type JSX, signal } from "nsh";
import { watchPalettes } from "../api/palettes";
import type { Art } from "../model";
import { buttonTone, vividOf } from "../theme";

/** The colors of the buttons here. Outside an `ArtTone` they are those of the theme. */
export const toneScope = context(computed(() => buttonTone()));

/** The colors of what Heya thinks up by itself: mint that runs into sky blue and violet. */
export const aiTone = computed(() => buttonTone(["#2ee6bd", "#45a6ff", "#b27bff"]));

/** Buttons inside wear the colors of Heya's AI, whatever plays and whatever the theme. */
export function AiTone(p: { children: JSX.Element }) {
  return <toneScope.Provider value={aiTone}>{p.children}</toneScope.Provider>;
}

/**
 * The colors that `ArtTone` gives, for the page that holds one: what a page draws by itself lies
 * outside of its own `ArtTone`.
 */
export function useArtTone(from: () => readonly (Art | null | undefined)[]) {
  const vivid = signal<readonly string[]>([]);
  // The same pictures in a new list are no news.
  const pictures = computed(() => from().filter((art) => typeof art === "string").join("\n"));
  effect(() =>
    watchPalettes(pictures().split("\n"), (found, settled) => {
      // The next picture of a banner keeps the color before it until its own is known.
      for (const colors of found) {
        if (!colors) break;
        const clear = vividOf(colors);
        if (clear.length) return vivid.set(clear);
      }
      if (settled) vivid.set([]);
    })
  );
  return computed(() => buttonTone(vivid()));
}

/**
 * Buttons and labels inside take their color from the first of these pictures that has a clear
 * one. Without such a picture they keep the color of the theme.
 */
export function ArtTone(p: { from: readonly (Art | null | undefined)[]; children: JSX.Element }) {
  const tone = useArtTone(() => p.from);
  return <toneScope.Provider value={tone}>{p.children}</toneScope.Provider>;
}
