import { computed, type JSX, openUrl, Scroll, Text, untracked, View } from "nsh";
import { useFacts } from "../api/facts";
import { FactRows } from "../components/ItemFacts";
import { toneScope, useArtTone } from "../components/ArtTone";
import { capitals, plural, t, tx } from "../i18n";
import { fromServer, rowTitle } from "../i18n/server";
import type { Clip, Credit, MediaFile, Rating, ScreenTitle, Series, Stream } from "../model";
import {
  bytes,
  count,
  languageName,
  longDate,
  minutes,
  money,
  movieItem,
  score,
  seriesEpisodes,
} from "../library";
import {
  detailOf,
  type DetailSection,
  latest,
  libraries,
  type PageModel,
  type TitleDetail,
  videos,
} from "../api/catalog";
import {
  canPlay,
  episodeLabel,
  isWatched,
  nextItem,
  openLibrary,
  openPerson,
  openSection,
  playRandom,
  playVideo,
  resumeAt,
  unfolded,
} from "../store";
import {
  center,
  compact,
  curve,
  factsWidth,
  fill,
  handheld,
  ink,
  inset,
  radius,
  roomWidth,
  rounding,
  row,
  slab,
  spill,
  tileWidth,
  type,
  width,
} from "../theme";
import { ArtView, Button, Circle, Empty, Tap } from "../components/Controls";
import { Action, TitleCard, toggleWatched } from "../components/Cards";
import { ListButton } from "../components/ListButton";
import { PathBar } from "../components/Path";
import { Cinema, Hero, titlePath } from "../components/Hero";
import { Icon } from "../components/Icon";
import { Heading, Rail, scrollGuard } from "../components/Layout";
import { SeeAll } from "../components/BrowseControls";
import { ItemMenu } from "./admin/ItemMenu";
import { loadLanguageRules } from "../api/languages";
import { useTracks } from "../api/tracks";
import { MissingEpisodes } from "../components/MissingEpisodes";
import { useRecap } from "../components/Recap";
import { useBackdrops } from "../components/Backdrops";
import { LocalExtras } from "../components/LocalExtras";
import { LanguagePicks } from "../components/LanguagePicks";
import { mediaCells, PlayBar, type PlayCell, useVersion } from "../components/PlayBar";
import { listsContaining } from "../api/lists";
import { EpisodeRows, SeasonGrid, toneOf } from "./Season";
import { detailPlayback } from "./videoDetailPlayback";
import {
  ClipCard,
  Elsewhere,
  FaceTile,
  Facts,
  Fold,
  initials,
  LinkChip,
  LinkChips,
  Section,
  SlimItem,
  watchUrl,
} from "../components/Details";

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

interface RatingStyle {
  text: string;
  meter: string;
  word?: string;
  wash?: string;
}

function ratingMeta(r: Rating, accent: string): RatingStyle {
  const pct = r.scale > 0 ? (r.value / r.scale) * 100 : 0;
  if (r.source === "Rotten Tomatoes") {
    return pct >= 60
      ? { text: ink.good, meter: ink.good, word: t("Fresh"), wash: ink.goodWash }
      : { text: ink.poor, meter: ink.poor, word: t("Rotten"), wash: ink.poorWash };
  }
  if (r.source === "Metacritic") {
    if (pct >= 61) {
      return { text: ink.good, meter: ink.good, word: t("Favorable"), wash: ink.goodWash };
    }
    if (pct >= 40) return { text: ink.fair, meter: ink.fair, word: t("Mixed"), wash: ink.fairWash };
    return { text: ink.poor, meter: ink.poor, word: t("Unfavorable"), wash: ink.poorWash };
  }
  return { text: ink.text, meter: accent };
}

function ratingValueText(r: Rating): string {
  const formatted = score(r);
  if (r.source === "Rotten Tomatoes" && !formatted.endsWith("%")) return formatted + "%";
  return formatted;
}

