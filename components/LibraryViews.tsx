import {
  computed,
  List,
  type ListProps,
  type ListSlot,
  type ReadonlyListSource,
  signal,
  Text,
  View,
  type ViewRef,
  type ViewStyle,
} from "nsh";
import { capitals, plural, t } from "../i18n";
import type { SortField } from "../api/libraryQuery";
import { cover, minutes, movieItem, score, seriesEpisodes } from "../library";
import type { ScreenTitle, Title } from "../model";
import { latest } from "../api/catalog";
import { isWatched, nextItem, positions } from "../store";
import { places, readingPlace } from "../reading";
import {
  center,
  columns,
  compact,
  curve,
  gap,
  ink,
  radius,
  reduceMotion,
  rounding,
  row,
  tileWidth,
  type,
  width,
} from "../theme";
import { BookCover } from "./BookCover";
import { softEnds } from "./Layout";
import { TitleActions } from "./Cards";
import { ArtView, Progress, Tap } from "./Controls";
import { Icon } from "./Icon";

/** Fixed row height for List mode at standard widths. */
export const ROW_HEIGHT = 72;
/** Fixed row height for List mode at compact widths. */
export const ROW_HEIGHT_COMPACT = 64;
/** Fixed header height for Details mode. */
const DETAILS_HEADER_HEIGHT = 44;
/** Fixed row height for Details mode. */
export const DETAILS_ROW_HEIGHT = 48;
/** Container width below which secondary Details columns collapse. */
const DETAILS_COLLAPSE_WIDTH = 760;

/** Active List mode row height for the current viewport width. */
export const rowHeight = (isCompact = compact()) => (isCompact ? ROW_HEIGHT_COMPACT : ROW_HEIGHT);

/** Stable key for a virtualized library row, including unloaded holes. */
export const rowKey = (
  item: Title | undefined,
  index: number,
) => (item ? item.id : "slot-" + index);

/**
 * The title in a list slot. `loaded` changes only when the slot fills or empties, so a new
 * copy of a title updates its row in place. `item` keeps the last title while an emptied
 * row is removed. Read it only where `loaded` is true.
 */
export function useSlot<T>(source: () => T | undefined) {
  let last: T | undefined;
  return {
    loaded: computed(() => !!source()),
    item: computed(() => (last = source() ?? last)!),
  };
}

export interface PosterGeometry {
  columns: number;
  tileWidth: number;
  rowHeight: number;
  gap: number;
}

/**
 * Maps a poster-size slider value (`0` smallest to `1` largest) to grid geometry.
 * Size `0.5` matches today's default `Library.tsx` `columns()` / `tileWidth()`.
 * `TitleCard` renders its caption inside the art, so `rowHeight` equals the card height
 * (`tileWidth * 1.5` for 2:3 posters, or `tileWidth` when `uniform` is true).
 */
export function posterGeometry(
  available: number,
  size: number,
  compactGrid: boolean,
  uniform = false,
): PosterGeometry {
  const s = Math.max(0, Math.min(1, Number.isFinite(size) ? size : 0.5));
  const base = compactGrid ? 119 : compact() ? 136 : 164;
  const scale = s <= 0.5 ? 0.68 + (s / 0.5) * 0.32 : 1 + ((s - 0.5) / 0.5) * 0.66;
  const ideal = s === 0.5 ? base : base * scale;
  const safeAvailable = Math.max(0, available);
  const cols = columns(safeAvailable, ideal);
  const tw = Math.max(0, tileWidth(safeAvailable, cols));
  const g = gap();
  return {
    columns: cols,
    tileWidth: tw,
    rowHeight: uniform ? tw : Math.round(tw * 1.5),
    gap: g,
  };
}

function shimmer(): ViewStyle {
  return reduceMotion() ? {} : {
    animationName: "pulse",
    animationDuration: "1.6s",
    animationTimingFunction: "ease-in-out",
    animationIterationCount: "infinite",
    animationFrameRate: 30,
  };
}

function Block(
  p: { width?: number | `${number}%`; height?: number; radius?: number; raised?: boolean },
) {
  return (
    <View
      style={[
        {
          width: p.width,
          height: p.height,
          borderRadius: p.radius ?? radius.button,
          borderCurve: curve(),
          backgroundColor: p.raised ? ink.raised : ink.surface,
        },
        shimmer(),
      ]}
    />
  );
}

