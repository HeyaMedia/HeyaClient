import { computed, List, mount, type ReadonlyListSource, signal, Text, View } from "nsh";
import { type SortField, startsDescending, type ViewMode } from "../api/libraryQuery";
import { TitleCard } from "../components/Cards";
import { Button } from "../components/Controls";
import {
  DetailsTable,
  posterGeometry,
  rowHeight,
  rowKey,
  TileSkeleton,
  TitleRow,
} from "../components/LibraryViews";
import { Toasts } from "../components/Toast";
import { seriesEpisodes } from "../library";
import type { ScreenTitle, Title } from "../model";
import { isWatched, nextItem, positions } from "../store";
import { compact, ink, inset, row, type, width } from "../theme";

// Test-only screen exercising Posters, List, and Details views with sparse holes.

const HOLE_INDICES = new Set([3, 6, 10]);

/** ID, title, year, minutes, IMDb rating, age rating and resolution. */
const films: [string, string, number, number, number, string, string][] = [
  ["inception", "Inception", 2010, 148, 8.8, "PG-13", "4K"],
  ["dune-2", "Dune: Part Two", 2024, 166, 8.5, "PG-13", "4K"],
  ["interstellar", "Interstellar", 2014, 169, 8.7, "PG-13", "4K"],
  ["blade-runner-2049", "Blade Runner 2049", 2017, 164, 8.0, "R", "4K"],
  ["the-dark-knight", "The Dark Knight", 2008, 152, 9.1, "PG-13", "1080p"],
  ["spirited-away", "Spirited Away", 2001, 125, 8.6, "PG", "1080p"],
  ["alien", "Alien", 1979, 117, 8.5, "R", "1080p"],
  ["the-matrix", "The Matrix", 1999, 136, 8.7, "R", "1080p"],
  ["dune", "Dune", 2021, 155, 8.0, "PG-13", "720p"],
  ["quiet-shore", "Quiet Shore", 2019, 98, 6.9, "PG", "720p"],
  ["night-train", "Night Train", 2016, 104, 7.1, "PG", "1080p"],
  ["sunday-wash", "Sunday Wash", 2022, 91, 6.4, "G", "1080p"],
];
const series = (id: string, title: string, year: number): Title => ({
  kind: "tv",
  id,
  title,
  year,
  genres: ["Drama"],
  summary: "",
  rating: "TV-14",
  ratings: [{ source: "IMDb", value: 8.9, scale: 10 }],
  seasons: [{
    id: id + "-s1",
    number: 1,
    episodes: [1, 2, 3].map((number) => ({
      id: id + "-e" + number,
      number,
      title: "Part " + number,
      minutes: 45,
    })),
  }],
});
const sampleTitles: Title[] = [
  ...films.map(([id, title, year, minutes, value, rating, resolution]): Title => ({
    kind: "movie",
    id,
    title,
    year,
    minutes,
    rating,
    genres: ["Drama"],
    summary: "",
    ratings: [{ source: "IMDb", value, scale: 10 }],
    files: [{
      id: id + "-file",
      resolution,
      container: "MKV",
      gigabytes: 8,
      video: "HEVC",
      audio: [],
      subtitles: [],
    }],
  })),
  series("harbor-watch", "Harbor Watch", 2020),
  series("long-winter", "Long Winter", 2018),
];

class SparseRows<T> implements ReadonlyListSource<T | undefined> {
  readonly length: number;
  private readonly items: (T | undefined)[];
  constructor(items: (T | undefined)[]) {
    this.items = items;
    this.length = items.length;
  }
  at(index: number): T | undefined {
    return this.items[index];
  }
}

function imdbScore(t: Title): number {
  if ("ratings" in t && t.ratings?.length) {
    return t.ratings.find((r) => r.source === "IMDb")?.value ?? t.ratings[0]?.value ?? 0;
  }
  return 0;
}

function runtimeValue(t: Title): number {
  if (t.kind === "movie") return t.minutes;
  if (t.kind === "tv" || t.kind === "anime") return t.total?.seasons ?? t.seasons.length;
  return 0;
}