function RatingCards(p: { ratings: Rating[]; accent: string }) {
  const single = p.ratings.length === 1;
  return (
    <View testID="ratings-section" style={{ gap: 12 }}>
      <Label text={t("Ratings")} accent={p.accent} />
      <View style={[row, { flexWrap: "wrap", gap: 10, alignItems: "stretch" }]}>
        <Each of={p.ratings} key={(r) => r.source}>
          {(item) => {
            const r = item();
            const meta = ratingMeta(r, p.accent);
            const value = ratingValueText(r);
            const pct = r.scale > 0 ? Math.min(100, Math.max(0, (r.value / r.scale) * 100)) : 0;
            const votes = r.votes && r.votes > 0
              ? plural([r.votes, count(r.votes)], "{n} votes", "{n} votes")
              : "";
            const key = slug(r.source);
            const a11y = [
              r.source + ": " + value,
              r.scale !== 100 ? t("out of {scale}", { scale: r.scale }) : "",
              meta.word ?? "",
              votes,
            ]
              .filter(Boolean)
              .join(", ");
            return (
              <View
                testID={"rating-" + key}
                accessible
                accessibilityLabel={a11y}
                style={{
                  width: single ? "100%" : ("48.2%" as const),
                  maxWidth: single ? 260 : undefined,
                  backgroundColor: ink.surface,
                  ...slab(),
                  ...rounding.card,
                  borderWidth: 1,
                  borderColor: ink.rule,
                  padding: 12,
                  gap: 8,
                }}
              >
                <Text
                  style={[type.mono, {
                    fontSize: 10.5,
                    letterSpacing: 1.1,
                    color: ink.muted,
                    numberOfLines: 1,
                  }]}
                >
                  {r.source.toUpperCase()}
                </Text>
                <View
                  style={[row, {
                    gap: 6,
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                  }]}
                >
                  <View style={[row, { gap: 5, alignItems: "baseline" }]}>
                    <Text style={[type.figure, { fontSize: 22, color: meta.text }]}>{value}</Text>
                    {r.scale !== 100
                      ? (
                        <Text style={[type.meta, { fontSize: 12, color: ink.muted }]}>
                          {"/ " + r.scale}
                        </Text>
                      )
                      : null}
                  </View>
                  {meta.word && meta.wash
                    ? (
                      <View
                        style={{
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                          borderRadius: 4,
                          backgroundColor: meta.wash,
                        }}
                      >
                        <Text
                          style={[type.mono, {
                            fontSize: 9.5,
                            letterSpacing: 0.8,
                            color: meta.text,
                          }]}
                        >
                          {meta.word}
                        </Text>
                      </View>
                    )
                    : null}
                </View>
                <View
                  testID={"rating-meter-" + key}
                  style={{
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: ink.track,
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      height: 4,
                      borderRadius: 2,
                      width: `${pct}%` as const,
                      // Read here, so that the bar follows a color that arrives later.
                      backgroundColor: ratingMeta(item(), p.accent).meter,
                    }}
                  />
                </View>
                {votes
                  ? <Text style={[type.meta, { fontSize: 11.5, color: ink.muted }]}>{votes}</Text>
                  : null}
              </View>
            );
          }}
        </Each>
      </View>
    </View>
  );
}

const streams = (list: Stream[]) =>
  list.map((s) => [fromServer(s.language), s.title, s.codec, s.channels].filter(Boolean).join(" "))
    .join(
      "  ·  ",
    );

function ledger(entry: ScreenTitle, file?: MediaFile, accent = ink.accent): PlayCell[] {
  const cells: PlayCell[] = [];
  if (entry.kind === "movie") {
    const runtime = entry.server?.runtime_minutes ?? file?.minutes ?? entry.minutes;
    if (runtime) cells.push({ label: t("Runtime"), value: minutes(runtime), note: file?.edition });
    if (entry.rating) {
      cells.push({
        label: t("Rated"),
        value: [entry.rating, entry.ratingCountry].filter(Boolean).join(" · "),
      });
    }
  } else {
    const record = latest(entry.server);
    const held = record?.total_count ??
      entry.seasons.reduce((total, s) => total + (s.count ?? s.episodes.length), 0);
    cells.push({
      label: t("In library"),
      // The provider's count can leave out a season or the specials.
      value: held < (entry.total?.episodes ?? 0)
        ? t("{held} of {episodes}", { held, episodes: entry.total!.episodes })
        : String(held),
      note: plural(held, "episodes", "episodes"),
    });
    // Once a series is under way, the episode the server picked.
    const next = held ? nextItem(entry) : undefined;
    if (next?.episode && (record ? record.watch_state === "in_progress" : resumeAt(next) > 0)) {
      cells.push({
        label: t("Up next"),
        value: episodeLabel(next),
        note: next.episode.title,
        color: accent,
      });
    }
    if (entry.network) {
      cells.push({
        label: tx("a TV channel", "Network"),
        value: entry.network,
        note: fromServer(entry.status),
      });
    }
    const air = entry.airing?.next ?? entry.airing?.last;
    if (air) {
      cells.push({
        label: entry.airing?.next ? t("Next airing") : t("Last aired"),
        value: longDate(air.date),
        note: "S" + air.season + (air.episode ? " E" + air.episode : "") + "  ·  " + air.title,
      });
    }
  }
  return cells;
}

