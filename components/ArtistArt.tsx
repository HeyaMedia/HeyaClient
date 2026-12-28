// The large pictures of an artist: a logo in place of the name, a figure that
// stands before the background, and backgrounds that change softly.
import {
  type AnimatedValue,
  computed,
  effect,
  Image,
  lifecycle,
  openUrl,
  platform,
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
import type { Art, Artist, TextSource } from "../model";
import { queueSourceForPage } from "../store";
import {
  compact,
  fill,
  handheld,
  headline,
  ink,
  light,
  low,
  reduceMotion,
  row,
  type,
  width,
} from "../theme";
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
    const known = found();
    const more = known && known.id === artist() ? known.pictures : [];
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

/** Where the text of the header ends on a wide page: margin, photo, gap and lines. */
const TEXT = 770;

/** In a browser `tintColor` needs a picture of the same address, so there filters do it. */
const inOneColor = () =>
  platform.os !== "web" ? "" : light() ? "brightness(0) " : "brightness(0) invert(1) ";

/** The logo of an artist, or the name where there is none. Readers always hear the name. */
export function ArtistName(p: { artist: Artist }) {
  const name = () => (
    <Text style={headline(p.artist.title, type.page)}>
      {p.artist.title}
    </Text>
  );
  const logo = computed(() => !!p.artist.logo);
  const shape = useArt(() => p.artist.logo);
  return (
    <View role="header" accessible accessibilityLabel={p.artist.title} testID="artist-name">
      {logo()
        ? (
          <View
            testID="artist-logo"
            style={{
              width: Math.min(width() * 0.7, 400),
              height: low() ? 60 : compact() ? 84 : 112,
            }}
          >
            {/* Its own shape as a soft light, or a soft shade on a light page. */}
            {/* A logo of the color of the background would be lost without it. */}
            <Image
              src={shape()}
              accessibilityLabel=""
              style={[fill, {
                objectFit: "contain",
                objectPosition: "left center",
                tintColor: platform.os === "web" ? undefined : light() ? "#000000" : "#FFFFFF",
                opacity: light() ? 0.95 : 0.6,
                filter: inOneColor() + (light() ? "blur(3px)" : "blur(5px)"),
              }]}
            />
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
  // On a narrow window the figure stands above the text, and its lower end behind the logo.
  const small = () => compact();
  // Beside the text it takes what the text leaves, and goes away when that is too little.
  const page = signal(0);
  const side = () => Math.max(24, page() * 0.04);
  const room = () => Math.min(560, page() - TEXT - side());
  const fits = computed(() => small() || room() >= 180);
  return (
    <View
      onLayout={(e) => page.set(e.bounds.size.width)}
      style={[fill, { pointerEvents: "none" }]}
    >
      {src() && fits()
        ? (
          <View
            testID="artist-figure"
            style={{
              position: "absolute",
              right: small() ? 0 : side(),
              top: small() ? 8 : 24,
              bottom: small() ? undefined : 0,
              height: small() ? 285 : undefined,
              width: small() ? width() * 0.76 : room(),
              overflow: "hidden",
              pointerEvents: "none",
              maskImage: small()
                ? "linear-gradient(to bottom, #000000 0%, #000000 46%, #00000059 64%, #00000000 100%)"
                : "linear-gradient(to bottom, #000000 0%, #000000 82%, #00000000 100%)",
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
    </View>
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
export function Sources(
  p: { pictures: { name: string; url?: string | null }[]; text?: TextSource },
) {
  const both = () => p.pictures.some((source) => source.name === p.text?.name);
  const links = computed(() => {
    const { text } = p;
    return [
      ...p.pictures.map((source) => ({
        id: "source-" + source.name,
        url: source.url,
        name: source.name,
        label: source.name === text?.name
          ? t("Pictures and text: {name}", { name: source.name })
          : t("Pictures: {name}", { name: source.name }),
      })),
      ...(text && !both()
        ? [{
          id: "source-" + text.name,
          url: text.url,
          name: text.name,
          label: t("Text: {name}", { name: text.name }),
        }]
        : []),
      ...(text?.license
        ? [{ id: "text-license", url: text.license_url, name: text.license, label: text.license }]
        : []),
    ];
  });
  return (
    <View testID="artist-sources" style={[row, { gap: 10, flexWrap: "wrap" }]}>
      <Each of={links()} key={(link) => link.id}>
        {(link) => (
          <Tap
            id={link().id}
            label={t("Open {name}", { name: link().name })}
            press={() => {
              const { url } = link();
              if (url) void openUrl(url);
            }}
          >
            <Text style={[type.meta, { fontSize: 11 }]}>{link().label}</Text>
          </Tap>
        )}
      </Each>
    </View>
  );
}
