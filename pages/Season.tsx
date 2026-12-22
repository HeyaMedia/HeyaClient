import { computed, type JSX, List, signal, Text, untracked, View } from "nsh";
import type { Episode, Season, Series } from "../model";
import { landscape, longDate, movieItem, type Playable, time } from "../library";
import {
  canPlay,
  current,
  episodeLabel,
  itemWatched,
  markItemWatched,
  markSeasonWatched,
  openEpisode,
  openSeason,
  openSection,
  openTitle,
  playedFraction,
  playVideo,
  positions,
  resumeAt,
  seasonNext,
  seasonWatched,
  videoItem,
} from "../store";
import {
  center,
  compact,
  ink,
  inset,
  radius,
  reduceMotion,
  reduceTransparency,
  row,
  type,
  width,
} from "../theme";
import { EditItem, EditItemButton } from "./admin/EditItem";
import { AddToListButton } from "./Lists";
import { SubtitlesButton } from "./Subtitles";
import { RefreshButton } from "./admin/FixMatch";
import { adminActivityStatus } from "../api/events";
import { Action, Actions, Divider, MoreActions, watchedNotice } from "../components/Cards";
import { ArtView, Button, Circle, Empty, Save, Tap } from "../components/Controls";
import { Enlarge } from "../components/Enlarge";
import { Cinema, CompactTitle, VersionPicker } from "../components/Hero";
import { Icon } from "../components/Icon";
import { type Cell, Ledger, Section } from "../components/Details";
import { Rail } from "../components/Layout";
import { detailOf, latest as record } from "../api/catalog";
import { SeeAll } from "../components/BrowseControls";
import { detailPlayback } from "./videoDetailPlayback";

type Toned = { tone?: string; server?: { id?: string; tone?: string } };

function parseHex(color: string): [number, number, number] | undefined {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color.trim());
  if (!match) return undefined;
  return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)];
}

function luminance(hex: string): number | undefined {
  const rgb = parseHex(hex);
  if (!rgb) return undefined;
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === undefined || lb === undefined) return 0;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Returns the title's optional tone color when it passes 4.5:1 contrast on both `ink.surface` and `ink.onPrimary`. */
export function toneOf(item: Toned | string | undefined): string | undefined {
  const raw = typeof item === "string" ? item : (item?.tone ?? item?.server?.tone);
  if (!raw || !parseHex(raw)) return undefined;
  const normalized = raw.trim().toLowerCase();
  return contrastRatio(normalized, ink.surface) >= 4.5 &&
      contrastRatio(normalized, ink.onPrimary) >= 4.5
    ? normalized
    : undefined;
}

export function titleTone(item: Toned | string | undefined): string {
  return toneOf(item) ?? ink.accent;
}

function ToneProgress(p: { fraction: number; color?: string }) {
  return (
    <View style={{ backgroundColor: ink.track, height: 4, borderRadius: 2, overflow: "hidden" }}>
      <View
        style={{
          width: `${Math.min(1, Math.max(0, p.fraction)) * 100}%` as const,
          height: 4,
          backgroundColor: p.color ?? ink.primary,
          borderRadius: 2,
        }}
      />
    </View>
  );
}

const seasonName = (n: number) => (n ? "Season " + n : "Specials");
const pad = (n: number) => String(n).padStart(2, "0");
// A server episode shows its record's progress; a sample its position.
const at = resumeAt;
const watched = itemWatched;
const started = (item: Playable) => resumeAt(item) > 0;
// Without a known duration, the place itself says how far the viewer got.
const minutesLeft = (item: Playable) =>
  item.duration > at(item)
    ? Math.ceil((item.duration - at(item)) / 60) + " min left"
    : "At " + time(at(item));