// The body splits into a main column and a facts column when both stay readable.
const split = () => !compact() && roomWidth() >= 980;
const side = factsWidth;
const column =
  () => (split() ? roomWidth() - inset() * 2 - side() - 44 : roomWidth() - inset() * 2);
const poster = () => tileWidth(column(), Math.max(3, Math.round(column() / 172)));
const names = (list: Credit[], job: string) =>
  list
    .filter((c) => c.job === job)
    .map((c) => c.name)
    .join(", ");

function Label(p: { text: string; accent?: string }) {
  const tone = toneScope();
  return <Text style={[type.mono, { color: p.accent ?? tone().accent }]}>{capitals(p.text)}</Text>;
}

function creditRows(entry: ScreenTitle) {
  const crew = entry.crew ?? [];
  const credits: [string, string][] = [
    [
      entry.kind === "movie" ? t("Directed by") : t("Created by"),
      names(crew, entry.kind === "movie" ? "Director" : "Creator"),
    ],
    [t("Written by"), names(crew, "Screenplay") || names(crew, "Writer")],
    [t("Based on"), names(crew, "Novel") && t("Novel by {crew}", { crew: names(crew, "Novel") })],
    [t("Music"), names(crew, "Original Music Composer")],
    [t("Camera"), names(crew, "Director of Photography")],
    [t("Studio"), (entry.studios ?? []).slice(0, 2).join(", ")],
    [t("Language"), entry.language ? languageName(entry.language) : ""],
    [t("Released"), entry.released ? longDate(entry.released) : ""],
  ];
  if (entry.kind === "movie") {
    credits.push([t("Budget"), entry.budget ? money(entry.budget) : ""], [
      t("Box office"),
      entry.revenue ? money(entry.revenue) : "",
    ]);
  }
  return credits.filter((r) => r[1]);
}
const hasFacets = (entry: ScreenTitle, f?: MediaFile) =>
  !!(
    creditRows(entry).length ||
    f ||
    entry.keywords?.length ||
    entry.sites?.length ||
    entry.ratings?.length ||
    entry.server ||
    (entry.kind !== "movie" && entry.airing)
  );

// Ratings, credits, file details, keywords, and links beside the main column.
function Facets(p: { title: ScreenTitle; file?: MediaFile; accent: string; customTone?: string }) {
  const entry = p.title;
  const f = p.file;
  const facts = useFacts(() => entry.server?.id);
  const credits = creditRows(entry);
  const sources = [...new Set((entry.ratings ?? []).map((r) => r.source))];
  const airing = entry.kind !== "movie" && !!entry.airing;
  if (entry.server) void loadLanguageRules();
  return (
    <View style={{ gap: 26 }}>
      {entry.ratings?.length ? <RatingCards ratings={entry.ratings} accent={p.accent} /> : null}
      <FactRows answer={facts()} />
      {credits.length
        ? (
          <View style={{ gap: 14 }}>
            <Label text={t("Credits")} accent={p.accent} />
            <Facts rows={credits} />
          </View>
        )
        : null}
      {f
        ? (
          <View style={{ gap: 14 }}>
            <Label text={t("File")} accent={p.accent} />
            <Facts
              rows={[
                [t("Edition"), f.edition ?? ""],
                [t("File length"), entry.server && f.minutes ? minutes(f.minutes) : ""],
                [
                  t("Format"),
                  [
                    f.container,
                    f.gigabytes ? bytes(f.gigabytes * 1e9) : "",
                  ]
                    .filter(Boolean)
                    .join("  ·  "),
                ],
                [t("Video"), [f.resolution, f.video, f.hdr].filter(Boolean).join("  ·  ")],
                [t("Audio"), streams(f.audio)],
                [t("Subtitles"), streams(f.subtitles)],
              ]}
            />
          </View>
        )
        : null}
      {entry.server
        ? (
          <View testID="title-languages" style={{ gap: 12 }}>
            <Label text={t("Languages")} accent={p.accent} />
            <LanguagePicks
              stacked
              wider={t("As in Settings")}
              target={{
                id: entry.server.id,
                kind: entry.kind === "movie" ? "movie" : "series",
                title: entry.title,
              }}
            />
            <Text style={type.meta}>
              {entry.kind === "movie"
                ? t("Changing a track in the player changes these.")
                : t("Used for every episode. Changing a track in the player changes these.")}
            </Text>
          </View>
        )
        : null}
      {entry.keywords?.length
        ? (
          <View style={{ gap: 12 }}>
            <Label text={t("Keywords")} accent={p.accent} />
            <LinkChips
              items={entry.keywords.slice(0, 12)}
              tone={p.customTone}
              open={(keyword) =>
                openLibrary({ group: entry.kind === "movie" ? "movies" : "tv", keyword })}
            />
          </View>
        )
        : null}
      {entry.sites?.length
        ? (
          <View style={{ gap: 12 }}>
            <Label text={t("Links")} accent={p.accent} />
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              <Each of={entry.sites} key={(s) => s.name}>
                {(s) => <LinkChip name={s().name} url={s().url} />}
              </Each>
            </View>
          </View>
        )
        : null}
      {sources.length || airing
        ? (
          <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
            {[
              sources.length ? t("Ratings from {sources}.", { sources: sources.join(", ") }) : "",
              airing ? t("Broadcast schedule from TVmaze (CC BY-SA).") : "",
            ]
              .filter(Boolean)
              .join(" ")}
          </Text>
        )
        : null}
    </View>
  );
}

