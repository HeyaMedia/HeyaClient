import {
  type AnimatedValue,
  computed,
  createAnimatedValue,
  fontScale,
  Image,
  type JSX,
  openUrl,
  PanResponder,
  signal,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import { ArtTone, toneScope } from "./ArtTone";
import { capitals, plural, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { useArt } from "../api/artwork";
import { HeroLayer, HeroShade, useBackdrop } from "./Backdrop";
import { Page } from "./Layout";
import type { Art, Episode, MediaFile, ScreenTitle } from "../model";
import { landscape, minutes, movieItem, time } from "../library";
import { watchUrl } from "./Details";
import {
  bannerHeight,
  canPlay,
  current,
  episodeLabel,
  isWatched,
  nextItem,
  openLibrary,
  openTitle,
  playVideo,
  resumeAt,
} from "../store";
import {
  barHeight,
  compact,
  fill,
  handheld,
  ink,
  inset,
  light,
  low,
  pane,
  radius,
  row,
  splitBar,
  type,
  width,
} from "../theme";
import { toggleWatched } from "./Cards";
import { ArtView, Button, Circle, Tap } from "./Controls";
import { Enlarge } from "./Enlarge";
import { HeroPager } from "./HeroPager";
import { ListButton } from "./ListButton";
import { Path, pathHeight, type PathPart, sectionPart } from "./Path";

// A compact header that fades in once the hero scrolls away. It ignores
// the pointer until it shows, so the hero's controls stay reachable. Not a component: a
// capital letter would make hot reload wrap it, and its `onOffset` would be lost.
export function collapseBar(p: { y: AnimatedValue; at: number; children: JSX.Element }) {
  const start = untracked(current).offsets.page ?? 0;
  // Mount once the fade starts, so a hidden bar adds no duplicate controls
  // to the focus order or the accessibility tree.
  const mounted = signal(start > p.at - 46);
  const open = signal(start > p.at - 33);
  const shown = p.y.interpolate({
    // Quick, or the text of the page shows through a half-faded bar.
    inputRange: [p.at - 46, p.at - 20],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  return {
    onOffset: (y: number) => {
      mounted.set(y > p.at - 46);
      open.set(y > p.at - 33);
    },
    view: (
      <>
        {mounted()
          ? (
            <View
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                zIndex: 3,
                opacity: shown,
                pointerEvents: open() ? "auto" : "none",
              }}
            >
              <View
                style={[
                  row,
                  {
                    gap: 14,
                    minHeight: 64,
                    paddingVertical: 10,
                    paddingHorizontal: inset(),
                    ...pane("bar"),
                    borderBottomWidth: 1,
                    borderColor: ink.rule,
                  },
                ]}
              >
                {p.children}
              </View>
            </View>
          )
          : null}
      </>
    ),
  };
}

// A scrolling page whose hero collapses into a compact header.
/** A value for how far the page scrolled, from where it was left. */
export const pageScroll = () => createAnimatedValue(untracked(current).offsets.page ?? 0);

export function CollapsingPage(p: {
  at: number;
  bar: JSX.Element;
  /** A picture behind the header and the whole window. It softens as the page scrolls. */
  art?: () => Art | undefined;
  /** What shows blurred where there is no such picture, such as a cover. */
  glow?: () => Art | undefined;
  /** What stays in view where the window crops the picture. */
  position?: string;
  /** The buttons take their color from these pictures. */
  tone?: readonly (Art | null | undefined)[];
  /** The picture under the header alone, where it changes. The blurred one stays `art`. */
  scene?: () => Art | undefined;
  /** How far the page scrolled, for a page that moves something along. */
  y?: AnimatedValue;
  /** Whether the header is in sight, at each change. */
  onHeader?: (shown: boolean) => void;
  children: JSX.Element;
}) {
  const y = untracked(() => p.y) ?? pageScroll();
  const { art, at, glow, position, scene } = untracked(() => ({
    art: p.art,
    scene: p.scene,
    at: p.at,
    glow: p.glow,
    position: p.position,
  }));
  if (art) {
    useBackdrop(
      () => art() ?? glow?.(),
      { art: scene ?? art, y, position, end: () => at, shaded: true },
    );
  }
  const bar = collapseBar({
    y,
    at: p.at,
    children: <ArtTone from={p.tone ?? []}>{p.bar}</ArtTone>,
  });
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Page
        flush
        scrollValue={y}
        onOffset={(offset) => {
          bar.onOffset(offset);
          p.onHeader?.(offset < at);
        }}
      >
        <ArtTone from={p.tone ?? []}>{p.children}</ArtTone>
      </Page>
      {bar.view}
    </View>
  );
}

export function Cinema(
  p: {
    item?: ScreenTitle;
    art?: Art;
    /** Art for the blurred page behind when there is none for the top. */
    glow?: Art;
    bar?: JSX.Element;
    /** Moves over the artwork, under the shades that keep the text readable. */
    picture?: JSX.Element;
    /** The banner on Home has a height of its own. */
    featured?: boolean;
    onOffset?: (offset: number) => void;
    children: JSX.Element;
  },
) {
  const start = untracked(current).offsets.page ?? 0;
  const y = createAnimatedValue(start);
  const end = () => heroHeight(p.featured);
  useBackdrop(() => p.art ?? (p.item ? landscape(p.item) : p.glow));
  const backdrop = useArt(() => p.art ?? p.item?.backdrop);
  // Home shows many titles, and its banner colors its own buttons.
  const tone = () => p.featured ? [] : [p.item?.poster, p.art, p.item?.backdrop, p.glow];
  const bar = p.bar
    ? collapseBar({ y, at: 380, children: <ArtTone from={tone()}>{p.bar}</ArtTone> })
    : undefined;
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          position: "absolute",
          top: -(barHeight + (splitBar() ? 48 : 0)),
          bottom: 0,
          left: 0,
          // As wide as the window, so that it goes on under the queue beside the page.
          width: windowSize().width,
          pointerEvents: "none",
        }}
      >
        {/* One layer, so that the picture and its shades end together. */}
        <HeroLayer y={y} end={end}>
          {backdrop() ? <Image src={backdrop()} style={[fill, { objectFit: "cover" }]} /> : null}
          <View style={fill}>{p.picture}</View>
          <HeroShade />
        </HeroLayer>
      </View>
      <Page
        flush
        scrollValue={y}
        onOffset={(offset) => {
          bar?.onOffset(offset);
          p.onOffset?.(offset);
        }}
      >
        <ArtTone from={tone()}>{p.children}</ArtTone>
      </Page>
      {bar?.view}
    </View>
  );
}