/** Placeholder matching the exact footprint of a poster or uniform square `TitleCard`. */
export function TileSkeleton(
  p: { width: number; height: number; testID?: string; label?: string },
) {
  return (
    <View
      testID={p.testID}
      accessible
      accessibilityLabel={p.label ?? t("Loading title")}
      accessibilityState={{ busy: true }}
      style={[
        {
          width: p.width,
          height: p.height,
          ...rounding.art,
          backgroundColor: ink.surface,
          overflow: "hidden",
          justifyContent: "flex-end",
          padding: 11,
          gap: 6,
        },
        shimmer(),
      ]}
    >
      <View style={{ width: "72%", height: 13, borderRadius: 4, backgroundColor: ink.raised }} />
      <View style={{ width: "44%", height: 10, borderRadius: 4, backgroundColor: ink.raised }} />
    </View>
  );
}

function screenOf(entry: Title): ScreenTitle | undefined {
  return entry.kind === "movie" || entry.kind === "tv" || entry.kind === "anime"
    ? entry
    : undefined;
}

function yearOf(entry: Title): number | undefined {
  if ("year" in entry && entry.year) return entry.year;
  if (entry.kind === "artist") return entry.albums[0]?.year;
  return undefined;
}

function contentRatingOf(entry: Title): string | undefined {
  return "rating" in entry && typeof entry.rating === "string" && entry.rating
    ? entry.rating
    : undefined;
}

function scoreOf(entry: Title): string | undefined {
  if ("ratings" in entry && entry.ratings?.length) {
    const r = entry.ratings.find((item) => item.source === "IMDb") ?? entry.ratings[0];
    return score(r);
  }
  if (entry.kind === "artist" && entry.rating) return score(entry.rating);
  return undefined;
}

function durationText(entry: Title): string | undefined {
  switch (entry.kind) {
    case "movie":
      return entry.minutes > 0 ? minutes(entry.minutes) : undefined;
    case "tv":
    case "anime": {
      const s = entry.total?.seasons ?? entry.seasons.length;
      return s ? plural(s, "{n} season", "{n} seasons") : undefined;
    }
    case "book":
      return entry.pages > 0 ? plural(entry.pages, "{n} pages", "{n} pages") : undefined;
    case "artist":
      return entry.albums.length
        ? plural(entry.albums.length, "{n} release", "{n} releases")
        : undefined;
    case "podcast":
      return entry.episodes.length
        ? plural(entry.episodes.length, "{n} episode", "{n} episodes")
        : undefined;
  }
}

