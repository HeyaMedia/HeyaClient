// The large pictures of an artist: a logo in place of the name, a figure that
// stands before the background, and backgrounds that change softly.
import {
  type AnimatedValue,
  computed,
  effect,
  Image,
  lifecycle,
  openUrl,
  signal,
  Text,
  untracked,
  View,
} from "nsh";
import { t } from "../i18n";
import { useArt } from "../api/artwork";
import { hydrateAll } from "../api/catalog";
import { failure, request } from "../api/client";
import { findMusic } from "../api/music";
import type { Art, Artist } from "../model";
import { queueSourceForPage } from "../store";
import { compact, handheld, headline, ink, low, reduceMotion, row, type, width } from "../theme";
import { ArtView, Tap } from "./Controls";
import { playFrom } from "./PlayFrom";

/** How long each background stays. */
const STAY = 24_000;

/**
 * The background to show now, out of all that an artist has. The first one is `first`, and the
 * others follow while `moving` says so.
 */
export function useScenes(
  id: () => string | undefined,
  first: () => Art | undefined,
  moving: () => boolean,
) {
  const found = signal<{ id: string; pictures: string[] } | undefined>();
  const at = signal(0);
  const active = computed(() => moving() && !reduceMotion() && lifecycle() !== "background");
  const artist = computed(id);
  let asked = "";
  effect(() => {
    const wanted = artist();
    if (!wanted || !active() || asked === wanted) return;
    asked = wanted;
    // Without the others the first picture simply stays.
    void request("GET", "/v1/items/{id}/backdrops", { path: { id: wanted } }).then(
      ({ pictures }) => {
        if (asked === wanted) found.set({ id: wanted, pictures });
      },
      () => {
        if (asked === wanted) asked = "";
      },
    );
  });
  const scenes = computed(() => {
    const lead = first();
    const more = found()?.id === artist() ? found()!.pictures : [];
    const others = more.filter((picture) => bare(picture) !== bare(lead));
    return lead ? [lead, ...others] : others;
  });
  effect(() => {
    if (!active() || scenes().length < 2) return;
    const timer = setInterval(() => at.update((n) => n + 1), STAY);
    return () => clearInterval(timer);
  });
  return computed(() => scenes()[at() % Math.max(1, scenes().length)]);
}
/** One picture at another size is the same picture. */
const bare = (art?: Art) => typeof art === "string" ? art.replace(/w=\d+/, "") : art;

/** The logo of an artist, or the name where there is none. Readers always hear the name. */
export function ArtistName(p: { artist: Artist }) {
  const name = () => (
    <Text style={headline(p.artist.title, type.page)}>
      {p.artist.title}
    </Text>
  );
  const logo = computed(() => !!p.artist.logo);
  return (
    <View role="header" accessible accessibilityLabel={p.artist.title} testID="artist-name">
      {logo()
        ? (
          <View
            testID="artist-logo"
            style={{
              width: Math.min(width() * 0.7, 400),
              height: low() ? 60 : compact() ? 84 : 112,
              filter: ink.logoContrast,
            }}
          >
            <ArtView
              transparent
              src={p.artist.logo}
              fit="contain"
              position="left center"
              empty={() => (
                <View style={{ width: "100%", height: "100%", justifyContent: "flex-end" }}>
                  {name()}
                </View>
              )}
            />
          </View>
        )
        : name()}
    </View>
  );
}

/**
 * The figure cut out of its picture. It stands before the background at the end of the header and
 * goes up a little slower than the page, which gives some depth.
 */
export function ArtistFigure(p: { art?: Art; y: AnimatedValue }) {
  const src = useArt(() => p.art);
  const deep = untracked(() =>
    p.y.interpolate({ inputRange: [0, 600], outputRange: [0, 90], extrapolate: "clamp" })
  );
  // A narrow window needs the room for the text, so the figure stands above it and small.
  const small = () => compact();
  return (
    <>
      {src()
        ? (
          <View
            testID="artist-figure"
            style={{
              position: "absolute",
              right: small() ? 0 : Math.max(24, width() * 0.04),
              top: small() ? 8 : 24,
              bottom: small() ? undefined : 0,
              height: small() ? 210 : undefined,
              width: small() ? width() * 0.56 : Math.min(560, width() * 0.38),
              overflow: "hidden",
              pointerEvents: "none",
              maskImage: "linear-gradient(to bottom, #000000 0%, #000000 82%, #00000000 100%)",
            }}
          >
            <View
              style={{
                width: "100%",
                height: "100%",
                transform: reduceMotion() ? undefined : [{ translateY: deep }],
              }}
            >
              <Image
                src={src()}
                accessibilityLabel=""
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  objectPosition: "right bottom",
                }}
              />
            </View>
          </View>
        )
        : null}
    </>
  );
}

/** Songs in a mood mix. The rest of the library's answer fits less and less. */
const MIX = 60;

/** Plays songs of the person's own library that sound like a mood, the best first. */
const playMood = (mood: string) =>
  playFrom(async () => {
    try {
      const { ids } = await findMusic(mood);
      const models = await hydrateAll(ids.slice(0, MIX));
      return models.flatMap((model) => model.tracksOn("results"));
    } catch (e) {
      // The server cannot make a sound of this word.
      if (failure(e).code === "invalid_music_query") return [];
      throw e;
    }
  }, queueSourceForPage(mood));

/** The moods that a source hears in an artist's music. Each plays a mix of its mood. */
export function Moods(p: { names: string[] }) {
  return (
    <View testID="artist-moods" style={[row, { gap: 6, flexWrap: "wrap" }]}>
      <Each of={p.names} key={(name) => name}>
        {(name) => (
          <Tap
            id={"mood-" + name()}
            label={t("Play music in this mood: {mood}", { mood: name() })}
            press={() => void playMood(name())}
            style={{
              height: handheld() ? 34 : 28,
              paddingHorizontal: 12,
              borderRadius: 17,
              justifyContent: "center",
              backgroundColor: ink.surface,
            }}
          >
            <Text style={[type.label, { fontSize: 12, color: ink.secondary }]}>{name()}</Text>
          </Tap>
        )}
      </Each>
    </View>
  );
}

/** Names the sources of the pictures and the text of a page, each with its link. */
export function Sources(p: { from: { name: string; url?: string | null }[] }) {
  return (
    <View testID="artist-sources" style={[row, { gap: 10, flexWrap: "wrap" }]}>
      <Each of={p.from} key={(source) => source.name}>
        {(source) => (
          <Tap
            id={"source-" + source().name}
            label={t("Open {name}", { name: source().name })}
            press={() => {
              const { url } = source();
              if (url) void openUrl(url);
            }}
          >
            <Text style={[type.meta, { fontSize: 11 }]}>
              {t("Pictures and text: {name}", { name: source().name })}
            </Text>
          </Tap>
        )}
      </Each>
    </View>
  );
}
