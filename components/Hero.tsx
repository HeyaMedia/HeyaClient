import {
  type AnimatedValue,
  computed,
  createAnimatedValue,
  Image,
  type JSX,
  openUrl,
  signal,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import { MenuButton } from "nsh/base";
import { Icon } from "./Icon";
import type { ServerItem } from "../api/library";
import { useArt } from "../api/artwork";
import { useBackdrop } from "./Backdrop";
import { Page } from "./Layout";
import type { Art, MediaFile, ScreenTitle, Series } from "../model";
import { landscape, minutes, movieItem, seriesEpisodes, time } from "../library";
import { watchUrl } from "./Details";
import {
  canPlay,
  current,
  episodeLabel,
  isWatched,
  nextItem,
  openLibrary,
  openTitle,
  playRandom,
  playVideo,
  resumeAt,
} from "../store";
import { barHeight, compact, fill, ink, inset, radius, row, splitBar, type, width } from "../theme";
import { toggleWatched } from "./Cards";
import { ArtView, Button, Circle, Save, Tap } from "./Controls";
import { Enlarge } from "./Enlarge";

// The server supplies the available versions. Automatic leaves selection to
// the playback planner, including its device and saved-file preferences.
export function VersionPicker(p: {
  versions: NonNullable<ServerItem["video_versions"]>;
  choose: (fileId?: string) => void;
}) {
  const page = untracked(current);
  const selected = signal(page.edition);
  const choice = () => p.versions.find((v) => v.file_id === selected());
  return (
    <MenuButton
      testID="video-versions"
      accessibilityLabel={"Video version, " + (choice()?.label ?? "Automatic")}
      items={[
        { id: "auto", label: "Automatic", checked: !choice() },
        ...p.versions.map((v) => ({
          id: v.file_id,
          label: v.label,
          checked: v.file_id === selected(),
        })),
      ]}
      onSelect={(event) => {
        const id = event.id === "auto" ? undefined : event.id;
        p.choose(id);
        page.edition = id;
        selected.set(id);
      }}
      style={[row, {
        gap: 10,
        paddingHorizontal: 16,
        minHeight: 44,
        maxWidth: "100%",
        backgroundColor: ink.glass,
        borderRadius: radius.round,
      }]}
      hoverStyle={{ backgroundColor: ink.hover }}
    >
      <Text style={[type.label, { fontSize: 13, flexShrink: 1, numberOfLines: 1 }]}>
        {choice()?.label ?? `${p.versions.length} versions · Automatic`}
      </Text>
      <Icon name="sort" size={14} color={ink.accent} />
    </MenuButton>
  );
}

// A compact header that fades in once the hero scrolls away. It ignores
// the pointer until it shows, so the hero's controls stay reachable.
export function CollapseBar(p: { y: AnimatedValue; at: number; children: JSX.Element }) {
  const start = untracked(current).offsets.page ?? 0;
  // Mount once the fade starts, so a hidden bar adds no duplicate controls
  // to the focus order or the accessibility tree.
  const mounted = signal(start > p.at - 90);
  const open = signal(start > p.at - 40);
  const shown = p.y.interpolate({
    inputRange: [p.at - 90, p.at - 20],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  return {
    onOffset: (y: number) => {
      mounted.set(y > p.at - 90);
      open.set(y > p.at - 40);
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
                    backgroundColor: ink.bar,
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
export function CollapsingPage(p: { at: number; bar: JSX.Element; children: JSX.Element }) {
  const y = createAnimatedValue(untracked(current).offsets.page ?? 0);
  const bar = CollapseBar({ y, at: p.at, children: p.bar });
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Page flush scrollValue={y} onOffset={bar.onOffset}>
        {p.children}
      </Page>
      {bar.view}
    </View>
  );
}

export function CompactTitle(p: {
  title: string;
  subtitle?: string;
  art?: Art;
  shape?: "poster" | "square" | "round" | "wide";
}) {
  const shape = p.shape ?? "poster";
  return (
    <View style={[row, { gap: 12, flex: 1, minWidth: 0 }]}>
      {p.art
        ? (
          <View
            style={{
              height: 44,
              aspectRatio: shape === "poster" ? 2 / 3 : shape === "wide" ? 16 / 9 : 1,
            }}
          >
            <ArtView src={p.art} radius={shape === "round" ? 22 : 6} />
          </View>
        )
        : null}
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.title, { fontSize: 16, numberOfLines: 1 }]}>{p.title}</Text>
        {p.subtitle
          ? <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{p.subtitle}</Text>
          : null}
      </View>
    </View>
  );
}

// Both layers use one crop. Only opacity follows the scroll on the UI thread.
export function Cinema(
  p: { item: ScreenTitle; art?: Art; bar?: JSX.Element; children: JSX.Element },
) {
  const y = createAnimatedValue(untracked(current).offsets.page ?? 0);
  const sharp = y.interpolate({ inputRange: [0, 300], outputRange: [1, 0] });
  const dim = y.interpolate({ inputRange: [0, 300], outputRange: [0, 0.64] });
  const backdrop = useArt(() => p.art ?? p.item.backdrop);
  useBackdrop(() => p.art ?? landscape(p.item));
  const bar = p.bar ? CollapseBar({ y, at: 380, children: p.bar }) : undefined;
  return (
    <View style={{ flex: 1 }}>
      <View
        style={[fill, {
          top: -(barHeight + (splitBar() ? 48 : 0)),
          overflow: "hidden",
          pointerEvents: "none",
        }]}
      >
        {backdrop()
          ? (
            <View style={[fill, { maskImage: ink.ambientMask, opacity: sharp }]}>
              <Image src={backdrop()} style={[fill, { objectFit: "cover" }]} />
            </View>
          )
          : null}
        <View style={[fill, { backgroundImage: compact() ? ink.narrowFade : ink.ambientSide }]} />
        <View style={[fill, { backgroundImage: ink.ambientDim }]} />
        <View style={[fill, { backgroundColor: ink.page, opacity: dim }]} />
      </View>
      <Page flush scrollValue={y} onOffset={bar?.onOffset}>
        {p.children}
      </Page>
      {bar?.view}
    </View>
  );
}

function eyebrow(t: ScreenTitle) {
  if (t.kind === "movie") return ["Movie", t.collection].filter(Boolean).join("  ·  ");
  return [t.kind === "anime" ? "Anime" : "Series", t.network, t.status].filter(Boolean).join(
    "  ·  ",
  );
}

/** The line above the title. On a film's own page its collection opens the whole of it. */
function Eyebrow(p: { item: ScreenTitle; featured: boolean }) {
  const style = [type.mono, { color: ink.accent }];
  const collection = () => {
    const t = p.item;
    return !p.featured && t.kind === "movie" && t.collection && t.collectionId
      ? { id: t.collectionId, name: t.collection }
      : undefined;
  };
  return (
    <>
      {collection()
        ? (
          <View style={[row, { gap: 6 }]}>
            <Text style={style}>MOVIE</Text>
            <Text style={style}>·</Text>
            <Tap
              id="title-collection"
              label={"Open " + collection()!.name}
              press={() =>
                openLibrary({
                  group: "movies",
                  collection: collection()!.id,
                  collection_label: collection()!.name,
                })}
              style={[row, {
                gap: 4,
                marginVertical: -5,
                paddingVertical: 5,
                paddingHorizontal: 7,
                borderRadius: radius.button,
              }]}
            >
              <Text style={style}>{collection()!.name.toUpperCase()}</Text>
              <Icon name="right" size={12} color={ink.accent} />
            </Tap>
          </View>
        )
        : (
          <Text style={style}>
            {((p.featured ? "Featured  ·  " : "") + eyebrow(p.item)).toUpperCase()}
          </Text>
        )}
    </>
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

export function Hero(p: {
  item: ScreenTitle;
  index?: number;
  count?: number;
  select?: (index: number) => void;
  file?: MediaFile;
  chooseFile?: (file: MediaFile) => void;
  actions?: JSX.Element;
  playback?: HeroPlayback;
}) {
  const item = () => p.item;
  const next = computed(() => {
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
    const count = v.server?.children ?? v.total?.seasons ?? v.seasons.length;
    return count ? count + " season" + (count === 1 ? "" : "s") : "";
  });
  const featured = !!p.select;
  const action = () => p.playback?.action;
  const subtitle = () =>
    p.playback?.subtitle ?? (next().episode && (!featured || resumed()) ? next().subtitle : "");
  const poster = () => !item().backdrop && !!item().poster;
  const heroH =
    () => (compact() ? 450 : Math.round(Math.min(510, Math.max(382, windowSize().height * 0.49))));
  // A narrow hero has no room for the pager beside its buttons.
  const stacked = () => width() < 1000;
  const pick = (delta: number) => p.select?.(((p.index ?? 0) + delta + p.count!) % p.count!);
  return (
    <View
      style={{
        minHeight: heroH(),
        justifyContent: "flex-end",
        paddingTop: compact() && !poster() ? 150 : 52,
        paddingBottom: compact() ? 12 : 29,
      }}
    >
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
            <ArtView src={item().poster} radius={radius.card} />
          </View>
        )
        : null}
      <View style={[row, { paddingHorizontal: inset(), gap: 34, alignItems: "flex-end" }]}>
        {!compact() && item().backdrop && item().poster
          ? (
            <View
              style={{ width: Math.min(featured ? 200 : 220, width() * 0.15), aspectRatio: 2 / 3 }}
            >
              {featured
                ? <ArtView src={item().poster} radius={radius.card} />
                : <Enlarge src={item().poster} name={item().title} radius={radius.card} />}
            </View>
          )
          : null}
        <View style={{ flex: 1, minWidth: 0, gap: 16, alignItems: "flex-start" }}>
          <Eyebrow item={item()} featured={featured} />
          {item().logo
            ? (
              <View
                accessible
                accessibilityLabel={item().title}
                role="header"
                style={{
                  width: Math.min(width() * 0.74, 365),
                  height: compact() ? 88 : 132,
                  marginBottom: -4,
                  filter: ink.logoContrast,
                }}
              >
                <ArtView
                  transparent
                  src={item().logo}
                  fallback={item().title}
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
                  fontSize: compact() ? 35 : 49,
                }]}
              >
                {item().title}
              </Text>
            )}
          <View style={[row, { gap: 11, flexWrap: "wrap" }]}>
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
                          label={"Browse " + genre()}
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
          {!featured && item().tagline
            ? (
              <Text
                style={[type.body, {
                  fontSize: 17,
                  fontStyle: "italic",
                  color: ink.text,
                  opacity: 0.8,
                }]}
              >
                {item().tagline}
              </Text>
            )
            : null}
          <Text
            style={[
              type.body,
              {
                maxWidth: compact() ? "100%" : Math.min(featured ? 490 : 600, width() * 0.48),
                numberOfLines: featured ? 3 : 5,
              },
            ]}
          >
            {item().summary}
          </Text>
          {subtitle() ? <Text style={type.label}>{subtitle()}</Text> : null}
          <View style={[row, { gap: 10, marginTop: 4, flexWrap: "wrap" }]}>
            {action()
              ? (
                <Button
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
                  id="hero-play"
                  disabled={!playable()}
                  label={!playable()
                    ? "Unavailable"
                    : resumed()
                    ? "Resume at " + time(at())
                    : next().episode
                    ? "Play episode"
                    : "Play"}
                  detail={next().episode
                    ? episodeLabel(next()).toUpperCase() || undefined
                    : resumed() || !tag() || !playable()
                    ? undefined
                    : tag().toUpperCase()}
                  icon="play"
                  primary
                  press={() => playVideo(item(), next())}
                />
              )
              : null}
            {/* The server draws a random episode of a server series; the samples draw from their own. */}
            {!featured && item().kind !== "movie" && next().episode
              ? (
                <Circle
                  id="shuffle-episodes"
                  label="Play a random episode"
                  icon="shuffle"
                  filled
                  press={() => {
                    if (item().server) return playRandom(item() as Series);
                    const all = seriesEpisodes(item() as Series);
                    const pick = all[Math.floor(Math.random() * all.length)];
                    playVideo(item(), movieItem(item(), pick.episode), true);
                  }}
                />
              )
              : null}
            {featured
              ? (
                <Button
                  id="hero-info"
                  label="More info"
                  icon="info"
                  press={() => openTitle(item())}
                />
              )
              : action()?.restart
              ? (
                <Button
                  label="Play from start"
                  icon="restart"
                  press={() => action()?.restart?.()}
                />
              )
              : !p.playback && resumed() && playable()
              ? (
                <Button
                  label="Play from start"
                  icon="restart"
                  press={() => playVideo(item(), next(), true)}
                />
              )
              : null}
            {!featured && item().clips?.length
              ? (
                <Button
                  id="trailer"
                  label="Trailer"
                  icon="movie"
                  press={() => void openUrl(watchUrl(item().clips![0]))}
                />
              )
              : null}
            {!featured
              ? (
                <Circle
                  id="watched"
                  label={isWatched(item()) ? "Mark as unwatched" : "Mark as watched"}
                  icon="check"
                  selected={isWatched(item())}
                  filled
                  press={() => toggleWatched(item())}
                />
              )
              : null}
            <Save id={item().id} />
            {p.actions ?? null}
          </View>
          {!featured && p.chooseFile && item().server?.video_versions?.length
            ? (
              <VersionPicker
                versions={item().server!.video_versions!}
                choose={(id) => {
                  const file = item().files?.find((f) => id ? f.id === id : f.available !== false);
                  if (file) p.chooseFile?.(file);
                }}
              />
            )
            : !featured && !item().server && p.chooseFile && (item().files?.length ?? 0) > 1
            ? (
              <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
                <Text style={[type.mono, { marginRight: 4 }]}>EDITION</Text>
                <Each of={item().files!} key={(f) => f.id}>
                  {(f) => (
                    <Tap
                      id={"edition-" + f().id}
                      label={(f().edition ?? "Default") + " edition"}
                      selected={f().id === p.file?.id}
                      press={() => p.chooseFile!(f())}
                      style={[
                        row,
                        {
                          gap: 7,
                          height: 36,
                          paddingHorizontal: 13,
                          borderRadius: radius.round,
                          backgroundColor: f().id === p.file?.id ? ink.selected : ink.glass,
                        },
                      ]}
                    >
                      <Text
                        style={[type.label, {
                          fontSize: 13,
                          color: f().id === p.file?.id ? ink.accent : ink.text,
                        }]}
                      >
                        {f().edition ?? "Default"}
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
      {featured
        ? (
          <View
            style={[
              row,
              {
                gap: 10,
                position: stacked() ? "relative" : "absolute",
                alignSelf: "flex-end",
                right: inset(),
                bottom: stacked() ? 0 : 29,
                marginTop: stacked() ? 10 : 0,
              },
            ]}
          >
            <Text style={[type.mono, { color: ink.secondary, marginRight: 6 }]}>
              {String((p.index ?? 0) + 1).padStart(2, "0")}
              {" / "}
              {String(p.count ?? 0).padStart(2, "0")}
            </Text>
            <View style={row}>
              <Each of={Array.from({ length: p.count ?? 0 }, (_, i) => i)}>
                {(i) => (
                  <Tap
                    label={"Featured title " + (i() + 1)}
                    press={() => p.select?.(i())}
                    style={{ paddingHorizontal: 4, height: 44, justifyContent: "center" }}
                    hover={{ opacity: 0.7 }}
                  >
                    <View
                      style={{
                        borderRadius: 4,
                        height: 6,
                        width: p.index === i() ? 25 : 6,
                        backgroundColor: p.index === i() ? ink.onArt : ink.track,
                      }}
                    />
                  </Tap>
                )}
              </Each>
            </View>
            <Circle
              id="previous-feature"
              label="Previous featured title"
              icon="left"
              filled
              press={() => pick(-1)}
            />
            <Circle
              id="next-feature"
              label="Next featured title"
              icon="right"
              filled
              press={() => pick(1)}
            />
          </View>
        )
        : null}
    </View>
  );
}
