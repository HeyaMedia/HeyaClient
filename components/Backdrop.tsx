// The window's own background: the page's artwork, blurred, behind the bars,
// the sidebar and the content alike. The bars and side panels lie over it with
// one shared tint (`ink.frame`), so they read as one surface.
import { cleanup, computed, Image, signal, untracked, View } from "nsh";
import type { Art } from "../model";
import { useArt } from "../api/artwork";
import { ambient, ambientStrength, playing } from "../store";
import { fill, ink, reduceTransparency } from "../theme";

const pages = signal<{ art: () => Art | undefined }[]>([]);

/** Shows a page's artwork behind the whole window while the page is mounted. */
export function useBackdrop(art: () => Art | undefined) {
  const page = { art };
  let mounted = true;
  queueMicrotask(() => {
    if (mounted) pages.set([...untracked(pages), page]);
  });
  cleanup(() => {
    mounted = false;
    queueMicrotask(() => pages.set(untracked(pages).filter((p) => p !== page)));
  });
}

export function Backdrop() {
  // A page without artwork shows what is playing.
  const chosen = computed(() => pages()[pages().length - 1]?.art() || playing()?.image);
  const src = useArt(chosen);
  const shown = () => ambient() && !reduceTransparency() ? src() : undefined;
  return (
    <View testID="backdrop" style={[fill, { overflow: "hidden", pointerEvents: "none" }]}>
      {shown()
        ? (
          <>
            <Image
              src={shown()}
              blurRadius={48}
              style={[fill, {
                objectFit: "cover",
                filter: ink.backdropTone,
                opacity: ambientStrength() === "soft" ? 0.55 : 1,
              }]}
            />
            <View
              style={[fill, {
                backgroundColor: ink.backdrop,
                opacity: ambientStrength() === "strong" ? 0.8 : 1,
              }]}
            />
          </>
        )
        : reduceTransparency()
        ? null
        : <View style={[fill, { backgroundImage: ink.glow }]} />}
    </View>
  );
}