function resolutionValue(t: Title): number {
  if (!("files" in t) || !t.files?.[0]) return 0;
  const r = t.files[0].resolution.toLowerCase();
  if (r.includes("4k") || r.includes("2160")) return 2160;
  if (r.includes("1080")) return 1080;
  if (r.includes("720")) return 720;
  return 0;
}

function progressValue(t: ScreenTitle): number {
  if (isWatched(t)) return 1;
  if (t.kind === "movie") {
    const next = nextItem(t);
    return next.duration > 0 ? Math.min(1, (positions()[next.id] ?? 0) / next.duration) : 0;
  }
  const eps = seriesEpisodes(t);
  const next = nextItem(t);
  return eps.length > 0 && next.duration > 0
    ? Math.min(1, (positions()[next.id] ?? 0) / next.duration)
    : 0;
}

function sortTitles(items: Title[], field: SortField, descending: boolean): Title[] {
  const dir = descending ? -1 : 1;
  return items.slice().sort((a, b) => {
    switch (field) {
      case "year": {
        const ya = "year" in a ? a.year : 0;
        const yb = "year" in b ? b.year : 0;
        return (ya - yb) * dir || a.title.localeCompare(b.title);
      }
      case "rating":
        return (imdbScore(a) - imdbScore(b)) * dir || a.title.localeCompare(b.title);
      case "content_rating": {
        const ra = "rating" in a && typeof a.rating === "string" ? a.rating : "";
        const rb = "rating" in b && typeof b.rating === "string" ? b.rating : "";
        return ra.localeCompare(rb) * dir || a.title.localeCompare(b.title);
      }
      case "duration":
        return (runtimeValue(a) - runtimeValue(b)) * dir || a.title.localeCompare(b.title);
      case "resolution":
        return (resolutionValue(a) - resolutionValue(b)) * dir || a.title.localeCompare(b.title);
      case "progress": {
        const pa = a.kind === "movie" || a.kind === "tv" || a.kind === "anime"
          ? progressValue(a)
          : 0;
        const pb = b.kind === "movie" || b.kind === "tv" || b.kind === "anime"
          ? progressValue(b)
          : 0;
        return (pa - pb) * dir || a.title.localeCompare(b.title);
      }
      default:
        return a.title.localeCompare(b.title) * dir;
    }
  });
}

function withHoles(items: Title[]): SparseRows<Title> {
  const out: (Title | undefined)[] = [];
  let cursor = 0;
  const total = items.length + HOLE_INDICES.size;
  for (let i = 0; i < total; i++) {
    if (HOLE_INDICES.has(i)) out.push(undefined);
    else out.push(items[cursor++]);
  }
  return new SparseRows(out);
}