/** Movies > collection, or TV: what stands above a title's page. */
export function titlePath(entry: ScreenTitle): PathPart[] {
  if (entry.kind !== "movie") {
    return [sectionPart("TV")];
  }
  const collection = entry.collection && entry.collectionId
    ? { id: entry.collectionId, name: entry.collection }
    : undefined;
  return [
    sectionPart("Movies"),
    ...(collection
      ? [{
        id: "title-collection",
        label: collection.name,
        open: () =>
          openLibrary({
            group: "movies",
            collection: collection.id,
            collection_label: collection.name,
          }),
      }]
      : []),
  ];
}

function eyebrow(entry: ScreenTitle) {
  if (entry.kind === "movie") return [t("Movie"), entry.collection].filter(Boolean).join("  ·  ");
  return [
    entry.kind === "anime" ? t("Anime") : t("Series"),
    entry.network,
    fromServer(entry.status),
  ].filter(
    Boolean,
  ).join(
    "  ·  ",
  );
}

/** The line above the title. A title's own page has the path there. */
function Eyebrow(p: { item: ScreenTitle; featured: boolean; label?: string }) {
  const tone = toneScope();
  const style = [type.mono, { color: tone().accent }];
  // The path names the kind; a series adds where it runs and whether it goes on.
  const rest = () =>
    p.item.kind === "movie"
      ? (p.item.collectionId ? "" : p.item.collection ?? "")
      : [p.item.kind === "anime" ? t("Anime") : "", p.item.network, fromServer(p.item.status)]
        .filter(Boolean)
        .join("  ·  ");
  return (
    <View testID="hero-eyebrow">
      {p.featured
        ? (
          <View style={{ height: pathHeight, justifyContent: "center" }}>
            <Text style={[...style, { numberOfLines: 1 }]}>
              {capitals((p.label ?? t("Featured")) + "  ·  " + eyebrow(p.item))}
            </Text>
          </View>
        )
        : (
          <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
            <View
              // On a phone the path stands on the picture, and dark words need a light ground.
              style={handheld() && light()
                ? { paddingHorizontal: 12, borderRadius: radius.round, backgroundColor: ink.glass }
                : undefined}
            >
              <Path parts={titlePath(p.item)} accent={tone().accent} />
            </View>
            {rest() ? <Text style={[type.mono, { fontSize: 10 }]}>{capitals(rest())}</Text> : null}
          </View>
        )}
    </View>
  );
}