function toggleEpisodeWatched(item: Playable) {
  const on = !watched(item);
  watchedNotice(on ? "Marked watched" : "Marked unwatched", markItemWatched(item, on));
}
function aired(episodes: Episode[]) {
  const dates = episodes.map((e) => e.aired).filter(Boolean) as string[];
  if (!dates.length) return "";
  const first = longDate(dates[0]);
  const last = longDate(dates[dates.length - 1]);
  return first === last ? first : first + " – " + last;
}
function seasonOf(series: Series, episode: Episode) {
  return series.seasons.find((s) => s.episodes.some((e) => e.id === episode.id))!;
}
// One row per episode. The row opens the episode; the button plays it.
/** `context` is the season when its own page lists it: playing from there stops at the season's end. */
export function EpisodeRows(p: {
  series: Series;
  season: Season;
  episodes?: Episode[];
  context?: Season;
  loadMore?: () => void;
}) {
  const episodes = () => p.episodes ?? p.season.episodes;
  const accent = () => titleTone(p.series);
  const progressColor = () => toneOf(p.series);
  const upNextId = computed(() => seasonNext(p.series, p.season)?.episode?.id);
  const editing = signal<Episode | null>(null);
  const episodeRow = (ep: () => Episode, i: () => number) => {
    const item = () => videoItem(p.series, ep());
    const isWatched = () => watched(item());
    const isStarted = () => started(item());
    const isUpNext = () => upNextId() === ep().id;
    const playable = () => ep().server?.playable !== false;
    const menuActions = () => (
      <>
        {playable()
          ? (
            <>
              <Action
                icon="play"
                label={isStarted() ? "Resume" : "Play"}
                run={() => playVideo(p.series, item(), false, p.context)}
              />
              <Action
                icon="restart"
                label="Play from start"
                run={() => playVideo(p.series, item(), true, p.context)}
              />
              <Divider />
            </>
          )
          : null}
        <Action
          icon="info"
          label="Open"
          run={() => openEpisode(p.series, ep())}
        />
        <Divider />
        <Action
          icon="check"
          label={isWatched() ? "Mark as unwatched" : "Mark as watched"}
          run={() => toggleEpisodeWatched(item())}
        />
        {ep().server && adminActivityStatus() !== "idle"
          ? <Action icon="edit" label="Edit" run={() => editing.set(ep())} />
          : null}
      </>
    );
    const rowView = (
      <View
        style={[
          row,
          {
            gap: 4,
            borderTopWidth: i() && !isUpNext() ? 1 : 0,
            borderColor: ink.rule,
            borderRadius: isUpNext() ? radius.card : 0,
            overflow: isUpNext() ? "hidden" : undefined,
            backgroundColor: isUpNext() ? ink.selected : ink.clear,
            alignItems: "center",
          },
        ]}
      >
        {isUpNext()
          ? (
            <View
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                bottom: 0,
                width: 3,
                backgroundColor: accent(),
              }}
            />
          )
          : null}
        <Tap
          id={"episode-" + ep().id}
          label={(isUpNext() ? "Up next: " : "") +
            "Open " +
            item().subtitle +
            (isWatched() ? ", watched" : "")}
          press={() => openEpisode(p.series, ep())}
          style={[
            row,
            {
              flex: 1,
              minWidth: 0,
              paddingVertical: 12,
              paddingHorizontal: 8,
              gap: compact() ? 12 : 16,
              borderRadius: radius.card,
              alignItems: "flex-start",
            },
          ]}
        >
          {!compact()
            ? (
              <Text
                style={[
                  type.figure,
                  {
                    width: 34,
                    fontSize: 21,
                    color: isUpNext() ? accent() : isWatched() ? ink.muted : ink.secondary,
                    paddingTop: 2,
                  },
                ]}
              >
                {pad(ep().number)}
              </Text>
            )
            : null}
          <View
            style={{
              width: compact() ? 96 : 184,
              aspectRatio: 16 / 9,
              borderRadius: radius.art,
              overflow: "hidden",
            }}
          >
            <ArtView src={ep().still ?? landscape(p.series)} radius={radius.art} />
            {isStarted()
              ? (
                <View
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    padding: 6,
                    backgroundImage: ink.bottom,
                  }}
                >
                  <ToneProgress fraction={playedFraction(item()) ?? 0} color={progressColor()} />
                </View>
              )
              : null}
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 6, paddingTop: 2 }}>
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              <Text
                style={[
                  type.title,
                  {
                    fontSize: 16,
                    flexShrink: 1,
                    color: isWatched() ? ink.secondary : ink.text,
                  },
                ]}
              >
                {compact() ? ep().number + ". " + ep().title : ep().title}
              </Text>
              {isUpNext()
                ? (
                  <View
                    testID={"up-next-" + ep().id}
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 2,
                      borderRadius: 4,
                      backgroundColor: accent(),
                    }}
                  >
                    <Text
                      style={[
                        type.mono,
                        { fontSize: 10, color: ink.onPrimary, letterSpacing: 1 },
                      ]}
                    >
                      UP NEXT
                    </Text>
                  </View>
                )
                : null}
              {isWatched()
                ? (
                  <View
                    testID={"watched-tick-" + ep().id}
                    accessible
                    accessibilityLabel="Watched"
                    style={[
                      center,
                      { width: 22, height: 22, borderRadius: 11, backgroundColor: ink.goodWash },
                    ]}
                  >
                    <Icon name="check" size={13} color={ink.good} />
                  </View>
                )
                : null}
            </View>
            <Text style={type.meta}>
              {[
                ep().aired ? longDate(ep().aired!) : "",
                ep().minutes ? ep().minutes + " min" : "",
                isStarted() ? minutesLeft(item()) : isWatched() ? "Watched" : "",
              ]
                .filter(Boolean)
                .join("  ·  ")}
            </Text>
            {!compact() && ep().summary
              ? (
                <Text style={[type.body, { fontSize: 14, lineHeight: 21, numberOfLines: 2 }]}>
                  {ep().summary}
                </Text>
              )
              : null}
          </View>
        </Tap>
        <View style={[row, { gap: 2, paddingRight: 4 }]}>
          {playable()
            ? (
              <Circle
                id={"play-" + ep().id}
                label={(isStarted() ? "Resume " : "Play ") + item().subtitle}
                icon="play"
                filled={isUpNext()}
                color={accent()}
                press={() => playVideo(p.series, item(), false, p.context)}
              />
            )
            : null}
          <MoreActions
            id={"episode-more-" + ep().id}
            label={"More actions for " + item().subtitle}
          >
            {menuActions()}
          </MoreActions>
        </View>
      </View>
    );
    return <Actions trigger={rowView}>{menuActions()}</Actions>;
  };
  return (
    <View>
      {editing()
        ? (
          <EditItem
            id={editing()!.id}
            title={editing()!.title}
            kind="episode"
            close={() => editing.set(null)}
          />
        )
        : null}
      {!episodes().length
        ? (
          <Empty
            title="No episodes yet"
            text="This season has no episodes in your library yet."
            action="Browse TV shows"
            press={() => openSection("TV")}
          />
        )
        : episodes().length > 24
        ? (
          <List
            viewport="parent"
            each={episodes()}
            keyExtractor={(episode) => episode.id}
            estimatedItemSize={compact() ? 80 : 130}
            onLoadMore={p.loadMore}
          >
            {episodeRow}
          </List>
        )
        : <Each of={episodes()} key={(e) => e.id}>{episodeRow}</Each>}
    </View>
  );
}