function spokenDuration(entry: Title): string | undefined {
  if (entry.kind === "movie" && entry.minutes > 0) {
    const h = Math.floor(entry.minutes / 60);
    const m = entry.minutes % 60;
    return [
      h ? plural(h, "{n} hour", "{n} hours") : "",
      m ? plural(m, "{n} minute", "{n} minutes") : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  return durationText(entry);
}

// Server library rows carry the video facts on the item, not on a file.
const resolutionLabel = (r?: string | null) => (r === "2160p" ? "4K" : (r ?? undefined));
function videoText(entry: Title): string | undefined {
  const f = "files" in entry ? entry.files?.[0] : undefined;
  if (f) return [f.resolution, f.hdr].filter(Boolean).join(" · ") || undefined;
  const s = "server" in entry ? entry.server : undefined;
  const range = s?.dolby_vision
    ? "Dolby Vision"
    : s?.hdr10_plus
    ? "HDR10+"
    : s?.hdr
    ? t("HDR")
    : "";
  return [resolutionLabel(s?.resolution), range].filter(Boolean).join(" · ") || undefined;
}

function progressOf(entry: Title): { watched: boolean; fraction?: number; label?: string } {
  // A server row carries its own watch state, fraction and episode counts.
  const r = "server" in entry ? latest(entry.server) : undefined;
  if (r?.watch_state) {
    if (r.watch_state === "watched") {
      return { watched: true, label: entry.kind === "book" ? t("Finished") : t("Watched") };
    }
    if (r.watch_state !== "in_progress") return { watched: false };
    const fraction = r.progress_fraction ?? undefined;
    if (r.total_count != null) {
      return { watched: false, fraction, label: (r.watched_count ?? 0) + "/" + r.total_count };
    }
    if (entry.kind === "book") {
      return { watched: false, fraction, label: readingPlace(entry).label || undefined };
    }
    return {
      watched: false,
      fraction,
      label: fraction != null ? Math.round(fraction * 100) + "%" : undefined,
    };
  }
  const screen = screenOf(entry);
  if (screen) {
    if (isWatched(screen)) return { watched: true, label: t("Watched") };
    if (screen.kind === "movie") {
      const next = nextItem(screen);
      const pos = positions()[next.id] ?? 0;
      if (pos > 0 && next.duration > 0 && pos < next.duration) {
        const fraction = pos / next.duration;
        return { watched: false, fraction, label: Math.round(fraction * 100) + "%" };
      }
      return { watched: false };
    }
    const items = seriesEpisodes(screen).map(({ episode }) => movieItem(screen, episode));
    const done = items.filter((i) =>
      i.duration > 0 && (positions()[i.id] ?? 0) >= i.duration
    ).length;
    if (done > 0 && items.length > 0) {
      return { watched: false, fraction: done / items.length, label: done + "/" + items.length };
    }
    const next = nextItem(screen);
    const pos = positions()[next.id] ?? 0;
    if (pos > 0 && next.duration > 0 && pos < next.duration) {
      const fraction = pos / next.duration;
      return { watched: false, fraction, label: Math.round(fraction * 100) + "%" };
    }
    return { watched: false };
  }
  if (entry.kind === "book") {
    const place = places()[entry.id];
    if (place && place.fraction > 0) {
      return { watched: place.fraction >= 1, fraction: place.fraction, label: place.label };
    }
  }
  return { watched: false };
}

/** Accessible name summarizing a title for list and table rows. */
function titleAccessibleName(item: Title): string {
  const year = yearOf(item);
  const yearText = year ? String(year) : "";
  switch (item.kind) {
    case "movie":
    case "tv":
    case "anime":
      return [item.title, yearText, contentRatingOf(item) ?? "", spokenDuration(item) ?? ""]
        .filter(Boolean)
        .join(", ");
    case "book":
      return [item.title, item.author, yearText, spokenDuration(item) ?? ""].filter(Boolean).join(
        ", ",
      );
    case "artist":
      return [item.title, item.genres[0] ?? "", spokenDuration(item) ?? ""].filter(Boolean).join(
        ", ",
      );
    case "podcast":
      return [item.title, item.publisher, spokenDuration(item) ?? ""].filter(Boolean).join(", ");
  }
}

function listMetaLine(item: Title, includeGenre: boolean): string {
  const year = yearOf(item);
  const parts = [
    year ? String(year) : "",
    durationText(item) ?? "",
    contentRatingOf(item) ?? "",
    includeGenre ? (item.genres[0] ?? "") : "",
  ].filter(Boolean);
  if (parts.length) return parts.join(" · ");
  if (item.kind === "book") return item.author;
  if (item.kind === "podcast") return item.publisher;
  return item.genres[0] ?? "";
}

function MiniPoster(p: { item: Title; width: number; height: number }) {
  const artRadius = () => Math.min(radius.art, 6);
  const jacket = () => p.item.kind === "book" && !p.item.cover;
  return (
    <View
      style={{
        width: p.width,
        height: p.height,
        borderRadius: artRadius(),
        borderCurve: curve(),
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {jacket() && p.item.kind === "book"
        ? <BookCover title={p.item.title} author={p.item.author} radius={artRadius()} />
        : (
          <ArtView
            src={cover(p.item)}
            radius={artRadius()}
            fallbackIcon={p.item.kind === "artist" ? "user" : p.item.kind}
          />
        )}
    </View>
  );
}

function StatusIndicator(p: { item: Title; compactBar?: boolean }) {
  const state = computed(() => progressOf(p.item));
  const barWidth = () => (p.compactBar ? 48 : 68);
  return (
    <>
      {state().watched
        ? (
          <View
            accessibilityLabel={t("Watched")}
            style={[center, {
              width: 26,
              height: 26,
              borderRadius: radius.round,
              backgroundColor: ink.goodWash,
            }]}
          >
            <Icon name="check" size={14} color={ink.good} />
          </View>
        )
        : state().fraction
        ? (
          <View style={{ width: barWidth(), gap: 3 }}>
            <Progress fraction={state().fraction!} />
            {!p.compactBar && state().label
              ? (
                <Text
                  style={[type.meta, {
                    fontSize: 10,
                    textAlign: "right",
                    fontVariant: ["tabular-nums"],
                  }]}
                >
                  {state().label}
                </Text>
              )
              : null}
          </View>
        )
        : null}
    </>
  );
}

function LoadedTitleRow(p: { item: Title; press: (item: Title) => void; prefix?: string }) {
  const h = () => rowHeight();
  const posterW = () => (compact() ? 32 : 38);
  const posterH = () => (compact() ? 48 : 56);
  const rating = () => scoreOf(p.item);
  const genreText = () => p.item.genres.slice(0, 2).join(", ");
  let main: ViewRef | undefined;
  const trigger = (
    <View style={{ height: h(), borderBottomWidth: 1, borderColor: ink.rule, overflow: "hidden" }}>
      <Tap
        id={(p.prefix ?? "row") + "-" + p.item.id}
        label={titleAccessibleName(p.item)}
        press={() =>
          p.press(p.item)}
        node={(n) => (main = n)}
        style={[
          row,
          {
            height: h(),
            paddingHorizontal: 12,
            gap: compact() ? 10 : 14,
            ...rounding.button,
            overflow: "hidden",
          },
        ]}
      >
        <MiniPoster item={p.item} width={posterW()} height={posterH()} />
        <View style={{ flex: 1, minWidth: 0, gap: 3, justifyContent: "center" }}>
          <Text style={[type.title, { fontSize: compact() ? 14 : 15, numberOfLines: 1 }]}>
            {p.item.title}
          </Text>
          <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
            {listMetaLine(p.item, compact())}
          </Text>
        </View>
        {!compact() && genreText()
          ? (
            <Text
              style={[type.meta, {
                fontSize: 12,
                color: ink.secondary,
                maxWidth: 200,
                numberOfLines: 1,
              }]}
            >
              {genreText()}
            </Text>
          )
          : null}
        <View
          style={[row, { width: compact() ? 52 : 76, justifyContent: "flex-end", flexShrink: 0 }]}
        >
          <StatusIndicator item={p.item} compactBar={compact()} />
        </View>
        <View style={{ width: compact() ? 42 : 52, flexShrink: 0 }}>
          {rating()
            ? (
              <Text style={[type.time, { color: ink.gold, textAlign: "right", numberOfLines: 1 }]}>
                {"★ " + rating()}
              </Text>
            )
            : null}
        </View>
      </Tap>
    </View>
  );
  return (
    <TitleActions
      item={p.item}
      open={p.press}
      trigger={trigger}
      refocus={() => main?.focus()}
    />
  );
}

function TitleRowSkeleton(p: { index: number }) {
  const h = () => rowHeight();
  const posterW = () => (compact() ? 32 : 38);
  const posterH = () => (compact() ? 48 : 56);
  return (
    <View
      testID={"slot-" + p.index}
      accessible
      accessibilityLabel={t("Loading title")}
      accessibilityState={{ busy: true }}
      style={[
        row,
        {
          height: h(),
          paddingHorizontal: 12,
          gap: compact() ? 10 : 14,
          borderBottomWidth: 1,
          borderColor: ink.rule,
          overflow: "hidden",
        },
      ]}
    >
      <Block width={posterW()} height={posterH()} radius={Math.min(radius.art, 6)} />
      <View style={{ flex: 1, minWidth: 0, gap: 6, justifyContent: "center" }}>
        <Block width="52%" height={14} radius={5} raised />
        <Block width="34%" height={11} radius={5} />
      </View>
      {!compact() ? <Block width={96} height={11} radius={5} /> : null}
      <View
        style={[row, { width: compact() ? 52 : 76, justifyContent: "flex-end", flexShrink: 0 }]}
      >
        <Block width={compact() ? 44 : 60} height={8} radius={4} />
      </View>
      <View
        style={[row, { width: compact() ? 42 : 52, justifyContent: "flex-end", flexShrink: 0 }]}
      >
        <Block width={34} height={12} radius={4} />
      </View>
    </View>
  );
}

/** Fixed-height List mode row; renders a skeleton of equal height when `item` is undefined. */
export function TitleRow(
  p: { item: Title | undefined; index: number; press: (item: Title) => void; prefix?: string },
) {
  const slot = useSlot(() => p.item);
  return (
    <View>
      {slot.loaded()
        ? <LoadedTitleRow item={slot.item()} press={p.press} prefix={p.prefix} />
        : <TitleRowSkeleton index={p.index} />}
    </View>
  );
}

interface ColumnDef {
  field: SortField;
  label: string;
  fullLabel: string;
  always?: boolean;
  align?: "left" | "right";
  style: ViewStyle;
}

const DETAIL_COLUMNS = (): ColumnDef[] => [
  {
    field: "title",
    label: t("Title"),
    fullLabel: t("Title"),
    always: true,
    align: "left",
    style: { flex: 1, minWidth: 140 },
  },
  {
    field: "year",
    label: t("Year"),
    fullLabel: t("Year"),
    always: true,
    align: "right",
    style: { width: 64, flexShrink: 0 },
  },
  {
    field: "rating",
    label: t("Rating"),
    fullLabel: t("Rating"),
    always: true,
    align: "right",
    style: { width: 78, flexShrink: 0 },
  },
  {
    field: "content_rating",
    label: t("Rated"),
    fullLabel: t("Content rating"),
    align: "left",
    style: { width: 82, flexShrink: 0, paddingLeft: 10 },
  },
  {
    field: "duration",
    label: t("Duration"),
    fullLabel: t("Duration"),
    align: "right",
    style: { width: 86, flexShrink: 0 },
  },
  {
    field: "resolution",
    label: t("Video"),
    fullLabel: t("Video"),
    align: "left",
    style: { width: 128, flexShrink: 0, paddingLeft: 10 },
  },
  {
    field: "added",
    label: t("Added"),
    fullLabel: t("Added"),
    align: "right",
    style: { width: 96, flexShrink: 0 },
  },
  {
    field: "progress",
    label: t("Progress"),
    fullLabel: t("Progress"),
    align: "right",
    style: { width: 92, flexShrink: 0 },
  },
];

export interface DetailsTableProps {
  rows: readonly (Title | undefined)[] | ReadonlyListSource<Title | undefined>;
  sort: SortField;
  descending: boolean;
  onSort: (field: SortField) => void;
  press: (item: Title) => void;
  /** Optional formatter showing an Added column between Video and Progress when provided. */
  added?: (item: Title) => string | undefined;
  available?: number;
  testID?: string;
  contentOffset?: { y: number };
  onScroll?: ListProps<Title | undefined>["onScroll"];
  onLoadMore?: ListProps<Title | undefined>["onLoadMore"];
  onViewableItemsChange?: ListProps<Title | undefined>["onViewableItemsChange"];
  footer?: ListSlot;
  listRef?: ListProps<Title | undefined>["ref"];
}

function LoadedDetailsRow(p: {
  item: Title;
  narrow: boolean;
  press: (item: Title) => void;
  added?: (item: Title) => string | undefined;
}) {
  const year = () => yearOf(p.item);
  const rating = () => scoreOf(p.item);
  const contentRating = () => contentRatingOf(p.item) ?? "—";
  const duration = () => durationText(p.item) ?? "—";
  const video = () => videoText(p.item) ?? "—";
  const addedText = () => (p.added ? (p.added(p.item) ?? "—") : undefined);
  let main: ViewRef | undefined;
  const trigger = (
    <View
      style={{
        height: DETAILS_ROW_HEIGHT,
        borderBottomWidth: 1,
        borderColor: ink.rule,
        overflow: "hidden",
      }}
    >
      <Tap
        id={"details-row-" + p.item.id}
        label={titleAccessibleName(p.item)}
        press={() => p.press(p.item)}
        node={(n) => (main = n)}
        style={[
          row,
          {
            height: DETAILS_ROW_HEIGHT,
            paddingHorizontal: 12,
            gap: 14,
            ...rounding.button,
            overflow: "hidden",
          },
        ]}
      >
        <View role="cell" style={[row, { flex: 1, minWidth: 140, gap: 10, paddingHorizontal: 4 }]}>
          <MiniPoster item={p.item} width={24} height={36} />
          <Text style={[type.title, { flex: 1, minWidth: 0, fontSize: 14, numberOfLines: 1 }]}>
            {p.item.title}
          </Text>
        </View>
        <View role="cell" style={{ width: 64, flexShrink: 0, paddingHorizontal: 4 }}>
          <Text style={[type.time, { color: ink.secondary, textAlign: "right", numberOfLines: 1 }]}>
            {year() ? String(year()) : "—"}
          </Text>
        </View>
        <View role="cell" style={{ width: 78, flexShrink: 0, paddingHorizontal: 4 }}>
          <Text
            style={[type.time, {
              color: rating() ? ink.gold : ink.muted,
              textAlign: "right",
              numberOfLines: 1,
            }]}
          >
            {rating() ? "★ " + rating() : "—"}
          </Text>
        </View>
        {!p.narrow
          ? (
            <>
              <View
                role="cell"
                style={{ width: 82, flexShrink: 0, paddingLeft: 10, paddingRight: 4 }}
              >
                <Text style={[type.meta, { fontSize: 12, color: ink.secondary, numberOfLines: 1 }]}>
                  {contentRating()}
                </Text>
              </View>
              <View role="cell" style={{ width: 86, flexShrink: 0, paddingHorizontal: 4 }}>
                <Text
                  style={[type.time, {
                    fontSize: 12,
                    color: ink.secondary,
                    textAlign: "right",
                    numberOfLines: 1,
                  }]}
                >
                  {duration()}
                </Text>
              </View>
              <View
                role="cell"
                style={{ width: 128, flexShrink: 0, paddingLeft: 10, paddingRight: 4 }}
              >
                <Text style={[type.meta, { fontSize: 12, color: ink.secondary, numberOfLines: 1 }]}>
                  {video()}
                </Text>
              </View>
              {p.added
                ? (
                  <View role="cell" style={{ width: 96, flexShrink: 0, paddingHorizontal: 4 }}>
                    <Text
                      style={[type.meta, {
                        fontSize: 12,
                        color: ink.secondary,
                        textAlign: "right",
                        numberOfLines: 1,
                      }]}
                    >
                      {addedText()}
                    </Text>
                  </View>
                )
                : null}
              <View
                role="cell"
                style={[row, {
                  width: 92,
                  justifyContent: "flex-end",
                  flexShrink: 0,
                  paddingHorizontal: 4,
                }]}
              >
                <StatusIndicator item={p.item} compactBar />
              </View>
            </>
          )
          : null}
      </Tap>
    </View>
  );
  return (
    <TitleActions
      item={p.item}
      open={p.press}
      trigger={trigger}
      refocus={() => main?.focus()}
    />
  );
}

function DetailsRowSkeleton(p: { index: number; narrow: boolean; showAdded?: boolean }) {
  return (
    <View
      testID={"slot-" + p.index}
      accessible
      accessibilityLabel={t("Loading title")}
      accessibilityState={{ busy: true }}
      style={[
        row,
        {
          height: DETAILS_ROW_HEIGHT,
          paddingHorizontal: 12,
          gap: 14,
          borderBottomWidth: 1,
          borderColor: ink.rule,
          overflow: "hidden",
        },
      ]}
    >
      <View style={[row, { flex: 1, minWidth: 140, gap: 10, paddingHorizontal: 4 }]}>
        <Block width={24} height={36} radius={4} />
        <Block width="58%" height={13} radius={5} raised />
      </View>
      <View
        style={[row, {
          width: 64,
          justifyContent: "flex-end",
          flexShrink: 0,
          paddingHorizontal: 4,
        }]}
      >
        <Block width={36} height={11} radius={4} />
      </View>
      <View
        style={[row, {
          width: 78,
          justifyContent: "flex-end",
          flexShrink: 0,
          paddingHorizontal: 4,
        }]}
      >
        <Block width={38} height={11} radius={4} />
      </View>
      {!p.narrow
        ? (
          <>
            <View style={[row, { width: 82, flexShrink: 0, paddingLeft: 10, paddingRight: 4 }]}>
              <Block width={44} height={11} radius={4} />
            </View>
            <View
              style={[row, {
                width: 86,
                justifyContent: "flex-end",
                flexShrink: 0,
                paddingHorizontal: 4,
              }]}
            >
              <Block width={48} height={11} radius={4} />
            </View>
            <View style={[row, { width: 128, flexShrink: 0, paddingLeft: 10, paddingRight: 4 }]}>
              <Block width={82} height={11} radius={4} />
            </View>
            {p.showAdded
              ? (
                <View
                  style={[row, {
                    width: 96,
                    justifyContent: "flex-end",
                    flexShrink: 0,
                    paddingHorizontal: 4,
                  }]}
                >
                  <Block width={62} height={11} radius={4} />
                </View>
              )
              : null}
            <View
              style={[row, {
                width: 92,
                justifyContent: "flex-end",
                flexShrink: 0,
                paddingHorizontal: 4,
              }]}
            >
              <Block width={48} height={8} radius={4} />
            </View>
          </>
        )
        : null}
    </View>
  );
}

/** Virtualized table for Details mode with sortable headers and fixed-height rows. */
export function DetailsTable(p: DetailsTableProps) {
  const measured = signal<number | undefined>(undefined);
  const narrow = () => (p.available ?? measured() ?? width()) < DETAILS_COLLAPSE_WIDTH;
  const visibleColumns = computed(() =>
    narrow()
      ? DETAIL_COLUMNS().filter((c) => c.always)
      : p.added
      ? DETAIL_COLUMNS()
      : DETAIL_COLUMNS().filter((c) => c.field !== "added")
  );
  return (
    <View
      role="table"
      accessibilityLabel={t("Library details")}
      style={{ flex: 1, minHeight: 0 }}
      onLayout={(e) => {
        if (e.bounds.size.width > 0) measured.set(e.bounds.size.width);
      }}
    >
      <View
        role="row"
        style={[
          row,
          {
            height: DETAILS_HEADER_HEIGHT,
            paddingHorizontal: 12,
            gap: 14,
            borderBottomWidth: 1,
            borderColor: ink.rule,
            backgroundColor: ink.page,
          },
        ]}
      >
        <Each of={visibleColumns()} key={(c) => c.field}>
          {(col) => {
            const active = () => p.sort === col().field;
            const sortLabel = () =>
              active()
                ? p.descending
                  ? t("Sort by {column}, descending", { column: col().fullLabel })
                  : t("Sort by {column}, ascending", { column: col().fullLabel })
                : t("Sort by {column}", { column: col().fullLabel });
            return (
              <Tap
                id={"details-sort-" + col().field}
                label={sortLabel()}
                selected={active()}
                press={() => p.onSort(col().field)}
                style={[
                  row,
                  {
                    height: 36,
                    gap: 4,
                    paddingHorizontal: 4,
                    ...rounding.button,
                    justifyContent: col().align === "right" ? "flex-end" : "flex-start",
                  },
                  col().style,
                ]}
              >
                <Text
                  style={[
                    type.mono,
                    {
                      fontSize: 10,
                      color: active() ? ink.accent : ink.muted,
                      numberOfLines: 1,
                    },
                  ]}
                >
                  {capitals(col().label)}
                </Text>
                {active()
                  ? (
                    <View style={{ transform: [{ rotate: p.descending ? "90deg" : "-90deg" }] }}>
                      <Icon name="right" size={11} color={ink.accent} />
                    </View>
                  )
                  : null}
              </Tap>
            );
          }}
        </Each>
      </View>
      <List
        ref={p.listRef}
        testID={p.testID ?? "details-list"}
        each={p.rows}
        keyExtractor={rowKey}
        estimatedItemSize={DETAILS_ROW_HEIGHT}
        style={{ flex: 1, minHeight: 0, maskImage: softEnds(false) }}
        contentOffset={p.contentOffset}
        onScroll={p.onScroll}
        onLoadMore={p.onLoadMore}
        onViewableItemsChange={p.onViewableItemsChange}
        footer={p.footer}
      >
        {(item, index) => {
          const slot = useSlot(item);
          return (
            <View>
              {slot.loaded()
                ? (
                  <LoadedDetailsRow
                    item={slot.item()}
                    narrow={narrow()}
                    press={p.press}
                    added={p.added}
                  />
                )
                : <DetailsRowSkeleton index={index()} narrow={narrow()} showAdded={!!p.added} />}
            </View>
          );
        }}
      </List>
    </View>
  );
}