interface ClipGroup {
  label: string;
  items: Clip[];
}

const clipOrder = () => ([
  t("Trailers"),
  t("Teasers"),
  t("Clips"),
  t("Featurettes"),
  t("Behind the scenes"),
] as const);

function clipBucket(kind: string): string {
  const trimmed = kind.trim();
  if (/^trailer/i.test(trimmed)) return t("Trailers");
  if (/^teaser/i.test(trimmed)) return t("Teasers");
  if (/^clip/i.test(trimmed)) return t("Clips");
  if (/^featurette/i.test(trimmed)) return t("Featurettes");
  if (/behind\s+the\s+scenes/i.test(trimmed)) return t("Behind the scenes");
  return trimmed || t("Other");
}

function groupClips(clips: Clip[]): ClipGroup[] {
  const map = new Map<string, Clip[]>();
  const extras: string[] = [];
  for (const clip of clips) {
    const label = clipBucket(clip.kind);
    const list = map.get(label);
    if (list) list.push(clip);
    else {
      map.set(label, [clip]);
      if (!(clipOrder() as readonly string[]).includes(label)) extras.push(label);
    }
  }
  const ordered = [...clipOrder(), ...extras];
  return ordered.flatMap((label) => {
    const items = map.get(label);
    return items?.length ? [{ label, items }] : [];
  });
}