// A series with several seasons lists them as posters; each opens its page.
export function SeasonGrid(
  p: { series: Series; title?: string; count?: number; seasons?: Season[] },
) {
  const size = () => (compact() ? 128 : width() >= 1280 ? 168 : 150);
  const progressColor = () => toneOf(p.series);
  return (
    <Section
      flush
      title={p.title ?? "Seasons"}
      count={p.count ?? p.series.total?.seasons ?? p.series.seasons.length}
    >
      <View style={[row, { flexWrap: "wrap", gap: 18, rowGap: 24, alignItems: "flex-start" }]}>
        <Each of={p.seasons ?? p.series.seasons} key={(s) => s.id}>
          {(s) => {
            // The server's fraction for the season, or a share of the sample's episodes.
            const server = () => record(s().server);
            const fraction = () => {
              const r = server();
              if (r) return r.progress_fraction ?? 0;
              const items = s().episodes.map((e) => movieItem(p.series, e));
              const done =
                items.filter((x) => x.duration > 0 && (positions()[x.id] ?? 0) >= x.duration)
                  .length;
              const begun = items.filter((x) => (positions()[x.id] ?? 0) > 0).length;
              return items.length ? Math.max(done, begun * 0.5) / items.length : 0;
            };
            const count = () => server()?.total_count ?? s().episodes.length;
            const title = () => s().title ?? seasonName(s().number);
            const episodesLabel = () => {
              const available = count();
              const total = server() ? available : Math.max(available, s().count ?? 0);
              return (total > available ? available + " of " + total : available) +
                (total === 1 ? " episode" : " episodes");
            };
            return (
              <View style={{ width: size() }}>
                <Tap
                  id={"season-" + (s().server ? s().id : s().number)}
                  label={title() + ", " + episodesLabel()}
                  press={() =>
                    openSeason(
                      p.series,
                      p.series.seasons.findIndex((season) => season.id === s().id),
                    )}
                  hover={{ opacity: 0.84 }}
                  style={{ gap: 10, borderRadius: radius.art }}
                >
                  <View style={{ width: "100%", aspectRatio: 2 / 3 }}>
                    <ArtView
                      src={s().poster ?? p.series.poster}
                      radius={radius.art}
                      fallback={title()}
                    />
                    {fraction() > 0
                      ? (
                        <View style={{ position: "absolute", bottom: 8, left: 8, right: 8 }}>
                          <ToneProgress fraction={fraction()} color={progressColor()} />
                        </View>
                      )
                      : null}
                  </View>
                  <View style={{ gap: 3 }}>
                    <Text style={[type.title, { numberOfLines: 1 }]}>{title()}</Text>
                    <Text style={[type.meta, { numberOfLines: 1 }]}>
                      {[
                        s().year,
                        episodesLabel(),
                      ]
                        .filter(Boolean)
                        .join("  ·  ")}
                    </Text>
                  </View>
                </Tap>
              </View>
            );
          }}
        </Each>
      </View>
    </Section>
  );
}