function Screen() {
  const mode = signal<ViewMode>("posters");
  const size = signal(0.5);
  const compactGrid = signal(false);
  const badge = signal(true);
  const uniform = signal(false);
  const sort = signal<SortField>("title");
  const descending = signal(false);
  const opened = signal("");

  const rows = computed(() => withHoles(sortTitles(sampleTitles, sort(), descending())));
  const available = () => Math.max(0, width() - inset() * 2);
  const geo = computed(() => posterGeometry(available(), size(), compactGrid(), uniform()));

  function handleSort(field: SortField) {
    if (sort() === field) {
      descending.update((d) => !d);
    } else {
      sort.set(field);
      descending.set(startsDescending(field));
    }
  }

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: ink.page }}>
      <View style={{ paddingHorizontal: inset(), paddingTop: 20, paddingBottom: 14, gap: 12 }}>
        <View style={[row, { gap: 10, flexWrap: "wrap", justifyContent: "space-between" }]}>
          <View style={{ gap: 2 }}>
            <Text style={[type.mono, { color: ink.accent }]}>LIBRARY VIEWS</Text>
            <Text style={[compact() ? type.section : type.page]}>Movies & Series</Text>
          </View>
          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
            <Text testID="poster-geometry" style={[type.mono, { color: ink.muted }]}>
              {geo().columns + "x" + geo().tileWidth + "x" + geo().rowHeight}
            </Text>
            <Text testID="opened" style={[type.mono, { color: ink.muted }]}>
              {opened() ? "OPENED: " + opened() : "OPENED: none"}
            </Text>
            <Text testID="sort-state" style={[type.mono, { color: ink.secondary }]}>
              {sort() + ":" + (descending() ? "desc" : "asc")}
            </Text>
          </View>
        </View>
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Button
            id="mode-posters"
            small
            label="Posters"
            selected={mode() === "posters"}
            press={() => mode.set("posters")}
          />
          <Button
            id="mode-list"
            small
            label="List"
            selected={mode() === "list"}
            press={() => mode.set("list")}
          />
          <Button
            id="mode-details"
            small
            label="Details"
            selected={mode() === "details"}
            press={() => mode.set("details")}
          />
          {mode() === "posters"
            ? (
              <>
                <Button
                  id="size-0"
                  small
                  quiet={size() !== 0}
                  selected={size() === 0}
                  label="Small"
                  press={() => size.set(0)}
                />
                <Button
                  id="size-50"
                  small
                  quiet={size() !== 0.5}
                  selected={size() === 0.5}
                  label="Default"
                  press={() => size.set(0.5)}
                />
                <Button
                  id="size-100"
                  small
                  quiet={size() !== 1}
                  selected={size() === 1}
                  label="Large"
                  press={() => size.set(1)}
                />
                <Button
                  id="toggle-compact-grid"
                  small
                  quiet={!compactGrid()}
                  selected={compactGrid()}
                  label="Compact grid"
                  press={() => compactGrid.update((v) => !v)}
                />
                <Button
                  id="toggle-badge"
                  small
                  quiet={!badge()}
                  selected={badge()}
                  label="Badge"
                  press={() => badge.update((v) => !v)}
                />
                <Button
                  id="toggle-uniform"
                  small
                  quiet={!uniform()}
                  selected={uniform()}
                  label="Uniform"
                  press={() => uniform.update((v) => !v)}
                />
              </>
            )
            : null}
        </View>
      </View>

      {mode() === "posters"
        ? (
          <List
            testID="posters-list"
            each={rows()}
            keyExtractor={rowKey}
            numColumns={geo().columns}
            estimatedItemSize={geo().rowHeight}
            style={{ flex: 1, minHeight: 0 }}
            contentStyle={{
              paddingHorizontal: inset(),
              paddingTop: 10,
              paddingBottom: 36,
              columnGap: geo().gap,
              rowGap: 18,
            }}
          >
            {(item, index) => (
              <View
                testID={item() ? "poster-slot-" + item()!.id : "poster-hole-" + index()}
                style={{ width: geo().tileWidth }}
              >
                {item()
                  ? <TitleCard item={item()!} prefix="poster" badge={badge()} uniform={uniform()} />
                  : (
                    <TileSkeleton
                      testID={"tile-skeleton-" + index()}
                      width={geo().tileWidth}
                      height={geo().rowHeight}
                    />
                  )}
              </View>
            )}
          </List>
        )
        : mode() === "list"
        ? (
          <List
            testID="list-view"
            each={rows()}
            keyExtractor={rowKey}
            estimatedItemSize={rowHeight()}
            style={{ flex: 1, minHeight: 0 }}
            contentStyle={{
              paddingHorizontal: inset(),
              paddingBottom: 36,
            }}
          >
            {(item, index) => (
              <TitleRow
                item={item()}
                index={index()}
                press={(t) => opened.set(t.id)}
              />
            )}
          </List>
        )
        : (
          <View style={{ flex: 1, minHeight: 0, paddingHorizontal: inset() }}>
            <DetailsTable
              testID="details-table"
              rows={rows()}
              sort={sort()}
              descending={descending()}
              onSort={handleSort}
              press={(t) => opened.set(t.id)}
            />
          </View>
        )}
      <Toasts />
    </View>
  );
}

mount(Screen);
