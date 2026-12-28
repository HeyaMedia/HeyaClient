import { factLine } from "../components/factLine";
import { computed, type JSX, List, signal, Text, untracked, View } from "nsh";
import { Icon } from "../components/Icon";
import { toneScope, useArtTone } from "../components/ArtTone";
import { capitals, later, plural, t } from "../i18n";
import { fromServer, rowTitle } from "../i18n/server";
import type { Art, Episode, Season, Series } from "../model";
import { landscape, longDate, type Playable, seasonName, time } from "../library";
import {
  canPlay,
  current,
  episodeLabel,
  itemWatched,
  markItemWatched,
  openEpisode,
  openPerson,
  openSeason,
  openSection,
  openTitle,
  playedFraction,
  playVideo,
  resumeAt,
  seasonNext,
  seasonWatched,
  videoItem,
} from "../store";
import {
  center,
  compact,
  fill,
  gap,
  handheld,
  ink,
  inset,
  low,
  radius,
  reduceMotion,
  roomWidth,
  rounding,
  row,
  type,
  width,
} from "../theme";
import { EditorWindow } from "./admin/editor/Window";
import { ListButton } from "../components/ListButton";
import { ItemMenu } from "./admin/ItemMenu";
import { mayEdit } from "../api/rights";
import {
  Action,
  Actions,
  Divider,
  MoreActions,
  motion,
  SeasonCard,
  timeLeft,
  toggleSeasonWatched,
  watchedNotice,
} from "../components/Cards";
import { ArtView, Button, Circle, Empty, Tap } from "../components/Controls";
import { Enlarge } from "../components/Enlarge";
import { Cinema } from "../components/Hero";
import { FaceTile, Section } from "../components/Details";
import { mediaCells, PlayBar, type PlayCell, useVersion } from "../components/PlayBar";
import { Rail } from "../components/Layout";
import { Neighbors, Path, PathBar, type PathPart } from "../components/Path";
import { detailOf, latest as record } from "../api/catalog";
import { useTracks } from "../api/tracks";
import { seasonsOf } from "../api/seasons";
import { loadLanguageRules } from "../api/languages";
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

const pad = (n: number) => String(n).padStart(2, "0");
const at = resumeAt;
const watched = itemWatched;
const started = (item: Playable) => resumeAt(item) > 0;