function Heading(p: {
  eyebrow: string;
  accent?: string;
  parent?: JSX.Element;
  title: string;
  meta: string;
  summary?: string;
  children: JSX.Element;
}) {
  return (
    <View
      style={{
        minHeight: compact() ? 360 : 420,
        justifyContent: "flex-end",
        paddingHorizontal: inset(),
        paddingTop: 60,
        paddingBottom: compact() ? 16 : 28,
        gap: 14,
      }}
    >
      <Text style={[type.mono, { color: p.accent ?? ink.accent }]}>{p.eyebrow.toUpperCase()}</Text>
      {p.parent ?? null}
      <Text
        role="header"
        style={[type.display, {
          fontSize: compact() ? 34 : 46,
          maxWidth: compact() ? "100%" : "62%",
        }]}
      >
        {p.title}
      </Text>
      <Text style={type.label}>{p.meta}</Text>
      {p.summary
        ? (
          <Text
            style={[type.body, {
              maxWidth: compact() ? "100%" : Math.min(600, width() * 0.48),
              numberOfLines: 4,
            }]}
          >
            {p.summary}
          </Text>
        )
        : null}
      {p.children}
    </View>
  );
}

function SeriesLink(p: { series: Series; accent?: string }) {
  const color = () => p.accent ?? ink.accent;
  return (
    <Tap
      id="go-to-series"
      label={"Go to " + p.series.title}
      press={() => openTitle(p.series)}
      style={[
        row,
        {
          gap: 6,
          minHeight: 44,
          paddingHorizontal: 10,
          marginLeft: -10,
          marginVertical: -6,
          borderRadius: radius.button,
          alignSelf: "flex-start",
        },
      ]}
    >
      <Icon name="tv" size={15} color={color()} />
      <Text style={[type.label, { color: color() }]}>{p.series.title}</Text>
      <Icon name="right" size={14} color={color()} />
    </Tap>
  );
}

