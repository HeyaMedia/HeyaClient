import { computed, Image, type JSX, safeArea, View, windowSize } from "nsh";
import { useArt } from "../api/artwork";
import { toneScope } from "../components/ArtTone";
import { ArtView } from "../components/Controls";
import type { Art } from "../model";
import { ambient, backdropBlur, backdropShown, backdropShrink } from "../store";
import { compact, fill, handheld, ink, reduceTransparency, width } from "../theme";
import { coverLayers, followPlayingArt, nearbyPictures, playingTone, slots } from "./playingArt";

export function PlayingTone(p: { children: JSX.Element }) {
  return <toneScope.Provider value={playingTone}>{p.children}</toneScope.Provider>;
}

export const coverSide = () =>
  compact() ? 240 : Math.max(96, Math.min(420, width() * 0.32, windowSize().height - 500));

export function phoneSide(songs: boolean) {
  const { width, height } = windowSize();
  const room = height - safeArea().top - safeArea().bottom;
  return Math.floor(
    width > height
      ? Math.min(width * 0.4, room - 84)
      : Math.min(width - 48, room - (room < 740 ? 376 : 456) - (songs ? 0 : 64)),
  );
}

const phoneWash = {
  top: "-12%",
  bottom: "-12%",
  left: "-25%",
  right: "-25%",
  filter: "brightness(0.62) saturate(1.5)",
} as const;

export function CoverWash(
  p: { art: Art; phone?: boolean; position?: string; loaded?: () => void },
) {
  const src = useArt(() => p.art);
  return (
    <>
      {src()
        ? (
          <Image
            src={src()}
            onLoadEnd={() => p.loaded?.()}
            blurRadius={p.phone ? 44 : backdropBlur() * 0.5 / backdropShrink()}
            style={[
              fill,
              { objectFit: "cover" },
              p.phone
                ? phoneWash
                : { objectPosition: p.position ?? "50% 50%", filter: ink.backdropTone },
            ]}
          />
        )
        : null}
    </>
  );
}

// Image.prefetch can stop after the header on macOS. A sized Image warms the decoded
// pixels, including the separate variant the native renderer bakes for the wash.
function Warm(p: { art: Art }) {
  const src = useArt(() => p.art);
  const sizes = computed(
    () => [
      ...new Set(
        [
          40,
          48,
          handheld() ? 44 : compact() ? 40 : 56,
          ...(handheld() ? [phoneSide(true), phoneSide(false)] : [coverSide()]),
        ].filter((side) => side > 0),
      ),
    ],
  );
  return (
    <>
      {src()
        ? (
          <Each of={sizes()} key={(side) => side}>
            {(side) => (
              <Image
                src={src()}
                style={{ position: "absolute", width: side(), height: side(), objectFit: "cover" }}
              />
            )}
          </Each>
        )
        : null}
      {handheld() || (ambient() && backdropShown() > 0 && !reduceTransparency())
        ? <CoverWash art={p.art} phone={handheld()} />
        : null}
    </>
  );
}

export function PlayingArtwork() {
  followPlayingArt();
  return (
    <View
      style={[fill, { opacity: 0, pointerEvents: "none", overflow: "hidden" }]}
      accessibilityElementsHidden
    >
      <Each of={nearbyPictures()} key={(art) => typeof art === "string" ? art : art.url}>
        {(art) => <Warm art={art()} />}
      </Each>
    </View>
  );
}

export function CoverBlend(p: { children: (art: Art) => JSX.Element }) {
  return (
    <>
      {slots.map((slot) => (
        <View
          style={[fill, {
            opacity: slot()?.opacity ?? 0,
            zIndex: slot()?.key,
            pointerEvents: "none",
          }]}
        >
          {slot() ? p.children(slot()!.art) : null}
        </View>
      ))}
    </>
  );
}

/** Keep the outer box and its shadow still. Only the image inside changes. */
export function PlayingCover(p: Parameters<typeof ArtView>[0]) {
  const loaded = computed(() => !!coverLayers().length && !!p.src);
  return (
    <>
      {loaded()
        ? (
          <CoverBlend>
            {(art) => (
              <ArtView
                src={art}
                radius={p.radius}
                fallbackIcon={p.fallbackIcon}
                stands={p.stands}
              />
            )}
          </CoverBlend>
        )
        : <ArtView {...p} />}
    </>
  );
}