// Trailers and extras grouped by type, keeping the fold-clips toggle contract.
function ClipGroups(p: { clips: Clip[]; accent: string; title?: string; count?: number }) {
  const groups = groupClips(p.clips);
  const title = p.title ?? t("Trailers and extras");
  const open = () => !!unfolded().clips;
  const toggle = (
    <Tap
      depth="raised"
      id="fold-clips"
      label={open() ? t("Show less of {title}", { title }) : t("Show all of {title}", { title })}
      selected={open()}
      press={() => unfolded.update((all) => ({ ...all, clips: !open() }))}
      style={[row, {
        gap: 6,
        height: 34,
        paddingHorizontal: 12,
        borderRadius: radius.round,
        backgroundColor: ink.surface,
      }]}
    >
      <Text style={[type.label, { fontSize: 13, color: ink.secondary }]}>
        {open() ? t("Show less") : tx("the whole text", "Show all")}
      </Text>
      <View style={{ transform: [{ rotate: open() ? "-90deg" : "90deg" }] }}>
        <Icon name="right" size={13} color={ink.muted} />
      </View>
    </Tap>
  );
  return (
    <View style={{ gap: 14 }}>
      <View style={[row, { gap: 10, minHeight: 40 }]}>
        <Heading mono title={title} count={p.count ?? p.clips.length} />
        <View style={{ flex: 1 }} />
        {toggle}
      </View>
      <View style={{ height: 1, backgroundColor: ink.rule, marginTop: -6 }} />
      <View style={{ gap: open() ? 22 : 14 }}>
        <Each of={groups} key={(g) => g.label}>
          {(group) => (
            <View testID={"clip-group-" + slug(group().label)} style={{ gap: 10 }}>
              <View style={[row, { gap: 8 }]}>
                <Text
                  style={[type.mono, { fontSize: 11, letterSpacing: 1.4, color: ink.secondary }]}
                >
                  {capitals(group().label)}
                </Text>
                <Text style={[type.mono, { fontSize: 11, letterSpacing: 1, color: p.accent }]}>
                  {String(group().items.length)}
                </Text>
              </View>
              <Scroll
                {...scrollGuard()}
                horizontal
                scrollbar={false}
                style={spill.row}
                contentStyle={{
                  flexDirection: "row",
                  gap: open() ? 16 : 10,
                  ...spill.content,
                  alignItems: "flex-start",
                }}
              >
                <Each of={group().items} key={(c) => c.id}>
                  {(c) => (
                    <View style={{ width: !open() ? 250 : compact() ? 220 : 254 }}>
                      {open() ? <ClipCard clip={c()} /> : (
                        <SlimItem
                          id={"clip-" + c().id}
                          label={t("Watch {title} on YouTube", { title: c().title })}
                          title={c().title}
                          note={c().kind}
                          art={c().thumb}
                          shape="wide"
                          press={() => void openUrl(watchUrl(c()))}
                        />
                      )}
                    </View>
                  )}
                </Each>
              </Scroll>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

// The billed cast as a compact grid beside the facts column.
function CastGrid(p: { cast: Credit[]; title: string; count: number; extra?: JSX.Element }) {
  const shown = p.cast.slice(0, 12);
  const columns = () => (compact() ? 1 : width() >= 1280 ? 3 : 2);
  return (
    <Section flush title={p.title} count={p.count} extra={p.extra}>
      <View style={[row, { flexWrap: "wrap", rowGap: 6, columnGap: 10, alignItems: "flex-start" }]}>
        <Each of={shown} key={(c) => c.person + (c.character ?? "")}>
          {(c) => (
            <View style={{ width: `${Math.floor(1000 / columns()) / 10 - 1}%` as const }}>
              <Tap
                id={"cast-" + c().person}
                label={c().character
                  ? t("{name} as {character}", { name: c().name, character: c().character! })
                  : c().name}
                press={() => openPerson(c().person)}
                style={[row, { gap: 12, padding: 6, ...rounding.card }]}
              >
                <View
                  style={[center, {
                    width: 52,
                    height: 52,
                    borderRadius: 26,
                    borderCurve: curve(),
                    overflow: "hidden",
                  }]}
                >
                  {c().photo
                    ? <ArtView src={c().photo} position="50% 20%" />
                    : (
                      <View style={[fill, center, { backgroundColor: ink.raised }]}>
                        <Text style={[type.label, { color: ink.muted }]}>{initials(c().name)}</Text>
                      </View>
                    )}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{c().name}</Text>
                  <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                    {c().character ?? fromServer(c().job) ?? ""}
                  </Text>
                </View>
              </Tap>
            </View>
          )}
        </Each>
      </View>
    </Section>
  );
}

function Cast(p: { item: ScreenTitle; title?: string; count?: number }) {
  const cast = p.item.cast ?? [];
  const title = p.title ?? t("Cast");
  const count = p.count ?? cast.length;
  return (
    <Fold
      kind="cast"
      title={title}
      items={cast}
      keyOf={(c) => c.person + (c.character ?? "")}
      slimWidth={186}
      slim={(c) => (
        <SlimItem
          id={"cast-" + c.person}
          label={c.character
            ? t("{name} as {character}", { name: c.name, character: c.character })
            : c.name}
          title={c.name}
          note={c.character ?? fromServer(c.job)}
          art={c.photo}
          initials={initials(c.name)}
          shape="round"
          press={() => openPerson(c.person)}
        />
      )}
    >
      {(toggle) =>
        p.item.kind === "movie" && !compact()
          ? <CastGrid cast={cast} title={title} count={count} extra={toggle} />
          : (
            <Rail
              flush
              id="cast"
              title={title}
              note={String(count)}
              extra={toggle}
              items={cast}
              itemWidth={compact() ? 104 : 128}
              keyOf={(c) => c.person + (c.character ?? "")}
              cell={(c) => <FaceTile credit={c} prefix="cast" press={() => openPerson(c.person)} />}
            />
          )}
    </Fold>
  );
}

function ServerSection(
  p: { item: ScreenTitle; section: DetailSection; detail: TitleDetail; context?: PageModel },
) {
  const tone = toneScope();
  const s = () => p.section;
  if (s().layout === "seasons" && p.item.kind !== "movie") {
    const series = () => p.item as Series;
    const seasons = () => {
      const byId = new Map(series().seasons.map((season) => [season.id, season]));
      return (p.context?.page?.shelves[s().shelf ?? "children"] ?? []).flatMap((id) =>
        byId.get(id) ?? []
      );
    };
    return (
      <SeasonGrid series={series()} title={rowTitle(s())} count={s().total} seasons={seasons()} />
    );
  }
  if (s().layout === "episodes") {
    const episodes = computed(() => p.detail.episodes(s()));
    return episodes()[0]
      ? (
        <Section flush title={rowTitle(s())} count={s().total}>
          <EpisodeRows
            series={episodes()[0].series}
            season={episodes()[0].season}
            episodes={episodes().map(({ episode }) => episode)}
          />
        </Section>
      )
      : null;
  }
  if (s().layout === "cast" && p.item.cast?.length) {
    return <Cast item={p.item} title={rowTitle(s())} count={s().total} />;
  }
  if (s().layout === "extras" && p.item.clips?.length) {
    return (
      <ClipGroups
        clips={p.item.clips}
        accent={toneOf(p.item) ?? tone().accent}
        title={rowTitle(s())}
        count={s().total}
      />
    );
  }
  if (s().layout !== "posters") return null;
  const open = () => {
    const more = s().more;
    if (more?.view === "person") openPerson(more.person, more.library_id ?? null);
    if (more?.view === "library") {
      openLibrary({
        ...more,
        library_id: more.library_id ?? undefined,
        collection_label: rowTitle(s()),
      });
    }
  };
  const hasMore = () => s().more?.view === "person" || s().more?.view === "library";
  return (
    <Rail
      flush
      id={s().id}
      title={rowTitle(s())}
      note={plural(s().total, "{n} title", "{n} titles")}
      items={p.detail.titles(s())}
      itemWidth={poster()}
      keyOf={(entry) => entry.id}
      cell={(entry) => <TitleCard item={entry} prefix={s().id} />}
      more={hasMore() ? open : undefined}
      extra={hasMore()
        ? <SeeAll id={"see-all-" + s().id} label={rowTitle(s())} press={open} />
        : null}
    />
  );
}

// One season lists its episodes here; several seasons open their own pages.
function Seasons(p: { series: Series }) {
  if (!seriesEpisodes(p.series).length) {
    return (
      <Section flush title={t("Episodes")} count={0}>
        <Empty
          title={t("No episodes yet")}
          text={t("This series has no episodes in your library yet.")}
          action={t("Browse TV shows")}
          press={() => openSection("TV")}
        />
      </Section>
    );
  }
  return p.series.seasons.length > 1
    ? <SeasonGrid series={p.series} />
    : (
      <Section flush title={t("Episodes")} count={seriesEpisodes(p.series).length}>
        <EpisodeRows series={p.series} season={p.series.seasons[0]} />
      </Section>
    );
}

export function VideoDetail(p: { item: ScreenTitle; context?: PageModel }) {
  const title = p.item;
  const detail = () => detailOf(p.item);
  // The object is new after every answer. A branch on it would build the page's sections again.
  const hasDetail = computed(() => !!detail());
  const playback = computed(() => detail() ? detailPlayback(p.item, p.item) : undefined);
  const action = () => playback()?.action;
  const version = useVersion(() => title.files, () => title.server?.video_versions);
  const file = version.file;
  const tracks = title.kind === "movie" ? useTracks(title.server?.id, version.chosen) : undefined;
  const all = detail() ? [] : p.context?.screens ?? untracked(videos);
  const director = title.crew?.find((c) => c.job === "Director" || c.job === "Creator");
  const byDirector = director
    ? all.filter(
      (entry) =>
        entry.id !== title.id &&
        [...(entry.cast ?? []), ...(entry.crew ?? [])].some((c) => c.person === director.person),
    )
    : [];
  const collection = title.collection
    ? untracked(libraries).Movies.collections[title.collection]
    : undefined;
  const members = (collection ?? [])
    .flatMap((id) => all.filter((v) => v.id === id))
    .sort((a, b) => a.year - b.year);
  const related = (title.related ?? []).map((r) => ({
    ...r,
    title_: r.owned && all.find((v) => v.id === r.owned),
  }));
  // A series without episodes, or a server movie without files, has nothing to play.
  const next =
    () => (title.kind === "movie" ? movieItem(title, undefined, file()) : nextItem(title));
  const playable = () =>
    title.kind === "movie"
      ? !title.server ||
        (!!file() && file()?.available !== false && title.server.playable !== false)
      : canPlay(title, next());
  const resumed = () => resumeAt(next()) > 0;
  const pictures = title.server && useBackdrops({ id: title.server.id, title: title.title });
  const album = computed(() => (pictures ? pictures.count() > 1 : false));
  const drawable = computed(() => title.kind !== "movie" && !!next().episode);
  const random = () => {
    if (title.kind !== "movie") return playRandom(title);
  };
  const tone = useArtTone(() => [title.poster, title.backdrop]);
  const accent = () => toneOf(title) ?? tone().accent;
  const customTone = () => toneOf(title);
  const cells = computed(() => [
    ...ledger(p.item, file(), accent()),
    ...(title.kind === "movie"
      ? mediaCells({
        target: { id: title.server?.id ?? title.id, kind: "movie", title: title.title },
        item: title.server?.id,
        file: file(),
        tracks: tracks?.(),
        versions: version.cell(),
      })
      : []),
  ]);
  // Branches of the page hang on these, so each is a kept yes or no.
  const facets = computed(() => hasFacets(title, file()));
  // Missing episodes and local extras follow a series' seasons.
  const seasonSection = () =>
    title.kind === "movie"
      ? undefined
      : detail()?.view.sections.find((s) => s.layout === "seasons" || s.layout === "episodes")?.id;
  const hasSeasons = computed(() => seasonSection() !== undefined);
  const hasMain = computed(() =>
    detail() ? !!detail()!.view.sections.length : (
      title.kind !== "movie" ||
      !!title.cast?.length ||
      !!title.clips?.length ||
      members.length > 1 ||
      !!byDirector.length ||
      !!related.length
    )
  );
  const story = useRecap(title);
  const menu = () => (
    <ItemMenu
      id={title.id}
      library={title.server?.library_id}
      kind={title.kind}
      title={title.title}
      subtitles={title.server && title.kind === "movie" ? { file: file()?.id } : undefined}
    >
      {drawable() || album() || story.begun()
        ? (
          <>
            {drawable()
              ? <Action icon="shuffle" label={t("Play a random episode")} run={random} />
              : null}
            {story.begun()
              ? <Action icon="restart" label={t("Previously on…")} run={story.show} />
              : null}
            {album()
              ? (
                <Action
                  icon="image"
                  label={t("Pictures")}
                  run={() => pictures && pictures.open()}
                />
              )
              : null}
          </>
        )
        : null}
    </ItemMenu>
  );
  return (
    <Cinema
      item={title}
      bar={
        <>
          <PathBar
            parts={[...titlePath(title), { id: "go-to-title", label: title.title }]}
            art={title.poster ?? title.backdrop}
            note={playback()?.subtitle ||
              (!detail() && playable() && next().episode ? next().subtitle : undefined)}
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
            : !detail() && playable()
            ? (
              <Button
                small
                primary
                icon="play"
                label={resumed() ? t("Resume") : t("Play")}
                press={() => playVideo(title, next())}
              />
            )
            : null}
          {handheld() ? null : (
            <Circle
              id="bar-watched"
              label={isWatched(title) ? t("Mark as unwatched") : t("Mark as watched")}
              icon="check"
              selected={isWatched(title)}
              filled
              press={() => toggleWatched(title)}
            />
          )}
          {handheld() ? null : <ListButton small titleId={title.id} titleName={title.title} />}
          {menu()}
        </>
      }
    >
      <Hero
        item={p.item}
        playback={playback()}
        file={file()}
        chooseFile={(f) => version.choose(f.id)}
        actions={
          <>
            {story.button()}
            {menu()}
            {pictures ? pictures.view : null}
          </>
        }
      />
      {listsContaining(title.id).length
        ? (
          <View
            style={[
              row,
              {
                gap: 8,
                flexWrap: "wrap",
                paddingHorizontal: inset(),
                paddingBottom: cells().length ? 16 : 8,
              },
            ]}
          >
            <Each of={listsContaining(title.id)} key={(l) => l.id}>
              {(l) => (
                <Tap
                  depth="raised"
                  id={"title-list-" + l().id}
                  label={t("Open list {name}", { name: l().name })}
                  press={() => openSection("My list", l().id)}
                  style={[
                    row,
                    center,
                    {
                      gap: 6,
                      minHeight: 40,
                      paddingHorizontal: 12,
                      borderRadius: radius.round,
                      backgroundColor: ink.surface,
                    },
                  ]}
                >
                  <Icon name="queue" size={13} color={tone().accent} />
                  <Text style={[type.label, { fontSize: 13 }]}>{l().name}</Text>
                </Tap>
              )}
            </Each>
          </View>
        )
        : null}
      {cells().length ? <PlayBar cells={cells()} /> : null}
      {hasMain() || facets()
        ? (
          <View
            style={{
              flexDirection: split() && hasMain() && facets() ? "row" : "column",
              alignItems: "flex-start",
              gap: split() ? 44 : 30,
              paddingHorizontal: inset(),
              paddingTop: 28,
            }}
          >
            {hasMain()
              ? (
                <View
                  style={[
                    { gap: 34 },
                    split() && facets() ? { flex: 1, minWidth: 0 } : { width: "100%" },
                  ]}
                >
                  {title.server && (title.kind === "movie" || !hasSeasons())
                    ? <LocalExtras id={title.server.id} accent={accent()} />
                    : null}
                  {hasDetail()
                    ? (
                      <Each of={detail()!.view.sections} key={(section) => section.id}>
                        {(section) => (
                          <>
                            <ServerSection
                              item={p.item}
                              section={section()}
                              detail={detail()!}
                              context={p.context}
                            />
                            {title.server && section().id === seasonSection()
                              ? (
                                <>
                                  <MissingEpisodes series={title.server.id} title={title.title} />
                                  <LocalExtras id={title.server.id} accent={accent()} />
                                </>
                              )
                              : null}
                          </>
                        )}
                      </Each>
                    )
                    : (
                      <>
                        {title.kind !== "movie" ? <Seasons series={p.item as Series} /> : null}
                        {title.cast?.length ? <Cast item={title} /> : null}
                        {title.clips?.length
                          ? <ClipGroups clips={title.clips} accent={accent()} />
                          : null}
                        {members.length > 1
                          ? (
                            <Rail
                              flush
                              id="collection"
                              title={title.collection!}
                              note={plural(members.length, "{n} titles", "{n} titles")}
                              items={members}
                              itemWidth={poster()}
                              keyOf={(entry) => entry.id}
                              cell={(entry) => <TitleCard item={entry} prefix="collection" />}
                            />
                          )
                          : null}
                        {byDirector.length
                          ? (
                            <Rail
                              flush
                              id="director"
                              title={t("More from {name}", { name: director!.name })}
                              note={plural(byDirector.length, "{n} title", "{n} titles")}
                              items={byDirector}
                              itemWidth={poster()}
                              more={() => openPerson(director!.person)}
                              extra={
                                <SeeAll
                                  id="see-all-director"
                                  label={director!.name}
                                  press={() => openPerson(director!.person)}
                                />
                              }
                              keyOf={(entry) => entry.id}
                              cell={(entry) => <TitleCard item={entry} prefix="director" />}
                            />
                          )
                          : null}
                        {related.length
                          ? (
                            <Rail
                              flush
                              id="related"
                              title={tx("heading above similar films and shows", "More like this")}
                              note={plural(related.length, "{n} title", "{n} titles")}
                              items={related}
                              itemWidth={poster()}
                              keyOf={(r) => r.id}
                              cell={(r) => (r.title_
                                ? <TitleCard item={r.title_} prefix="related" />
                                : <Elsewhere item={r} />)}
                            />
                          )
                          : null}
                      </>
                    )}
                </View>
              )
              : null}
            {facets()
              ? (
                <View
                  style={split() && hasMain()
                    ? { width: side() }
                    : { width: "100%", maxWidth: hasMain() ? undefined : 460 }}
                >
                  <Facets title={title} file={file()} accent={accent()} customTone={customTone()} />
                </View>
              )
              : null}
          </View>
        )
        : null}
    </Cinema>
  );
}
