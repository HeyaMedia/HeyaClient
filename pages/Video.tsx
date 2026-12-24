import { computed, type JSX, openUrl, Scroll, signal, Text, untracked, View } from "nsh";
import type { Clip, Credit, MediaFile, Rating, ScreenTitle, Series, Stream } from "../model";
import {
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
  current,
  episodeLabel,
  nextItem,
  openLibrary,
  openPerson,
  openSection,
  playRandom,
  playVideo,
  preferredEdition,
  resumeAt,
  unfolded,
} from "../store";
import { center, compact, fill, ink, inset, radius, row, tileWidth, type, width } from "../theme";
import { ArtView, Button, Empty, Tap } from "../components/Controls";
import { Action, TitleCard } from "../components/Cards";
import { Cinema, CompactTitle, Hero } from "../components/Hero";
import { Icon } from "../components/Icon";
import { Heading, Rail, scrollGuard } from "../components/Layout";
import { SeeAll } from "../components/BrowseControls";
import { ItemMenu } from "./admin/ItemMenu";
import { loadLanguageRules } from "../api/languages";
import { MissingEpisodes } from "../components/MissingEpisodes";
import { useBackdrops } from "../components/Backdrops";
import { LocalExtras } from "../components/LocalExtras";
import { LanguagePicks } from "../components/LanguagePicks";
import { listsContaining } from "../api/lists";
import { EpisodeRows, SeasonGrid, titleTone, toneOf } from "./Season";
import { detailPlayback } from "./videoDetailPlayback";
import {
  type Cell,
  ClipCard,
  Elsewhere,
  FaceTile,
  Facts,
  Fold,
  initials,
  Ledger,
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
      ? { text: ink.good, meter: ink.good, word: "Fresh", wash: ink.goodWash }
      : { text: ink.poor, meter: ink.poor, word: "Rotten", wash: ink.poorWash };
  }
  if (r.source === "Metacritic") {
    if (pct >= 61) {
      return { text: ink.good, meter: ink.good, word: "Favorable", wash: ink.goodWash };
    }
    if (pct >= 40) return { text: ink.fair, meter: ink.fair, word: "Mixed", wash: ink.fairWash };
    return { text: ink.poor, meter: ink.poor, word: "Unfavorable", wash: ink.poorWash };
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
      <Label text="Ratings" accent={p.accent} />
      <View style={[row, { flexWrap: "wrap", gap: 10, alignItems: "stretch" }]}>
        <Each of={p.ratings} key={(r) => r.source}>
          {(item) => {
            const r = item();
            const meta = ratingMeta(r, p.accent);
            const value = ratingValueText(r);
            const pct = r.scale > 0 ? Math.min(100, Math.max(0, (r.value / r.scale) * 100)) : 0;
            const votes = r.votes && r.votes > 0 ? count(r.votes) + " votes" : "";
            const key = slug(r.source);
            const a11y = [
              r.source + ": " + value,
              r.scale !== 100 ? "out of " + r.scale : "",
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
                  borderRadius: radius.card,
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
                      backgroundColor: meta.meter,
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
  list.map((s) => [s.language, s.title, s.codec, s.channels].filter(Boolean).join(" ")).join(
    "  ·  ",
  );

function ledger(t: ScreenTitle, file?: MediaFile, accent = ink.accent): Cell[] {
  const cells: Cell[] = [];
  if (t.kind === "movie") {
    const runtime = t.server?.runtime_minutes ?? file?.minutes ?? t.minutes;
    if (runtime) cells.push({ label: "Runtime", value: minutes(runtime), note: file?.edition });
    if (t.rating) {
      cells.push({
        label: "Rated",
        value: [t.rating, t.ratingCountry].filter(Boolean).join(" · "),
        note: t.countries?.includes("US") ? "US" : undefined,
      });
    }
  } else {
    const record = latest(t.server);
    const held = record?.total_count ??
      t.seasons.reduce((total, s) => total + (s.count ?? s.episodes.length), 0);
    cells.push({
      label: "In library",
      // The provider's count can leave out a season or the specials.
      value: held < (t.total?.episodes ?? 0) ? held + " of " + t.total!.episodes : String(held),
      note: "episodes",
    });
    // Once a series is under way, the episode the server picked; a sample's in progress.
    const next = held ? nextItem(t) : undefined;
    if (next?.episode && (record ? record.watch_state === "in_progress" : resumeAt(next) > 0)) {
      cells.push({
        label: "Up next",
        value: episodeLabel(next),
        note: next.episode.title,
        color: accent,
      });
    }
    if (t.network) cells.push({ label: "Network", value: t.network, note: t.status });
    const air = t.airing?.next ?? t.airing?.last;
    if (air) {
      cells.push({
        label: t.airing?.next ? "Next airing" : "Last aired",
        value: longDate(air.date),
        note: "S" + air.season + (air.episode ? " E" + air.episode : "") + "  ·  " + air.title,
      });
    }
  }
  if (file) {
    if (file.resolution) {
      cells.push({
        label: "Video",
        value: file.resolution,
        note: [file.video.split(" ")[0], file.hdr].filter(Boolean).join(" · "),
      });
    }
    const audio = file.audio.find((a) => a.default) ?? file.audio[0];
    if (audio?.codec) {
      cells.push({
        label: "Audio",
        value: audio.codec,
        note: [audio.channels, audio.language].filter(Boolean).join(" · "),
      });
    }
  }
  return cells;
}

// The body splits into a main column and a facts column when both stay readable.
const split = () => !compact() && width() >= 980;
const side = () => (width() >= 1280 ? 380 : 330);
const column = () => (split() ? width() - inset() * 2 - side() - 44 : width() - inset() * 2);
const poster = () => tileWidth(column(), Math.max(3, Math.round(column() / 172)));
const names = (list: Credit[], job: string) =>
  list
    .filter((c) => c.job === job)
    .map((c) => c.name)
    .join(", ");

function Label(p: { text: string; accent?: string }) {
  return <Text style={[type.mono, { color: p.accent ?? ink.accent }]}>{p.text.toUpperCase()}</Text>;
}

function creditRows(t: ScreenTitle) {
  const crew = t.crew ?? [];
  const credits: [string, string][] = [
    [
      t.kind === "movie" ? "Directed by" : "Created by",
      names(crew, t.kind === "movie" ? "Director" : "Creator"),
    ],
    ["Written by", names(crew, "Screenplay") || names(crew, "Writer")],
    ["Based on", names(crew, "Novel") && "Novel by " + names(crew, "Novel")],
    ["Music", names(crew, "Original Music Composer")],
    ["Camera", names(crew, "Director of Photography")],
    ["Studio", (t.studios ?? []).slice(0, 2).join(", ")],
    ["Language", t.language ? languageName(t.language) : ""],
    ["Released", t.released ? longDate(t.released) : ""],
  ];
  if (t.kind === "movie") {
    credits.push(["Budget", t.budget ? money(t.budget) : ""], [
      "Box office",
      t.revenue ? money(t.revenue) : "",
    ]);
  }
  return credits.filter((r) => r[1]);
}
const hasFacets = (t: ScreenTitle, f?: MediaFile) =>
  !!(
    creditRows(t).length ||
    f ||
    t.keywords?.length ||
    t.sites?.length ||
    t.ratings?.length ||
    t.server ||
    (t.kind !== "movie" && t.airing)
  );

// Ratings, credits, file details, keywords, and links beside the main column.
function Facets(p: { title: ScreenTitle; file?: MediaFile; accent: string; customTone?: string }) {
  const t = p.title;
  const f = p.file;
  const credits = creditRows(t);
  const sources = [...new Set((t.ratings ?? []).map((r) => r.source))];
  const airing = t.kind !== "movie" && !!t.airing;
  if (t.server) void loadLanguageRules();
  return (
    <View style={{ gap: 26 }}>
      {t.ratings?.length ? <RatingCards ratings={t.ratings} accent={p.accent} /> : null}
      {credits.length
        ? (
          <View style={{ gap: 14 }}>
            <Label text="Credits" accent={p.accent} />
            <Facts rows={credits} />
          </View>
        )
        : null}
      {f
        ? (
          <View style={{ gap: 14 }}>
            <Label text="File" accent={p.accent} />
            <Facts
              rows={[
                ["Edition", f.edition ?? ""],
                ["File length", t.server && f.minutes ? minutes(f.minutes) : ""],
                [
                  "Format",
                  [
                    f.container,
                    f.gigabytes
                      ? f.gigabytes < 0.1
                        ? Math.max(1, Math.round(f.gigabytes * 1024)) + " MB"
                        : f.gigabytes.toFixed(1) + " GB"
                      : "",
                  ]
                    .filter(Boolean)
                    .join("  ·  "),
                ],
                ["Video", [f.resolution, f.video, f.hdr].filter(Boolean).join("  ·  ")],
                ["Audio", streams(f.audio)],
                ["Subtitles", streams(f.subtitles)],
              ]}
            />
          </View>
        )
        : null}
      {t.server
        ? (
          <View testID="title-languages" style={{ gap: 12 }}>
            <Label text="Languages" accent={p.accent} />
            <LanguagePicks
              stacked
              wider="As in Settings"
              target={{
                id: t.server.id,
                kind: t.kind === "movie" ? "movie" : "series",
                title: t.title,
              }}
            />
            <Text style={type.meta}>
              {t.kind === "movie"
                ? "Changing a track in the player changes these."
                : "Used for every episode. Changing a track in the player changes these."}
            </Text>
          </View>
        )
        : null}
      {t.keywords?.length
        ? (
          <View style={{ gap: 12 }}>
            <Label text="Keywords" accent={p.accent} />
            <LinkChips
              items={t.keywords.slice(0, 12)}
              tone={p.customTone}
              open={(keyword) =>
                openLibrary({ group: t.kind === "movie" ? "movies" : "tv", keyword })}
            />
          </View>
        )
        : null}
      {t.sites?.length
        ? (
          <View style={{ gap: 12 }}>
            <Label text="Links" accent={p.accent} />
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              <Each of={t.sites} key={(s) => s.name}>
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
              sources.length ? "Ratings from " + sources.join(", ") + "." : "",
              airing ? "Broadcast schedule from TVmaze (CC BY-SA)." : "",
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

const clipOrder = ["Trailers", "Teasers", "Clips", "Featurettes", "Behind the scenes"] as const;

function clipBucket(kind: string): string {
  const trimmed = kind.trim();
  if (/^trailer/i.test(trimmed)) return "Trailers";
  if (/^teaser/i.test(trimmed)) return "Teasers";
  if (/^clip/i.test(trimmed)) return "Clips";
  if (/^featurette/i.test(trimmed)) return "Featurettes";
  if (/behind\s+the\s+scenes/i.test(trimmed)) return "Behind the scenes";
  return trimmed || "Other";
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
      if (!(clipOrder as readonly string[]).includes(label)) extras.push(label);
    }
  }
  const ordered = [...clipOrder, ...extras];
  return ordered.flatMap((label) => {
    const items = map.get(label);
    return items?.length ? [{ label, items }] : [];
  });
}

// Trailers and extras grouped by type, keeping the fold-clips toggle contract.
function ClipGroups(p: { clips: Clip[]; accent: string; title?: string; count?: number }) {
  const groups = groupClips(p.clips);
  const title = p.title ?? "Trailers and extras";
  const open = () => !!unfolded().clips;
  const toggle = (
    <Tap
      id="fold-clips"
      label={(open() ? "Show less of " : "Show all of ") + title}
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
        {open() ? "Show less" : "Show all"}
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
      {open()
        ? (
          <View style={{ gap: 22 }}>
            <Each of={groups} key={(g) => g.label}>
              {(group) => (
                <View testID={"clip-group-" + slug(group().label)} style={{ gap: 10 }}>
                  <View style={[row, { gap: 8 }]}>
                    <Text
                      style={[type.mono, {
                        fontSize: 11,
                        letterSpacing: 1.4,
                        color: ink.secondary,
                      }]}
                    >
                      {group().label.toUpperCase()}
                    </Text>
                    <Text style={[type.mono, { fontSize: 11, letterSpacing: 1, color: p.accent }]}>
                      {String(group().items.length)}
                    </Text>
                  </View>
                  <Scroll
                    {...scrollGuard()}
                    horizontal
                    scrollbar={false}
                    contentStyle={{
                      flexDirection: "row",
                      gap: 16,
                      paddingVertical: 2,
                      alignItems: "flex-start",
                    }}
                  >
                    <Each of={group().items} key={(c) => c.id}>
                      {(c) => (
                        <View style={{ width: compact() ? 220 : 254 }}>
                          <ClipCard clip={c()} />
                        </View>
                      )}
                    </Each>
                  </Scroll>
                </View>
              )}
            </Each>
          </View>
        )
        : (
          <View style={{ gap: 14 }}>
            <Each of={groups} key={(g) => g.label}>
              {(group) => (
                <View testID={"clip-group-" + slug(group().label)} style={{ gap: 10 }}>
                  <View style={[row, { gap: 8 }]}>
                    <Text
                      style={[type.mono, {
                        fontSize: 11,
                        letterSpacing: 1.4,
                        color: ink.secondary,
                      }]}
                    >
                      {group().label.toUpperCase()}
                    </Text>
                    <Text style={[type.mono, { fontSize: 11, letterSpacing: 1, color: p.accent }]}>
                      {String(group().items.length)}
                    </Text>
                  </View>
                  <Scroll
                    {...scrollGuard()}
                    horizontal
                    scrollbar={false}
                    contentStyle={{
                      flexDirection: "row",
                      gap: 10,
                      paddingVertical: 2,
                      alignItems: "flex-start",
                    }}
                  >
                    <Each of={group().items} key={(c) => c.id}>
                      {(c) => (
                        <View style={{ width: 250 }}>
                          <SlimItem
                            id={"clip-" + c().id}
                            label={"Watch " + c().title + " on YouTube"}
                            title={c().title}
                            note={c().kind}
                            art={c().thumb}
                            shape="wide"
                            press={() => void openUrl(watchUrl(c()))}
                          />
                        </View>
                      )}
                    </Each>
                  </Scroll>
                </View>
              )}
            </Each>
          </View>
        )}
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
                label={c().name + (c().character ? " as " + c().character : "")}
                press={() => openPerson(c().person)}
                style={[row, { gap: 12, padding: 6, borderRadius: radius.card }]}
              >
                <View
                  style={[center, { width: 52, height: 52, borderRadius: 26, overflow: "hidden" }]}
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
                    {c().character ?? c().job ?? ""}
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
  const title = p.title ?? "Cast";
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
          label={c.name + (c.character ? " as " + c.character : "")}
          title={c.name}
          note={c.character ?? c.job}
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
  const s = () => p.section;
  if (s().layout === "seasons" && p.item.kind !== "movie") {
    const series = () => p.item as Series;
    const seasons = () => {
      const byId = new Map(series().seasons.map((season) => [season.id, season]));
      return (p.context?.page?.shelves[s().shelf ?? "children"] ?? []).flatMap((id) =>
        byId.get(id) ?? []
      );
    };
    return <SeasonGrid series={series()} title={s().title} count={s().total} seasons={seasons()} />;
  }
  if (s().layout === "episodes") {
    const episodes = computed(() => p.detail.episodes(s()));
    return episodes()[0]
      ? (
        <Section flush title={s().title} count={s().total}>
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
    return <Cast item={p.item} title={s().title} count={s().total} />;
  }
  if (s().layout === "extras" && p.item.clips?.length) {
    return (
      <ClipGroups
        clips={p.item.clips}
        accent={titleTone(p.item)}
        title={s().title}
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
        collection_label: s().title,
      });
    }
  };
  const hasMore = () => s().more?.view === "person" || s().more?.view === "library";
  return (
    <Rail
      flush
      id={s().id}
      title={s().title}
      note={s().total + (s().total === 1 ? " title" : " titles")}
      items={p.detail.titles(s())}
      itemWidth={poster()}
      keyOf={(t) => t.id}
      cell={(t) => <TitleCard item={t} prefix={s().id} />}
      more={hasMore() ? open : undefined}
      extra={hasMore() ? <SeeAll id={"see-all-" + s().id} label={s().title} press={open} /> : null}
    />
  );
}

// One season lists its episodes here; several seasons open their own pages.
function Seasons(p: { series: Series }) {
  if (!seriesEpisodes(p.series).length) {
    return (
      <Section flush title="Episodes" count={0}>
        <Empty
          title="No episodes yet"
          text="This series has no episodes in your library yet."
          action="Browse TV shows"
          press={() => openSection("TV")}
        />
      </Section>
    );
  }
  return p.series.seasons.length > 1
    ? <SeasonGrid series={p.series} />
    : (
      <Section flush title="Episodes" count={seriesEpisodes(p.series).length}>
        <EpisodeRows series={p.series} season={p.series.seasons[0]} />
      </Section>
    );
}

export function VideoDetail(p: { item: ScreenTitle; context?: PageModel }) {
  const title = p.item;
  const detail = () => detailOf(p.item);
  const playback = computed(() => detail() ? detailPlayback(p.item, p.item) : undefined);
  const action = () => playback()?.action;
  const page = untracked(current);
  const preferred = untracked(preferredEdition);
  const file = signal(
    title.files?.find((f) => f.id === page.edition) ??
      (preferred ? title.files?.find((f) => f.edition === preferred) : undefined) ??
      title.files?.find((f) => f.available !== false) ??
      title.files?.[0],
  );
  const all = detail() ? [] : p.context?.screens ?? untracked(videos);
  const director = title.crew?.find((c) => c.job === "Director" || c.job === "Creator");
  const byDirector = director
    ? all.filter(
      (t) =>
        t.id !== title.id &&
        [...(t.cast ?? []), ...(t.crew ?? [])].some((c) => c.person === director.person),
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
  // The server draws a random episode of a server series; the samples draw from their own.
  const random = () => {
    if (title.kind === "movie") return;
    if (title.server) return playRandom(title);
    const episodes = seriesEpisodes(title);
    const pick = episodes[Math.floor(Math.random() * episodes.length)];
    playVideo(title, movieItem(title, pick.episode), true);
  };
  const accent = () => titleTone(title);
  const customTone = () => toneOf(title);
  const cells = computed(() => ledger(p.item, file(), accent()));
  const facets = () => hasFacets(title, file());
  // Missing episodes and local extras follow a series' seasons.
  const seasonSection = () =>
    title.kind === "movie"
      ? undefined
      : detail()?.view.sections.find((s) => s.layout === "seasons" || s.layout === "episodes")?.id;
  const hasSeasons = () => seasonSection() !== undefined;
  const hasMain = () =>
    detail() ? !!detail()!.view.sections.length : (
      title.kind !== "movie" ||
      !!title.cast?.length ||
      !!title.clips?.length ||
      members.length > 1 ||
      !!byDirector.length ||
      !!related.length
    );
  return (
    <Cinema
      item={title}
      bar={
        <>
          <CompactTitle
            title={title.title}
            subtitle={playback()?.subtitle ||
              (!detail() && playable() && next().episode
                ? next().subtitle
                : [title.year, title.genres[0]].filter(Boolean).join("  ·  "))}
            art={title.poster ?? title.backdrop}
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
                label={resumed() ? "Resume" : "Play"}
                press={() => playVideo(title, next())}
              />
            )
            : null}
        </>
      }
    >
      <Hero
        item={p.item}
        playback={playback()}
        file={file()}
        chooseFile={(f) => {
          page.edition = f.id;
          file.set(f);
        }}
        actions={
          <>
            <ItemMenu
              id={title.id}
              library={title.server?.library_id}
              kind={title.kind}
              title={title.title}
              subtitles={title.server && title.kind === "movie" ? { file: file()?.id } : undefined}
            >
              {drawable() || album()
                ? (
                  <>
                    {drawable()
                      ? <Action icon="shuffle" label="Play a random episode" run={random} />
                      : null}
                    {album()
                      ? (
                        <Action
                          icon="image"
                          label="Pictures"
                          run={() => pictures && pictures.open()}
                        />
                      )
                      : null}
                  </>
                )
                : null}
            </ItemMenu>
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
                  id={"title-list-" + l().id}
                  label={"Open list " + l().name}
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
                  <Icon name="queue" size={13} color={ink.accent} />
                  <Text style={[type.label, { fontSize: 13 }]}>{l().name}</Text>
                </Tap>
              )}
            </Each>
          </View>
        )
        : null}
      {cells().length ? <Ledger cells={cells()} /> : null}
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
                  {detail()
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
                                  <MissingEpisodes series={title.server.id} />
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
                        {title.kind !== "movie" ? <Seasons series={title} /> : null}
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
                              note={members.length + " titles"}
                              items={members}
                              itemWidth={poster()}
                              keyOf={(t) => t.id}
                              cell={(t) => <TitleCard item={t} prefix="collection" />}
                            />
                          )
                          : null}
                        {byDirector.length
                          ? (
                            <Rail
                              flush
                              id="director"
                              title={"More from " + director!.name}
                              note={byDirector.length +
                                (byDirector.length === 1 ? " title" : " titles")}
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
                              keyOf={(t) => t.id}
                              cell={(t) => <TitleCard item={t} prefix="director" />}
                            />
                          )
                          : null}
                        {related.length
                          ? (
                            <Rail
                              flush
                              id="related"
                              title="More like this"
                              note={related.length + (related.length === 1 ? " title" : " titles")}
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
