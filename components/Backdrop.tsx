// The window's own background: one picture behind the bars, the sidebar and the content alike.
// Under a page's header it is sharp. As the page scrolls, the sharp picture fades, and the same
// picture shows blurred and muted under it. Pages without a header show only the quiet one.
// The bars and side panels lie over it with one shared tint (`ink.frame`).
import { type AnimatedValue, cleanup, computed, Image, signal, untracked, View } from "nsh";
import type { Art } from "../model";
import { useArt } from "../api/artwork";
import { signedIn } from "../api/client";
import { ambient, backdropBlur, backdropShown, playing } from "../store";
import { compact, fill, ink, reduceTransparency } from "../theme";

/** The picture under a page's header, sharp until the page scrolls. */
export interface HeroPicture {
  art: () => Art | undefined;
  /** From 1 at the top of the page to 0. */
  sharp: ReturnType<AnimatedValue["interpolate"]>;
  /** What stays in view where the window crops it. */
  position?: string;
  /** Darkens the picture under the text. Other pages bring shades of their own. */
  shaded?: boolean;
}
interface Shown {
  id: number;
  art: () => Art | undefined;
  hero?: HeroPicture;
}
const pages = signal<Shown[]>([]);
let serial = 0;

/** Shows a page's artwork behind the whole window while the page is mounted. */
export function useBackdrop(art: () => Art | undefined, hero?: HeroPicture) {
  const page = { id: ++serial, art, hero };
  let mounted = true;
  queueMicrotask(() => {
    if (mounted) pages.set([...untracked(pages), page]);
  });
  cleanup(() => {
    mounted = false;
    queueMicrotask(() => pages.set(untracked(pages).filter((p) => p !== page)));
  });
}

/** The page's color over the quiet picture, from 1 (nothing shows) down to 0.4. */
const veil = () => 1 - backdropShown() * 0.006;

export function Backdrop() {
  const top = computed(() => pages()[pages().length - 1]);
  // A page without artwork shows what is playing, or keeps the last picture.
  let last: Art | undefined;
  const chosen = computed(() => {
    const now = top()?.art() || playing()?.image;
    last = signedIn() ? now ?? last : undefined;
    return now ?? last;
  });
  const src = useArt(chosen);
  const quiet = () => ambient() && backdropShown() > 0 && !reduceTransparency() ? src() : undefined;
  return (
    <View testID="backdrop" style={[fill, { overflow: "hidden", pointerEvents: "none" }]}>
      {quiet()
        ? (
          <>
            <Image
              src={quiet()}
              blurRadius={Math.round(backdropBlur() * 0.8)}
              style={[fill, { objectFit: "cover", filter: ink.backdropTone }]}
            />
            <View style={[fill, { backgroundColor: ink.page, opacity: veil() }]} />
          </>
        )
        : reduceTransparency()
        ? null
        : <View style={[fill, { backgroundImage: ink.glow }]} />}
      <Each of={top()?.hero ? [top()!] : []} key={(page) => page.id}>
        {(page) => <Sharp hero={page().hero!} />}
      </Each>
    </View>
  );
}

function Sharp(p: { hero: HeroPicture }) {
  const hero = untracked(() => p.hero);
  const src = useArt(hero.art);
  return (
    <View style={fill}>
      {src()
        ? (
          <View style={[fill, { opacity: hero.sharp }]}>
            <Image
              src={src()}
              style={[fill, {
                objectFit: "cover",
                objectPosition: hero.position ?? "50% 50%",
              }]}
            />
            {hero.shaded
              ? (
                <>
                  <View
                    style={[fill, {
                      backgroundImage: compact() ? ink.narrowFade : ink.ambientSide,
                    }]}
                  />
                  <View style={[fill, { backgroundImage: ink.ambientDim }]} />
                </>
              )
              : null}
          </View>
        )
        : null}
    </View>
  );
}