export function SeasonPage(p: { series: Series; season: number; loadMore?: () => void }) {
  const series = () => p.series;
  const season = () => series().seasons[p.season];
  const detail = () => detailOf(season());
  const previous = () => detail()?.view.previous_id;
  const following = () => detail()?.view.next_id;
  const playback = computed(() => detailPlayback(series(), season(), season()));
  const action = () => playback().action;
  const accent = () => titleTone(series());
  const items = computed(() => season().episodes.map((e) => videoItem(series(), e)));
  const next = () => seasonNext(series(), season()) ?? items()[0];
  // The episode's own flag decides until the server's next carries one.
  const playable = () => !!next() && canPlay(series(), next());
  const counts = () => record(season().server);
  const available = () => counts()?.total_count ?? season().episodes.length;
  const allWatched = () => seasonWatched(series(), season());
  const legacyPlay = () => !detail() && items().length > 0;
  const openNeighbor = (id: string) => {
    const loaded = series().seasons.findIndex((s) => s.id === id);
    if (loaded >= 0) return openSeason(series(), loaded);
    openSeason({ ...series(), seasons: [{ id, number: 0, episodes: [] }] }, 0);
  };
  const toggleSeason = () => {
    const on = !allWatched();
    const name = season().title ?? seasonName(season().number);
    watchedNotice(
      "Marked " + name + (on ? " as watched" : " as unwatched"),
      markSeasonWatched(series(), p.season, on),
    );
  };
  const duration = computed(() => {
    const timed = season().episodes.filter((e) => e.minutes);
    return timed.length ? Math.round(timed.reduce((s, e) => s + e.minutes, 0) / timed.length) : 0;
  });
  const dates = computed(() => aired(season().episodes));
  // A season page loads only its own season; the series record counts the rest.
  const total = () =>
    series().total?.seasons ?? series().server?.children ?? series().seasons.length;
  const cells = (): Cell[] => [
    {
      label: "In library",
      value: available() + " of " + (season().count ?? available()),
      note: "episodes",
    },
    {
      label: "Watched",
      value: String(counts()?.watched_count ?? items().filter(watched).length),
      note: (counts()?.started_count ?? items().filter(started).length) + " in progress",
    },
    ...(duration()
      ? [{ label: "Runtime", value: "~" + duration() + " min", note: "per episode" }]
      : []),
    ...(dates()
      ? [{
        label: "Aired",
        value: dates().split(" – ")[0],
        // The date already names the year; the note says when the run ended.
        note: dates().split(" – ")[1] ? "to " + dates().split(" – ")[1] : undefined,
      }]
      : []),
    ...(series().network
      ? [{ label: "Network", value: series().network!, note: series().status }]
      : []),
  ];
  return (
    <Cinema
      item={series()}
      bar={
        <>
          <CompactTitle
            title={series().title}
            subtitle={seasonName(season().number)}
            art={season().poster ?? series().poster}
          />
          {action()
            ? (
              <Button
                small
                primary
                icon="play"
                label={action()!.shortLabel}
                press={() => action()?.play()}
              />
            )
            : legacyPlay()
            ? (
              <Button
                small
                primary
                icon="play"
                disabled={!playable()}
                label={!playable() ? "Unavailable" : started(next()) ? "Resume" : "Play"}
                press={() => playVideo(series(), next(), false, season())}
              />
            )
            : null}
        </>
      }
    >
      <View style={[row, { alignItems: "flex-end", position: "relative", overflow: "hidden" }]}>
        <View
          testID="season-ghost-number"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute",
            left: compact() ? Math.max(6, inset() - 6) : Math.max(12, inset() - 14),
            bottom: compact() ? 172 : 96,
            zIndex: 0,
            pointerEvents: "none",
            transitionProperty: "opacity",
            transitionDuration: reduceMotion() ? 0 : 180,
          }}
        >
          <Text
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              fontSize: compact() ? 116 : 220,
              lineHeight: compact() ? 112 : 208,
              fontWeight: 850,
              letterSpacing: compact() ? -6 : -10,
              fontVariant: ["tabular-nums"],
              color: reduceTransparency() ? ink.surface : ink.ghost,
            }}
          >
            {season().number ? pad(season().number) : "SP"}
          </Text>
        </View>
        <View style={{ flex: 1, zIndex: 1 }}>
          <Heading
            eyebrow={series().title + "  ·  " + seasonName(season().number) +
              (season().number ? " of " + total() : "")}
            accent={accent()}
            parent={<SeriesLink series={series()} accent={accent()} />}
            title={season().title ?? seasonName(season().number)}
            summary={season().server?.overview ?? undefined}
            meta={[season().year, available() + " episodes", dates()].filter(Boolean).join("  ·  ")}
          >
            {detail()
              ? (
                playback().subtitle ? <Text style={type.label}>{playback().subtitle}</Text> : null
              )
              : next()?.episode
              ? <Text style={type.label}>{next().subtitle}</Text>
              : null}
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              {action()
                ? (
                  <Button
                    id="season-play"
                    primary
                    icon="play"
                    label={action()!.label}
                    detail={action()!.detail}
                    press={() => action()?.play()}
                  />
                )
                : legacyPlay()
                ? (
                  <Button
                    id="season-play"
                    primary
                    icon="play"
                    disabled={!playable()}
                    label={!playable()
                      ? "Unavailable"
                      : started(next())
                      ? "Resume at " + time(at(next()))
                      : ("Play " + episodeLabel(next())).trim()}
                    detail={!playable()
                      ? episodeLabel(next()).toUpperCase() || undefined
                      : undefined}
                    press={() => playVideo(series(), next(), false, season())}
                  />
                )
                : null}
              {action()?.restart
                ? (
                  <Button
                    quiet
                    icon="restart"
                    label="Play from start"
                    press={() => action()?.restart?.()}
                  />
                )
                : legacyPlay() && playable() && started(next())
                ? (
                  <Button
                    quiet
                    icon="restart"
                    label="Play from start"
                    press={() => playVideo(series(), next(), true, season())}
                  />
                )
                : null}
              {available()
                ? (
                  <Circle
                    id="season-watched"
                    label={allWatched() ? "Mark season as unwatched" : "Mark season as watched"}
                    icon="check"
                    selected={allWatched()}
                    filled
                    press={toggleSeason}
                  />
                )
                : null}
              <Save id={season().server ? season().id : series().id} />
              {season().server
                ? (
                  <AddToListButton
                    titleId={season().id}
                    titleName={series().title + " · " +
                      (season().title ?? seasonName(season().number))}
                  />
                )
                : null}
              {season().server
                ? (
                  <>
                    <EditItemButton
                      round
                      id={season().id}
                      kind="season"
                      title={season().title ?? seasonName(season().number)}
                    />
                    <RefreshButton
                      id={season().id}
                      title={season().title ?? seasonName(season().number)}
                    />
                  </>
                )
                : null}
            </View>
          </Heading>
        </View>
        {!compact() && (season().poster ?? series().poster)
          ? (
            <View
              style={{
                width: Math.min(220, width() * 0.18),
                aspectRatio: 2 / 3,
                marginRight: inset(),
                marginBottom: 28,
                zIndex: 1,
              }}
            >
              <Enlarge
                src={season().poster ?? series().poster}
                name={series().title}
                radius={radius.card}
              />
            </View>
          )
          : null}
      </View>
      <Ledger cells={cells()} />
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 20 }}>
        {previous() || following()
          ? (
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              {previous()
                ? (
                  <Button
                    id="previous-season"
                    quiet
                    label="Previous season"
                    icon="left"
                    press={() => openNeighbor(previous()!)}
                  />
                )
                : null}
              {following()
                ? (
                  <Button
                    id="next-season"
                    quiet
                    label="Next season"
                    icon="right"
                    press={() => openNeighbor(following()!)}
                  />
                )
                : null}
            </View>
          )
          : !detail() && series().seasons.length > 1
          ? (
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              <Each of={series().seasons} key={(s) => s.id}>
                {(s, i) => (
                  <Tap
                    id={"season-tab-" + s().number}
                    label={seasonName(s().number)}
                    selected={i() === p.season}
                    press={() => {
                      if (i() !== p.season) openSeason(series(), i());
                    }}
                    style={[
                      center,
                      {
                        minHeight: 44,
                        paddingHorizontal: 16,
                        borderRadius: radius.round,
                        backgroundColor: i() === p.season ? ink.selected : ink.surface,
                      },
                    ]}
                  >
                    <Text
                      style={[type.label, { color: i() === p.season ? accent() : ink.secondary }]}
                    >
                      {seasonName(s().number)}
                    </Text>
                  </Tap>
                )}
              </Each>
            </View>
          )
          : null}
        {detail()
          ? (
            <Each of={detail()!.view.sections} key={(section) => section.id}>
              {(section) =>
                section().layout === "episodes"
                  ? (
                    <Section flush title={section().title} count={section().total}>
                      <EpisodeRows
                        series={series()}
                        season={season()}
                        episodes={detail()!.episodes(section()).map(({ episode }) => episode)}
                        context={season()}
                        loadMore={section().more?.view === "detail" ? p.loadMore : undefined}
                      />
                    </Section>
                  )
                  : null}
            </Each>
          )
          : (
            <Section flush title="Episodes" count={season().episodes.length}>
              <EpisodeRows series={series()} season={season()} context={season()} />
            </Section>
          )}
      </View>
    </Cinema>
  );
}