export interface HeroPlayback {
  subtitle: string;
  action?: {
    label: string;
    shortLabel: string;
    detail?: string;
    play: () => void;
    restart?: () => void;
  };
}

/** Whether the row of buttons has room for words on the watched button. */
const roomy = () => windowSize().width >= 1240;

/** The height of a title's logo, or of its name in the banner. */
const titleHeight = () => low() ? 64 : compact() ? 88 : 132;
/** The height of so many lines of text. */
const lines = (n: number) => n * 22 * Math.max(1, fontScale());
/** Whether the banner says as much as the title's page, so that both look the same. In a lower
 * window it leaves out the tagline and a line of text, to keep the rows in sight. */
const roomForAll = () => !compact() && !low() && windowSize().height >= 860;
const fullBanner = () => roomForAll() && bannerHeight() !== "low";
/** What the parts of the banner take together. Text lines and the name keep their room. */
const bannerParts = (full: boolean) =>
  titleHeight() + lines(full ? 8 : 6) + (low() ? 126 : compact() ? 282 : full ? 202 : 188);
/** The width of the poster, on Home and on the title's own page. */
export const heroPosterWidth = () => Math.min(220, width() * 0.15);

/** The least height of the top of a title's page, or of the banner on Home. */
export const heroHeight = (featured = false) => {
  const height = low()
    ? windowSize().height * 0.49
    : compact()
    ? 450
    : Math.min(510, Math.max(382, windowSize().height * 0.49));
  if (!featured) return Math.round(roomForAll() ? Math.max(bannerParts(true), height) : height);
  // The rows below stay where they are, whichever title the banner shows.
  const chosen = height * { low: 0.8, normal: 1, tall: 1.25 }[bannerHeight()];
  return Math.round(Math.max(bannerParts(fullBanner()), chosen));
};