function toggleEpisodeWatched(item: Playable) {
  const on = !watched(item);
  watchedNotice(on ? t("Marked watched") : t("Marked unwatched"), markItemWatched(item, on));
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
  const tone = toneScope();
  const accent = () => toneOf(p.series) ?? tone().accent;
  const progressColor = () => toneOf(p.series);
  const stillInset = 10;
  const stillWidth = () => compact() ? 96 : 208;
  const upNextId = computed(() => seasonNext(p.series, p.season)?.episode?.id);
  const editing = signal<Episode | null>(null);
  const episodeRow = (ep: () => Episode) => {
    const over = signal(false);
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
                label={isStarted() ? t("Resume") : t("Play")}
                run={() => playVideo(p.series, item(), false, p.context)}
              />
              <Action
                icon="restart"
                label={t("Play from start")}
                run={() => playVideo(p.series, item(), true, p.context)}
              />
              <Divider />
            </>
          )
          : null}
        <Action
          icon="info"
          label={t("Open")}
          run={() => openEpisode(p.series, ep())}
        />
        <Divider />
        <Action
          icon="check"
          label={isWatched() ? t("Mark as unwatched") : t("Mark as watched")}
          run={() => toggleEpisodeWatched(item())}
        />
        {ep().server && mayEdit()
          ? <Action icon="edit" label={t("Edit")} run={() => editing.set(ep())} />
          : null}
      </>
    );
    const rowView = (
      <View
        style={[
          row,
          {
            gap: 4,
            ...rounding.card,
            backgroundColor: ink.surface,
            // The next episode glows from its picture outward, and stands a little higher.
            backgroundImage: isUpNext()
              ? `linear-gradient(to right, ${accent()}47, ${accent()}14)`
              : undefined,
            boxShadow: isUpNext() ? ink.risenShadow : ink.slabShadow,
            alignItems: "center",
          },
          motion,
        ]}
        hoverStyle={{
          boxShadow: ink.coverRisen,
          ...(reduceMotion() ? {} : { transform: "translateY(-2px)" }),
        }}
        onMouseEnter={() => over.set(true)}
        onMouseLeave={() => over.set(false)}
      >
        <Tap
          id={"episode-" + ep().id}
          label={(isUpNext()
            ? t("Up next: Open {subtitle}", { subtitle: item().subtitle })
            : t("Open {subtitle}", { subtitle: item().subtitle })) +
            (isWatched() ? ", " + t("watched") : "")}
          press={() => openEpisode(p.series, ep())}
          hover={{}}
          style={[
            row,
            {
              flex: 1,
              minWidth: 0,
              padding: stillInset,
              gap: compact() ? 12 : 18,
              ...rounding.card,
              alignItems: "center",
            },
          ]}
        >
          <View
            style={{
              width: stillWidth(),
              aspectRatio: 16 / 9,
              ...rounding.art,
              overflow: "hidden",
              boxShadow: ink.coverShadow,
            }}
          >
            {/* What was seen steps back, and comes forward again under the pointer. */}
            <View
              style={[fill, {
                opacity: isWatched() && !over() ? 0.6 : 1,
                transitionProperty: "opacity",
                transitionDuration: reduceMotion() ? 0 : 140,
              }]}
            >
              <ArtView src={ep().still ?? landscape(p.series)} radius={radius.art} />
            </View>
            {compact() ? null : (
              <View
                style={[fill, {
                  backgroundImage: ink.caption,
                  justifyContent: "flex-end",
                  paddingHorizontal: 11,
                  paddingBottom: isStarted() ? 14 : 8,
                }]}
              >
                <Text style={[type.figure, { fontSize: 20, color: ink.onArt }]}>
                  {pad(ep().number)}
                </Text>
              </View>
            )}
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
          <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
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
                        { fontSize: 10, color: tone().onPrimary, letterSpacing: 1 },
                      ]}
                    >
                      {capitals(t("Up next"))}
                    </Text>
                  </View>
                )
                : null}
            </View>
            <Text style={type.meta}>
              {[
                ep().aired ? longDate(ep().aired!) : "",
                ep().minutes ? t("{n} min", { n: ep().minutes }) : "",
                isStarted() ? timeLeft(item()) : isWatched() ? t("Watched") : "",
              ]
                .filter(Boolean)
                // A narrow row breaks between the facts, not inside "49 min".
                // On a phone a date may break too: its row is narrower than some dates.
                .map((fact, at) =>
                  compact() && !(handheld() && !at && ep().aired)
                    ? fact.replaceAll(" ", "\u00a0")
                    : fact
                )
                // A line of a phone never begins with the dot.
                .join(handheld() ? "\u00a0\u00a0· " : "  ·  ")}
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
        {playable()
          ? (
            // The button lies on the picture, beside the control that opens the episode.
            <View
              style={[center, {
                position: "absolute",
                left: stillInset,
                top: 0,
                bottom: 0,
                width: stillWidth(),
                pointerEvents: "box-none",
              }]}
            >
              <Tap
                id={"play-" + ep().id}
                label={isStarted()
                  ? t("Resume {subtitle}", { subtitle: item().subtitle })
                  : t("Play {subtitle}", { subtitle: item().subtitle })}
                press={() => playVideo(p.series, item(), false, p.context)}
                tip
                depth={over() || isUpNext() ? "primary" : "raised"}
                hover={{ transform: reduceMotion() ? undefined : "scale(1.08)" }}
                style={[center, {
                  width: 44,
                  height: 44,
                  borderRadius: radius.round,
                  backgroundColor: over() || isUpNext() ? accent() : ink.artPill,
                }]}
              >
                <Icon
                  name="play"
                  size={18}
                  color={over() || isUpNext() ? tone().onPrimary : ink.onArt}
                />
              </Tap>
            </View>
          )
          : null}
        <View style={[row, { gap: 2, paddingRight: 10 }]}>
          {/* The check shows the state as well, so one press marks an episode or takes it back. */}
          <View testID={isWatched() ? "watched-tick-" + ep().id : undefined}>
            <Circle
              id={"watch-" + ep().id}
              label={isWatched()
                ? t("Mark as unwatched: {subtitle}", { subtitle: item().subtitle })
                : t("Mark as watched: {subtitle}", { subtitle: item().subtitle })}
              icon="check"
              size={18}
              color={isWatched() ? ink.good : ink.muted}
              press={() => toggleEpisodeWatched(item())}
            />
          </View>
          <MoreActions
            id={"episode-more-" + ep().id}
            label={t("More actions for {subtitle}", { subtitle: item().subtitle })}
          >
            {menuActions()}
          </MoreActions>
        </View>
      </View>
    );
    return (
      <View style={{ paddingBottom: 10 }}>
        <Actions trigger={rowView}>{menuActions()}</Actions>
      </View>
    );
  };
  return (
    <View>
      {editing()
        ? (
          <EditorWindow
            id={editing()!.id}
            title={editing()!.title}
            close={() => editing.set(null)}
          />
        )
        : null}
      {!episodes().length
        ? (
          <Empty
            title={t("No episodes yet")}
            text={t("This season has no episodes in your library yet.")}
            action={t("Browse TV shows")}
            press={() => openSection("TV")}
          />
        )
        : episodes().length > 24
        ? (
          <List
            viewport="parent"
            each={episodes()}
            keyExtractor={(episode) => episode.id}
            estimatedItemSize={compact() ? 88 : 147}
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
  // Two posters fill a narrow row, which leaves room for the episode count.
  const size = () =>
    compact() ? Math.floor((roomWidth() - inset() * 2 - 18) / 2) : width() >= 1280 ? 168 : 150;
  return (
    <Section
      flush
      title={p.title ?? t("Seasons")}
      count={p.count ?? p.series.total?.seasons ?? p.series.seasons.length}
    >
      <View style={[row, { flexWrap: "wrap", gap: 18, rowGap: 24, alignItems: "flex-start" }]}>
        <Each of={p.seasons ?? p.series.seasons} key={(s) => s.id}>
          {(s) => {
            const title = () => fromServer(s().title) ?? seasonName(s().number);
            const episodes = () => {
              const counted = record(s().server);
              const available = counted?.total_count ?? s().episodes.length;
              const total = counted ? available : Math.max(available, s().count ?? 0);
              return (total > available
                ? plural(total, "{available} of {n} episode", "{available} of {n} episodes", {
                  available,
                })
                : plural(total, "{available} episode", "{available} episodes", { available }));
            };
            return (
              <View style={{ width: size() }}>
                <SeasonCard
                  id={"season-" + (s().server ? s().id : s().number)}
                  series={p.series}
                  season={s()}
                  title={title()}
                  subtitle={[s().year, episodes()].filter(Boolean).join("  ·  ")}
                  label={title() + ", " + episodes()}
                />
              </View>
            );
          }}
        </Each>
      </View>
    </Section>
  );
}

function Heading(p: {
  path: JSX.Element;
  title: string;
  /** Beside the title, such as the list of seasons. */
  beside?: JSX.Element;
  meta: string;
  summary?: string;
  poster?: Art;
  posterName?: string;
  children: JSX.Element;
}) {
  return (
    <View
      style={[row, {
        minHeight: low() ? 0 : p.poster ? 380 : compact() ? 360 : 400,
        alignItems: "flex-end",
        paddingHorizontal: inset(),
        paddingTop: low() ? 16 : 40,
        paddingBottom: compact() || low() ? 16 : 28,
        gap: 34,
      }]}
    >
      {p.poster && !compact()
        ? (
          <View style={{ width: Math.min(220, width() * 0.15), aspectRatio: 2 / 3 }}>
            <Enlarge src={p.poster} name={p.posterName ?? p.title} radius={radius.card} />
          </View>
        )
        : null}
      <View style={{ flex: 1, minWidth: 0, gap: 13 }}>
        {p.path}
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Text
            role="header"
            style={[type.display, { fontSize: compact() ? 34 : 46, flexShrink: 1 }]}
          >
            {p.title}
          </Text>
          {p.beside ?? null}
        </View>
        <Text style={type.label}>{p.meta}</Text>
        {p.summary
          ? (
            <Text
              style={[type.body, {
                maxWidth: compact() ? "100%" : Math.min(600, width() * 0.48),
                numberOfLines: low() ? 2 : 4,
              }]}
            >
              {p.summary}
            </Text>
          )
          : null}
        {p.children}
      </View>
    </View>
  );
}

/** TV > show, and on an episode's page the season with its neighbors. */
function pathOf(series: Series, season: Season, episode?: Episode): PathPart[] {
  const seasons = seasonsOf(series);
  const name = season.number || !season.title
    ? seasonName(season.number)
    : fromServer(season.title);
  return [
    { id: "go-to-tv", label: "TV", open: () => openSection("TV") },
    { id: "go-to-series", label: series.title, open: () => openTitle(series) },
    {
      id: "go-to-season",
      label: name,
      what: later("season"),
      open: episode ? () => openSeason(series, series.seasons.indexOf(season)) : undefined,
      places: seasons.map((s) => ({
        id: s.id,
        label: seasonName(s.number ?? 0),
        current: s.id === season.id,
      })),
      choose: (id) => {
        if (episode || id !== season.id) openSeasonOf(series, id);
      },
    },
    ...(episode ? [{ id: "go-to-episode", label: episode.title }] : []),
  ];
}
/** Opens a season that the page may not have loaded. */
function openSeasonOf(series: Series, id: string) {
  const loaded = series.seasons.findIndex((s) => s.id === id);
  if (loaded >= 0) return openSeason(series, loaded);
  openSeason({ ...series, seasons: [{ id, number: 0, episodes: [] }] }, 0);
}

export function SeasonPage(p: { series: Series; season: number; loadMore?: () => void }) {
  const series = () => p.series;
  const season = () => series().seasons[p.season];
  const detail = () => detailOf(season());
  // The object is new after every answer. A branch on it would build the episodes again.
  const hasDetail = computed(() => !!detail());
  const previous = () => detail()?.view.previous_id;
  const following = () => detail()?.view.next_id;
  const playback = computed(() => detailPlayback(series(), season(), season()));
  const action = () => playback().action;
  // Each answer brings a new action. Only its coming and going may make the button anew, or it
  // would lose the keyboard focus.
  const plays = computed(() => !!action());
  const restarts = computed(() => !!action()?.restart);
  const tone = useArtTone(() => [series().poster, series().backdrop]);
  const accent = () => toneOf(series()) ?? tone().accent;
  const items = computed(() => season().episodes.map((e) => videoItem(series(), e)));
  const next = () => seasonNext(series(), season()) ?? items()[0];
  // The episode's own flag decides until the server's next carries one.
  const playable = () => !!next() && canPlay(series(), next());
  const counts = () => record(season().server);
  const available = () => counts()?.total_count ?? season().episodes.length;
  const allWatched = () => seasonWatched(series(), season());
  const legacyPlay = () => !detail() && items().length > 0;
  const parts = computed(() => pathOf(series(), season()));
  const neighbor = computed(() => (parts()[2].places?.length ?? 0) > 1);
  // Many services give a first season the name of its show.
  const title = () =>
    season().title && season().title !== series().title
      ? fromServer(season().title!)
      : seasonName(season().number);
  const duration = computed(() => {
    const timed = season().episodes.filter((e) => e.minutes);
    return timed.length ? Math.round(timed.reduce((s, e) => s + e.minutes, 0) / timed.length) : 0;
  });
  const dates = computed(() => aired(season().episodes));
  const facts = () => {
    const seen = counts()?.watched_count ?? items().filter(watched).length;
    const begun = counts()?.started_count ?? items().filter(started).length;
    const all = Math.max(available(), season().count ?? 0);
    return factLine([
      all > available()
        ? plural(all, "{available} of {n} episode", "{available} of {n} episodes", {
          available: available(),
        })
        : plural(all, "{available} episode", "{available} episodes", { available: available() }),
      seen
        ? (seen >= available() ? t("all watched") : plural(seen, "{n} watched", "{n} watched"))
        : "",
      begun ? plural(begun, "{n} in progress", "{n} in progress") : "",
      duration() ? t("about {duration} min each", { duration: duration() }) : "",
      dates() || season().year,
    ]);
  };
  const listed = () => ({
    titleId: season().server ? season().id : series().id,
    titleName: season().server ? series().title + " · " + title() : series().title,
  });
  const menu = () =>
    season().server
      ? (
        <ItemMenu
          id={season().id}
          library={series().server?.library_id}
          kind="season"
          title={title()}
          matched={false}
        />
      )
      : null;
  return (
    <Cinema
      item={series()}
      bar={
        <>
          <PathBar parts={parts()} art={season().poster ?? series().poster} />
          {plays()
            ? (
              <Button
                small
                primary
                icon="play"
                label={action()?.shortLabel ?? ""}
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
                label={!playable() ? t("Unavailable") : started(next()) ? t("Resume") : t("Play")}
                press={() => playVideo(series(), next(), false, season())}
              />
            )
            : null}
          {available()
            ? (
              <Circle
                id="bar-season-watched"
                label={allWatched() ? t("Mark season as unwatched") : t("Mark season as watched")}
                icon="check"
                selected={allWatched()}
                filled
                press={() => toggleSeasonWatched(series(), season())}
              />
            )
            : null}
          <ListButton small {...listed()} />
          {menu()}
        </>
      }
    >
      <Heading
        path={<Path parts={parts().slice(0, 2)} accent={accent()} />}
        title={title()}
        beside={
          <View style={row}>
            {neighbor()
              ? <Neighbors part={parts()[2]} id="season-list" size={18} color={accent()} />
              : null}
            {previous()
              ? (
                <Circle
                  id="previous-season"
                  label={t("Previous season")}
                  icon="left"
                  press={() => openSeasonOf(series(), previous()!)}
                />
              )
              : null}
            {following()
              ? (
                <Circle
                  id="next-season"
                  label={t("Next season")}
                  icon="right"
                  press={() => openSeasonOf(series(), following()!)}
                />
              )
              : null}
          </View>
        }
        summary={season().server?.overview ?? undefined}
        meta={facts()}
        poster={season().poster ?? series().poster}
        posterName={series().title + ", " + title()}
      >
        {detail()
          ? (
            playback().subtitle ? <Text style={type.label}>{playback().subtitle}</Text> : null
          )
          : next()?.episode
          ? <Text style={type.label}>{next().subtitle}</Text>
          : null}
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          {plays()
            ? (
              <Button
                id="season-play"
                primary
                icon="play"
                label={action()?.label ?? ""}
                detail={action()?.detail}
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
                  ? t("Unavailable")
                  : started(next())
                  ? t("Resume at {next}", { next: time(at(next())) })
                  : (t("Play {next}", { next: episodeLabel(next()) })).trim()}
                detail={!playable() ? capitals(episodeLabel(next())) || undefined : undefined}
                press={() => playVideo(series(), next(), false, season())}
              />
            )
            : null}
          {restarts()
            ? (
              <Button
                quiet
                icon="restart"
                label={t("Play from start")}
                press={() => action()?.restart?.()}
              />
            )
            : legacyPlay() && playable() && started(next())
            ? (
              <Button
                quiet
                icon="restart"
                label={t("Play from start")}
                press={() => playVideo(series(), next(), true, season())}
              />
            )
            : null}
          {available()
            ? (
              <Circle
                id="season-watched"
                label={allWatched() ? t("Mark season as unwatched") : t("Mark season as watched")}
                icon="check"
                selected={allWatched()}
                filled
                press={() => toggleSeasonWatched(series(), season())}
              />
            )
            : null}
          <ListButton {...listed()} />
          {menu()}
        </View>
      </Heading>
      <View style={{ paddingHorizontal: inset(), paddingTop: 14, gap: 20 }}>
        {hasDetail()
          ? (
            <Each of={detail()!.view.sections} key={(section) => section.id}>
              {(section) =>
                section().layout === "episodes"
                  ? (
                    <Section flush title={rowTitle(section())} count={section().total}>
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
            <Section flush title={t("Episodes")} count={season().episodes.length}>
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
  // Each answer brings a new action. Only its coming and going may make the button anew, or it
  // would lose the keyboard focus.
  const plays = computed(() => !!action());
  const restarts = computed(() => !!action()?.restart);
  const tone = useArtTone(() => [series.poster, series.backdrop]);
  const accent = () => toneOf(series) ?? tone().accent;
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
  const version = useVersion(() => p.episode.files, () => p.episode.server?.video_versions);
  if (series.server) void loadLanguageRules();
  const tracks = useTracks(episode.server?.id, version.chosen);
  const cells = computed((): PlayCell[] => [
    ...(episode.aired ? [{ label: t("Aired"), value: longDate(episode.aired) }] : []),
    ...(episode.minutes
      ? [{
        label: t("Runtime"),
        value: t("{n} min", { n: episode.minutes }),
        note: started(item()) ? timeLeft(item()) : undefined,
      }]
      : []),
    {
      label: t("Season"),
      value: seasonName(season.number),
      note: t("Episode {number} of {count}", {
        number: episode.number,
        count: season.count ?? season.episodes.length,
      }),
      ...(season.episodes.length > 1
        ? {
          id: "bar-episodes",
          items: season.episodes.map((e) => ({
            id: e.id,
            lead: "E" + pad(e.number),
            label: e.title,
            note: watched(videoItem(series, e)) ? t("Watched") : undefined,
            checked: e.id === episode.id,
          })),
          choose: (id: string) => {
            const chosen = season.episodes.find((e) => e.id === id);
            if (chosen && id !== episode.id) openEpisode(series, chosen);
          },
        }
        : {}),
    },
    ...mediaCells({
      target: { id: series.server?.id ?? series.id, kind: "series", title: series.title },
      item: episode.server?.id,
      file: version.file() ?? series.files?.[0],
      tracks: tracks(),
      versions: version.cell(),
    }),
  ]);
  const parts = computed(() => pathOf(series, season, episode));
  const menu = () =>
    episode.server
      ? (
        <ItemMenu
          id={episode.id}
          library={series.server?.library_id}
          kind="episode"
          title={episode.title}
          matched={false}
          subtitles={{ file: version.file()?.id }}
        />
      )
      : null;
  const people = () => [...(episode.server?.details?.cast ?? [])];
  // The row begins one before this episode, so that the next ones show.
  const page = untracked(current);
  const tile = () => (compact() ? 200 : 248);
  page.offsets["season-episodes"] ??= Math.max(0, index - 1) * (untracked(tile) + untracked(gap));
  return (
    <Cinema
      item={series}
      art={episode.still ?? series.backdrop}
      bar={
        <>
          <PathBar parts={parts()} art={episode.still} shape="wide" />
          {plays()
            ? (
              <Button
                small
                primary
                icon="play"
                label={action()?.shortLabel ?? ""}
                press={() => action()?.play()}
              />
            )
            : !detail()
            ? (
              <Button
                small
                primary
                icon="play"
                label={started(item()) ? t("Resume") : t("Play")}
                press={() => playVideo(series, item())}
              />
            )
            : null}
          <Circle
            id="bar-episode-watched"
            label={watched(item()) ? t("Mark as unwatched") : t("Mark as watched")}
            icon="check"
            selected={watched(item())}
            filled
            press={() => toggleEpisodeWatched(item())}
          />
          {episode.server
            ? <ListButton small titleId={episode.id} titleName={episode.title} />
            : null}
          {menu()}
        </>
      }
    >
      <Heading
        path={<Path parts={parts().slice(0, 3)} accent={accent()} />}
        title={episode.title}
        meta={[
          episode.aired ? longDate(episode.aired) : "",
          episode.minutes ? t("{n} min", { n: episode.minutes }) : "",
        ].filter(Boolean).join("  ·  ")}
        summary={episode.summary}
      >
        {started(item())
          ? (
            <View style={{ width: 280, gap: 6 }}>
              <ToneProgress fraction={playedFraction(item()) ?? 0} color={progressColor()} />
            </View>
          )
          : null}
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          {plays()
            ? (
              <Button
                id="hero-play"
                wide
                primary
                icon="play"
                label={action()?.label ?? ""}
                press={() => action()?.play()}
              />
            )
            : !detail()
            ? (
              <Button
                id="hero-play"
                wide
                primary
                icon="play"
                label={started(item())
                  ? t("Resume at {item}", { item: time(at(item())) })
                  : t("Play episode")}
                press={() => playVideo(series, item())}
              />
            )
            : null}
          {restarts()
            ? (
              <Button
                quiet
                label={t("Play from start")}
                icon="restart"
                press={() => action()?.restart?.()}
              />
            )
            : !detail() && started(item())
            ? (
              <Button
                quiet
                label={t("Play from start")}
                icon="restart"
                press={() => playVideo(series, item(), true)}
              />
            )
            : null}
          <Circle
            id="episode-watched"
            label={watched(item()) ? t("Mark as unwatched") : t("Mark as watched")}
            icon="check"
            selected={watched(item())}
            filled
            press={() => toggleEpisodeWatched(item())}
          />
          {episode.server
            ? (
              <>
                <ListButton titleId={episode.id} titleName={episode.title} />
                {menu()}
              </>
            )
            : null}
          {previous
            ? (
              <Button
                id="previous-episode"
                quiet
                label={t("Previous episode")}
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
                label={t("Next episode")}
                detail={following.number ? "E" + pad(following.number) : undefined}
                icon="right"
                press={() => openEpisode(series, following)}
              />
            )
            : null}
        </View>
      </Heading>
      <PlayBar cells={cells()} />
      <View style={{ paddingTop: 12, gap: 14 }}>
        <Rail
          id="season-episodes"
          title={t("More from {number}", { number: seasonName(season.number) })}
          note={plural(season.episodes.length, "{n} episode", "{n} episodes")}
          extra={
            <SeeAll
              id="see-all-season"
              label={seasonName(season.number)}
              press={() => openSeason(series, series.seasons.indexOf(season))}
            />
          }
          items={season.episodes}
          itemWidth={tile()}
          more={() => openSeason(series, series.seasons.indexOf(season))}
          keyOf={(e) => e.id}
          cell={(e) => (
            <Tap
              id={"strip-" + e.id}
              label={t("Open episode {number}, {title}", { number: e.number, title: e.title })}
              selected={e.id === episode.id}
              press={() => {
                if (e.id !== episode.id) openEpisode(series, e);
              }}
              hover={{ opacity: 0.84 }}
              style={{ gap: 9, ...rounding.art }}
            >
              <View
                style={{
                  width: "100%",
                  aspectRatio: 16 / 9,
                  ...rounding.art,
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
                        {capitals(t("Now viewing"))}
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
        {people().length
          ? (
            <Rail
              id="episode-cast"
              title={t("Cast and guests")}
              note={String(people().length)}
              items={people()}
              itemWidth={compact() ? 104 : 128}
              keyOf={(c) => c.person + (c.character ?? "")}
              cell={(c) => <FaceTile credit={c} prefix="cast" press={() => openPerson(c.person)} />}
            />
          )
          : null}
      </View>
    </Cinema>
  );
}