export function EpisodePage(p: { series: Series; episode: Episode }) {
  const series = p.series;
  const season = seasonOf(series, p.episode);
  const episode = p.episode;
  const detail = () => detailOf(p.episode);
  const playback = computed(() => detailPlayback(p.series, p.episode));
  const action = () => playback().action;
  const accent = () => titleTone(series);
  const progressColor = () => toneOf(series);
  const index = season.episodes.findIndex((e) => e.id === episode.id);
  // The server names an episode's neighbors, across seasons and pages. A
  // neighbor the page did not load opens by its ID and loads its own record.
  const neighbor = (id: string | null | undefined, loaded?: Episode): Episode | undefined => {
    if (!episode.server) return loaded;
    if (!id) return undefined;
    return series.seasons.flatMap((s) => s.episodes).find((e) => e.id === id) ??
      { id, number: 0, title: "", minutes: 0 };
  };
  const previous = neighbor(
    detail() ? detail()!.view.previous_id : episode.server?.previous_id,
    season.episodes[index - 1],
  );
  const following = neighbor(
    detail() ? detail()!.view.next_id : episode.server?.next_id,
    season.episodes[index + 1],
  );
  const item = computed(() => videoItem(p.series, p.episode));
  const selected = signal(untracked(current).edition);
  const cells = computed(() => {
    const file = p.episode.files?.find((f) => f.id === selected()) ??
      p.episode.files?.find((f) => f.available !== false) ?? series.files?.[0];
    const facts: Cell[] = [
      ...(episode.aired ? [{ label: "Aired", value: longDate(episode.aired) }] : []),
      ...(episode.minutes
        ? [{
          label: "Runtime",
          value: episode.minutes + " min",
          note: started(item()) ? minutesLeft(item()) : undefined,
        }]
        : []),
      {
        label: "Season",
        value: seasonName(season.number),
        note: "Episode " + episode.number + " of " + (season.count ?? season.episodes.length),
      },
    ];
    if (file) {
      if (file.resolution) {
        facts.push({
          label: "Video",
          value: file.resolution,
          note: [file.video.split(" ")[0], file.hdr].filter(Boolean).join(" · "),
        });
      }
      const audio = file.audio.find((a) => a.default) ?? file.audio[0];
      if (audio?.codec) {
        facts.push({
          label: "Audio",
          value: audio.codec,
          note: [audio.channels, audio.language].filter(Boolean).join(" · "),
        });
      }
    }
    return facts;
  });
  return (
    <Cinema
      item={series}
      art={episode.still ?? series.backdrop}
      bar={
        <>
          <CompactTitle
            title={episode.title}
            subtitle={[series.title, episodeLabel(item())].filter(Boolean).join("  ·  ")}
            art={episode.still}
            shape="wide"
          />
          {action()
            ? (
              <Button
                small
                primary
                icon="play"
                label={action()!.shortLabel}
                press={() => action()?.play()}
              />
            )
            : !detail()
            ? (
              <Button
                small
                primary
                icon="play"
                label={started(item()) ? "Resume" : "Play"}
                press={() => playVideo(series, item())}
              />
            )
            : null}
        </>
      }
    >
      <Heading
        eyebrow={[series.title, seasonName(season.number), "Episode " + episode.number].join(
          "  ·  ",
        )}
        accent={accent()}
        parent={<SeriesLink series={series} accent={accent()} />}
        title={episode.title}
        meta={[
          episode.aired ? longDate(episode.aired) : "",
          episode.minutes ? episode.minutes + " min" : "",
        ].filter(Boolean).join("  ·  ")}
        summary={episode.summary}
      >
        {p.episode.server?.video_versions?.length
          ? (
            <VersionPicker
              versions={p.episode.server.video_versions}
              choose={(id) => selected.set(id)}
            />
          )
          : null}
        {started(item())
          ? (
            <View style={{ width: 280, gap: 6 }}>
              <ToneProgress fraction={playedFraction(item()) ?? 0} color={progressColor()} />
            </View>
          )
          : null}
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          {action()
            ? (
              <Button
                id="hero-play"
                primary
                icon="play"
                label={action()!.label}
                press={() => action()?.play()}
              />
            )
            : !detail()
            ? (
              <Button
                id="hero-play"
                primary
                icon="play"
                label={started(item()) ? "Resume at " + time(at(item())) : "Play episode"}
                press={() => playVideo(series, item())}
              />
            )
            : null}
          {action()?.restart
            ? (
              <Button
                quiet
                label="Play from start"
                icon="restart"
                press={() => action()?.restart?.()}
              />
            )
            : !detail() && started(item())
            ? (
              <Button
                quiet
                label="Play from start"
                icon="restart"
                press={() => playVideo(series, item(), true)}
              />
            )
            : null}
          <Circle
            id="episode-watched"
            label={watched(item()) ? "Mark as unwatched" : "Mark as watched"}
            icon="check"
            selected={watched(item())}
            filled
            press={() => toggleEpisodeWatched(item())}
          />
          {episode.server
            ? (
              <>
                <Save id={episode.id} />
                <AddToListButton titleId={episode.id} titleName={episode.title} />
                <EditItemButton round id={episode.id} kind="episode" title={episode.title} />
                <RefreshButton id={episode.id} title={episode.title} />
                <SubtitlesButton
                  round
                  id={episode.id}
                  file={selected()}
                  title={episode.title}
                />
              </>
            )
            : null}
          {detail()
            ? (
              <Button
                id="see-all-season"
                quiet
                label={"Go to " + seasonName(season.number)}
                icon="right"
                press={() => openSeason(series, series.seasons.indexOf(season))}
              />
            )
            : null}
          {previous
            ? (
              <Button
                id="previous-episode"
                quiet
                label="Previous episode"
                detail={previous.number ? "E" + pad(previous.number) : undefined}
                icon="left"
                press={() => openEpisode(series, previous)}
              />
            )
            : null}
          {following
            ? (
              <Button
                id="next-episode"
                quiet
                label="Next episode"
                detail={following.number ? "E" + pad(following.number) : undefined}
                icon="right"
                press={() => openEpisode(series, following)}
              />
            )
            : null}
        </View>
      </Heading>
      <Ledger cells={cells()} />
      {!detail()
        ? (
          <View style={{ paddingTop: 12 }}>
            <Rail
              id="season-episodes"
              title={"More from " + seasonName(season.number)}
              note={season.episodes.length +
                (season.episodes.length === 1 ? " episode" : " episodes")}
              extra={
                <SeeAll
                  id="see-all-season"
                  label={seasonName(season.number)}
                  press={() => openSeason(series, series.seasons.indexOf(season))}
                />
              }
              items={season.episodes}
              itemWidth={compact() ? 200 : 248}
              more={() => openSeason(series, series.seasons.indexOf(season))}
              keyOf={(e) => e.id}
              cell={(e) => (
                <Tap
                  id={"strip-" + e.id}
                  label={"Open episode " + e.number + ", " + e.title}
                  selected={e.id === episode.id}
                  press={() => {
                    if (e.id !== episode.id) openEpisode(series, e);
                  }}
                  hover={{ opacity: 0.84 }}
                  style={{ gap: 9, borderRadius: radius.art }}
                >
                  <View
                    style={{
                      width: "100%",
                      aspectRatio: 16 / 9,
                      borderRadius: radius.art,
                      borderWidth: 2,
                      borderColor: e.id === episode.id ? accent() : ink.clear,
                      overflow: "hidden",
                    }}
                  >
                    <ArtView src={e.still ?? landscape(series)} />
                    {e.id === episode.id
                      ? (
                        <View
                          style={[center, {
                            position: "absolute",
                            top: 8,
                            left: 8,
                            paddingHorizontal: 7,
                            paddingVertical: 4,
                            borderRadius: 5,
                            backgroundColor: ink.artPill,
                          }]}
                        >
                          <Text style={[type.mono, { color: ink.onArt, fontSize: 10 }]}>
                            NOW VIEWING
                          </Text>
                        </View>
                      )
                      : null}
                  </View>
                  <View style={[row, { gap: 8 }]}>
                    <Text style={[type.mono, { color: accent() }]}>{"E" + pad(e.number)}</Text>
                    <Text style={[type.title, { fontSize: 14, flex: 1, numberOfLines: 1 }]}>
                      {e.title}
                    </Text>
                  </View>
                </Tap>
              )}
            />
          </View>
        )
        : null}
    </Cinema>
  );
}