export function Hero(p: {
  item: ScreenTitle;
  index?: number;
  count?: number;
  select?: (index: number) => void;
  file?: MediaFile;
  chooseFile?: (file: MediaFile) => void;
  actions?: JSX.Element;
  playback?: HeroPlayback;
  /** The episode to play, in place of the title's own next one. */
  episode?: Episode;
  /** The word before the kind of title in the banner. */
  label?: string;
}) {
  const tone = toneScope();
  const item = () => p.item;
  const next = computed(() => {
    if (p.episode) return movieItem(item(), p.episode);
    const n = nextItem(item());
    return p.file && item().kind === "movie" ? movieItem(item(), undefined, p.file) : n;
  });
  // The server's resume point for the movie or the episode it picked.
  const at = computed(() => resumeAt(next()));
  const playable = () => canPlay(item(), next(), p.file);
  const resumed = () => at() > 0;
  const tag = computed(() => {
    const v = item();
    if (v.kind === "movie") {
      const runtime = v.server?.runtime_minutes ?? p.file?.minutes ?? v.minutes;
      return runtime ? minutes(runtime) : "";
    }
    if (p.episode) return p.episode.minutes ? minutes(p.episode.minutes) : "";
    const count = v.server?.children ?? v.total?.seasons ?? v.seasons.length;
    return count ? plural(count, "{n} season", "{n} seasons") : "";
  });
  const featured = !!p.select;
  const action = () => p.playback?.action;
  const subtitle = () =>
    p.playback?.subtitle ??
      (next().episode && (!featured || resumed() || p.episode) ? next().subtitle : "");
  // Keep the title in text. A banner or a cutout need not contain its name.
  const illustration = () => {
    const title = item();
    if (featured || title.backdrop || title.logo || p.episode) return;
    return title.server?.artwork?.clearart || title.server?.artwork?.banner;
  };
  const poster = () => !item().backdrop && !illustration() && !!item().poster;
  const heroH = () => heroHeight(featured);
  const full = () => !featured || fullBanner();
  // A swipe to the side brings the next title of the banner.
  const swipe = p.select && untracked(handheld)
    ? PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) < 40 && Math.abs(g.vx) < 400) return;
        const count = p.count || 1;
        p.select!(((p.index ?? 0) + (g.dx < 0 ? 1 : -1) + count) % count);
      },
      onPanResponderTerminationRequest: () => false,
    }).panHandlers
    : {};
  return (
    <View
      {...swipe}
      style={{
        minHeight: heroH(),
        justifyContent: "flex-end",
        paddingTop: low() ? 14 : compact() && !poster() && !illustration() ? 150 : 38,
        paddingBottom: compact() || low() ? 12 : 29,
      }}
    >
      {illustration()
        ? (
          <View
            testID="hero-illustration"
            style={{
              alignSelf: "center",
              width: "90%",
              maxWidth: 620,
              height: item().server?.artwork?.clearart ? (compact() ? 150 : 190) : 88,
              marginBottom: 18,
            }}
          >
            <ArtView src={illustration()} transparent fit="contain" empty={() => <View />} />
          </View>
        )
        : null}
      {poster()
        ? (
          <View
            style={{
              position: compact() ? "relative" : "absolute",
              alignSelf: "center",
              bottom: compact() ? 0 : 30,
              right: compact() ? 0 : inset() * 2,
              width: compact() ? 145 : Math.min(width() * 0.22, heroH() * 0.56),
              aspectRatio: 2 / 3,
              marginBottom: compact() ? 24 : 0,
            }}
          >
            <ArtView src={item().poster} radius={radius.card} glows />
          </View>
        )
        : null}
      <View style={[row, { paddingHorizontal: inset(), gap: 34, alignItems: "flex-end" }]}>
        {!compact() && (item().backdrop || illustration()) && item().poster
          ? (
            <View
              testID="hero-poster"
              style={{ width: heroPosterWidth(), aspectRatio: 2 / 3 }}
            >
              {featured
                ? <ArtView src={item().poster} radius={radius.card} glows />
                : <Enlarge src={item().poster} name={item().title} radius={radius.card} />}
            </View>
          )
          : null}
        <View
          style={{ flex: 1, minWidth: 0, gap: low() ? 10 : 16, alignItems: "flex-start" }}
        >
          <Eyebrow item={item()} featured={featured} label={p.label} />
          {item().logo
            ? (
              <View
                testID="hero-title"
                accessible
                accessibilityLabel={item().title}
                role="header"
                style={{
                  width: Math.min(width() * 0.74, 365),
                  height: titleHeight(),
                  marginBottom: -4,
                  filter: ink.logoContrast,
                }}
              >
                <ArtView
                  transparent
                  src={item().logo}
                  empty={() => (
                    <View style={{ width: "100%", height: "100%", justifyContent: "flex-end" }}>
                      <Text
                        style={[type.display, {
                          fontSize: compact() ? 30 : 40,
                          numberOfLines: compact() ? 2 : 3,
                        }]}
                      >
                        {item().title}
                      </Text>
                    </View>
                  )}
                  fit="contain"
                  position="left center"
                />
              </View>
            )
            : (
              <Text
                role="header"
                style={[type.display, {
                  maxWidth: compact() ? "100%" : "65%",
                  // The banner has room for two lines of a name.
                  ...(featured && { numberOfLines: 2 }),
                  fontSize: featured && low()
                    ? 26
                    : item().title.length > 50
                    ? (compact() ? 26 : 36)
                    : compact()
                    ? 35
                    : 49,
                }]}
              >
                {item().title}
              </Text>
            )}
          <View
            testID="hero-facts"
            style={[row, { gap: 11, flexWrap: "wrap", minHeight: lines(1) }]}
          >
            {item().year ? <Text style={type.label}>{item().year}</Text> : null}
            {item().rating
              ? (
                <Text
                  style={[
                    type.time,
                    {
                      borderRadius: 4,
                      borderColor: ink.track,
                      borderWidth: 1,
                      paddingHorizontal: 6,
                      paddingVertical: 2,
                    },
                  ]}
                >
                  {item().rating}
                </Text>
              )
              : null}
            {tag() ? <Text style={type.label}>{tag()}</Text> : null}
            {item().genres.length && tag() ? <Text style={type.meta}>•</Text> : null}
            {item().genres.length
              ? (
                <View style={[row, { gap: 9 }]}>
                  <Each of={item().genres.slice(0, compact() ? 1 : featured ? 2 : 3)}>
                    {(genre, i) => (
                      <View style={[row, { gap: 9 }]}>
                        {i() ? <Text style={type.meta}>·</Text> : null}
                        <Tap
                          label={t("Browse {genre}", { genre: genre() })}
                          press={() =>
                            openLibrary({
                              group: item().kind === "movie" ? "movies" : "tv",
                              genre: genre(),
                            })}
                          hover={{ opacity: 0.7 }}
                        >
                          <Text style={[type.label, { color: ink.secondary }]}>{genre()}</Text>
                        </Tap>
                      </View>
                    )}
                  </Each>
                </View>
              )
              : null}
          </View>
          {full() && item().tagline
            ? (
              <Text
                style={[type.body, {
                  fontSize: 17,
                  fontStyle: "italic",
                  ...(featured && { numberOfLines: 1 }),
                  color: ink.text,
                  opacity: 0.8,
                }]}
              >
                {item().tagline}
              </Text>
            )
            : null}
          <View
            testID="hero-text"
            style={{ gap: low() ? 10 : 16 }}
          >
            <Text
              style={[
                type.body,
                {
                  maxWidth: compact() ? "100%" : Math.min(600, width() * 0.48),
                  // The episode takes the place of two lines in the banner.
                  numberOfLines: (full() ? 5 : 4) - (featured && subtitle() ? 2 : 0),
                },
              ]}
            >
              {item().summary}
            </Text>
            {subtitle()
              ? (
                <Text style={[type.label, featured ? { numberOfLines: 1 } : {}]}>
                  {subtitle()}
                </Text>
              )
              : null}
          </View>
          <View
            style={[
              row,
              { gap: 10, marginTop: 4, flexWrap: "wrap" },
              handheld() && { alignSelf: "stretch" },
            ]}
          >
            {action()
              ? (
                <Button
                  wide
                  id="hero-play"
                  label={action()!.label}
                  detail={action()!.detail}
                  icon="play"
                  primary
                  press={() => action()?.play()}
                />
              )
              : !p.playback
              ? (
                <Button
                  wide
                  id="hero-play"
                  disabled={!playable()}
                  label={!playable()
                    ? t("Unavailable")
                    : resumed()
                    ? t("Resume at {at}", { at: time(at()) })
                    : next().episode
                    ? t("Play episode")
                    : t("Play")}
                  detail={next().episode
                    ? capitals(episodeLabel(next())) || undefined
                    : resumed() || !tag() || !playable()
                    ? undefined
                    : capitals(tag())}
                  icon="play"
                  primary
                  press={() => playVideo(item(), next())}
                />
              )
              : null}
            {featured && handheld()
              ? (
                <Circle
                  id="hero-info"
                  label={t("More info")}
                  icon="info"
                  filled
                  press={() => openTitle(item())}
                />
              )
              : featured
              ? (
                <Button
                  id="hero-info"
                  label={t("More info")}
                  icon="info"
                  press={() => openTitle(item())}
                />
              )
              : action()?.restart
              ? (
                <Button
                  label={t("Play from start")}
                  icon="restart"
                  press={() => action()?.restart?.()}
                />
              )
              : !p.playback && resumed() && playable()
              ? (
                <Button
                  label={t("Play from start")}
                  icon="restart"
                  press={() => playVideo(item(), next(), true)}
                />
              )
              : null}
            {!featured
              ? roomy()
                ? (
                  <Button
                    id="watched"
                    label={isWatched(item()) ? t("Mark as unwatched") : t("Mark as watched")}
                    icon="check"
                    selected={isWatched(item())}
                    press={() => toggleWatched(item())}
                  />
                )
                : (
                  <Circle
                    id="watched"
                    label={isWatched(item()) ? t("Mark as unwatched") : t("Mark as watched")}
                    icon="check"
                    selected={isWatched(item())}
                    filled
                    press={() => toggleWatched(item())}
                  />
                )
              : null}
            <ListButton titleId={item().id} titleName={item().title} />
            {!featured && item().clips?.length && handheld()
              ? (
                <Circle
                  id="trailer"
                  label={t("Trailer")}
                  icon="movie"
                  filled
                  press={() => void openUrl(watchUrl(item().clips![0]))}
                />
              )
              : !featured && item().clips?.length
              ? (
                <Button
                  id="trailer"
                  label={t("Trailer")}
                  icon="movie"
                  press={() => void openUrl(watchUrl(item().clips![0]))}
                />
              )
              : null}
            {p.actions ?? null}
          </View>
          {!featured && !item().server && p.chooseFile && (item().files?.length ?? 0) > 1
            ? (
              <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
                <Text style={[type.mono, { marginRight: 4 }]}>{capitals(t("Edition"))}</Text>
                <Each of={item().files!} key={(f) => f.id}>
                  {(f) => (
                    <Tap
                      depth="raised"
                      id={"edition-" + f().id}
                      label={t("{edition} edition", { edition: f().edition ?? t("Default") })}
                      selected={f().id === p.file?.id}
                      press={() => p.chooseFile!(f())}
                      style={[
                        row,
                        {
                          gap: 7,
                          height: 36,
                          paddingHorizontal: 13,
                          borderRadius: radius.round,
                          backgroundColor: f().id === p.file?.id ? tone().selected : ink.glass,
                        },
                      ]}
                    >
                      <Text
                        style={[type.label, {
                          fontSize: 13,
                          color: f().id === p.file?.id ? tone().accent : ink.text,
                        }]}
                      >
                        {f().edition ?? t("Default")}
                      </Text>
                      {f().minutes
                        ? <Text style={[type.meta, { fontSize: 12 }]}>{minutes(f().minutes!)}</Text>
                        : null}
                    </Tap>
                  )}
                </Each>
              </View>
            )
            : null}
        </View>
      </View>
      {p.select ? <HeroPager index={p.index} count={p.count} select={p.select} /> : null}
    </View>
  );
}
