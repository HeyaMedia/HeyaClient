// One series of albums: its covers behind the head, a strip of years, and every
// volume in order with the missing ones in their place.
import { computed, List, signal, Text, untracked, View } from "nsh";
import { plural, t } from "../../i18n";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import {
  type CollectionEntry,
  type CollectionOrder,
  collectionSongs,
  musicCollection,
  type MusicCollectionPage,
  type Years,
} from "../../api/musicCollections";
import { toneScope } from "../../components/ArtTone";
import { ArtView, Button, Tap } from "../../components/Controls";
import { factLine } from "../../components/factLine";
import { Cinema, heroHeight } from "../../components/Hero";
import { Heading } from "../../components/Layout";
import { Path, PathBar, sectionPart } from "../../components/Path";
import { playFrom } from "../../components/PlayFrom";
import { Retry } from "../../components/Retry";
import { hoursOf } from "../../library";
import type { ServerItem } from "../../api/library";
import type { Album, Artist } from "../../model";
import {
  columns as columnsIn,
  compact,
  fill,
  gap,
  headline,
  ink,
  inset,
  low,
  mainWidth,
  radius,
  rounding,
  row,
  type,
} from "../../theme";
import { AlbumCard } from "./Cards";
import { collectionSource, ownedAlbums, yearSpan } from "./Collections";
import { trackCover } from "./shelf";

/** The covers behind the head, in leaning rows. */
function CoverWall(p: { albums: readonly string[] }) {
  const rows = 4;
  const across = 9;
  const covers = computed(() => {
    const all = p.albums;
    if (!all.length) return [];
    // From the whole series, so that early and late volumes both show.
    const step = Math.max(1, all.length / (rows * across));
    return Array.from(
      { length: rows * across },
      (_, n) => all[Math.floor(n * step) % all.length],
    );
  });
  const size = () => Math.round(heroHeight() / 2.7);
  return (
    <View style={[fill, { overflow: "hidden" }]}>
      <View
        style={{
          position: "absolute",
          top: -size() * 0.7,
          right: -size() * 0.8,
          gap: 12,
          transform: "rotate(-9deg)",
        }}
      >
        <Each of={Array.from({ length: rows }, (_, n) => n)} key={(n) => n}>
          {(line) => (
            <View
              style={{
                flexDirection: "row",
                gap: 12,
                marginLeft: line() % 2 ? -size() / 2 : 0,
              }}
            >
              <Each
                of={covers().slice(line() * across, (line() + 1) * across)}
                key={(_, n) => n}
              >
                {(id) => (
                  <View style={{ width: size(), height: size() }}>
                    <ArtView src={trackCover(id())} radius={radius.art} fallbackIcon="music" />
                  </View>
                )}
              </Each>
            </View>
          )}
        </Each>
      </View>
      {/* The words stand on the left, over a quiet part of the wall. */}
      <View
        style={[fill, {
          backgroundImage:
            `linear-gradient(to right, ${ink.stage}f2 0%, ${ink.stage}b0 40%, ${ink.stage}1a 100%)`,
        }]}
      />
    </View>
  );
}

/** A bar for each year, as high as its number of albums. Two presses choose a span. */
function YearStrip(
  p: {
    entries: readonly CollectionEntry[];
    years?: Years;
    choose: (years?: Years) => void;
  },
) {
  const tone = toneScope();
  const counts = computed(() => {
    const found = new Map<number, number>();
    for (const { year, album_id } of p.entries) {
      if (year && album_id) found.set(year, (found.get(year) ?? 0) + 1);
    }
    const known = [...found.keys()];
    const first = Math.min(...known);
    return known.length < 2 ? [] : Array.from(
      { length: Math.max(...known) - first + 1 },
      (_, n) => ({ year: first + n, albums: found.get(first + n) ?? 0 }),
    );
  });
  const several = computed(() => counts().length > 1);
  const highest = () => Math.max(1, ...counts().map((c) => c.albums));
  const inside = (year: number) => !p.years || year >= p.years.from && year <= p.years.to;
  const press = (year: number) => {
    const { years } = p;
    if (!years || years.from !== years.to) return p.choose({ from: year, to: year });
    if (years.from === year) return p.choose();
    p.choose({ from: Math.min(year, years.from), to: Math.max(year, years.from) });
  };
  // Names stand under every year, or under some where they would touch.
  const every = () => Math.max(1, Math.ceil(counts().length * 40 / (mainWidth() - inset() * 2)));
  return (
    <View>
      {several()
        ? (
          <View testID="collection-years" style={{ flexDirection: "row", gap: compact() ? 2 : 4 }}>
            <Each of={counts()} key={(c) => c.year}>
              {(c, index) => (
                <Tap
                  id={"year-" + c().year}
                  label={c().year + ", " + plural(c().albums, "{n} album", "{n} albums")}
                  selected={!!p.years && inside(c().year)}
                  press={() => press(c().year)}
                  hover={{ opacity: 0.75 }}
                  style={{ flex: 1, height: 62, justifyContent: "flex-end", gap: 6 }}
                >
                  <View
                    style={{
                      height: c().albums ? 6 + 30 * c().albums / highest() : 3,
                      borderRadius: 4,
                      backgroundColor: c().albums && inside(c().year) ? tone().accent : ink.track,
                      opacity: !c().albums ? 0.6 : p.years ? 1 : 0.7,
                    }}
                  />
                  <Text
                    style={[type.mono, {
                      height: 14,
                      fontSize: 9.5,
                      letterSpacing: 0,
                      textAlign: "center",
                      numberOfLines: 1,
                      color: p.years && inside(c().year) ? ink.text : ink.muted,
                    }]}
                  >
                    {index() % every()
                      ? ""
                      : compact()
                      ? "’" + String(c().year).slice(2)
                      : c().year}
                  </Text>
                </Tap>
              )}
            </Each>
          </View>
        )
        : null}
    </View>
  );
}

type AlbumFacts =
  & Pick<CollectionEntry, "album_id" | "title">
  & Partial<Pick<CollectionEntry, "year" | "songs" | "known_as" | "artist" | "artist_id">>;
/** What opens an album of which only these facts are known. */
export const albumRecord = (entry: AlbumFacts): { artist: Artist; album: Album } => {
  const album: Album = {
    id: entry.album_id!,
    title: entry.title,
    year: entry.year ?? 0,
    type: "Album",
    cover: trackCover(entry.album_id!),
    tracks: [],
    server: {
      id: entry.album_id!,
      kind: "album",
      title: entry.title,
      children: entry.songs ?? 0,
      known_as: entry.known_as,
    } as ServerItem,
  };
  return {
    album,
    artist: {
      id: entry.artist_id ?? "",
      kind: "artist",
      title: entry.artist ?? "",
      summary: "",
      genres: [],
      albums: [album],
    },
  };
};

/** A volume that the library does not have, at its place. */
function MissingVolume(p: { entry: CollectionEntry }) {
  return (
    <View
      accessible
      accessibilityLabel={t("{title}, not in your library", { title: p.entry.title })}
      style={{
        aspectRatio: 1,
        ...rounding.art,
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: ink.rule,
        padding: 11,
        justifyContent: "space-between",
      }}
    >
      <Text style={[type.section, { color: ink.muted, numberOfLines: 1 }]}>
        {p.entry.label ?? ""}
      </Text>
      <View style={{ gap: 3 }}>
        <Text style={[type.label, { color: ink.secondary, numberOfLines: 2 }]}>
          {p.entry.title}
        </Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
          {t("Not in your library")}
        </Text>
      </View>
    </View>
  );
}

interface Place {
  entry: CollectionEntry;
  /** The year that begins here. */
  begins?: number;
}
function Volume(p: { place: Place; several: boolean }) {
  const tone = toneScope();
  const entry = () => p.place.entry;
  const missing = computed(() => !entry().album_id);
  const model = computed(() => albumRecord(entry()));
  return (
    <View style={{ gap: 9 }}>
      {/* The line runs through the wall, and each year stands where it begins. */}
      <View style={[row, { height: 16, gap: 8 }]}>
        {p.place.begins
          ? (
            <Text style={[type.mono, { fontSize: 11.5, color: tone().accent }]}>
              {p.place.begins}
            </Text>
          )
          : null}
        <View style={{ flex: 1, height: 1, backgroundColor: ink.rule }} />
      </View>
      {missing() ? <MissingVolume entry={entry()} /> : (
        <AlbumCard
          artist={model().artist}
          album={model().album}
          badge={entry().label ?? undefined}
          credits={p.several && !!entry().artist}
        />
      )}
    </View>
  );
}

const withYears = (entries: readonly CollectionEntry[]): Place[] => {
  let last: number | null = null;
  return entries.map((entry) => {
    const begins = entry.year && entry.year !== last ? entry.year : undefined;
    if (begins) last = begins;
    return { entry, begins };
  });
};

export function MusicCollectionAt(p: { id: string }) {
  const id = untracked(() => p.id);
  const answer = live(() => musicCollection(id));
  const shown = computed(() => !!answer.data());
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {shown()
        ? <Series of={answer.data()!} />
        : (
          <View style={{ padding: inset(), gap: 12, alignItems: "flex-start" }}>
            <Text style={type.body}>
              {!answer.error()
                ? t("Loading…")
                : answer.error()!.status === 404
                ? t("This collection is no longer in your library.")
                : describe(answer.error())}
            </Text>
            {answer.error()
              ? <Retry small label={t("Try again")} press={() => void answer.refresh()} />
              : null}
          </View>
        )}
    </View>
  );
}

function Series(p: { of: MusicCollectionPage }) {
  const years = signal<Years | undefined>(undefined);
  // A series can consist of special editions only. Then they are its volumes.
  const main = computed(() => {
    const volumes = p.of.shelves.filter((s) => s.kind === "main" && s.entries.length);
    return volumes.length ? volumes : p.of.shelves;
  });
  const entries = computed(() => main().flatMap((s) => s.entries));
  const owned = computed(() => entries().flatMap((e) => e.album_id ?? []));
  const several = computed(() => new Set(entries().flatMap((e) => e.artist ?? [])).size > 1);
  const span = () => {
    const chosen = years();
    return !chosen ? "" : yearSpan({ first_year: chosen.from, last_year: chosen.to });
  };
  const shelves = computed(() =>
    p.of.shelves.map((shelf) => {
      const chosen = years();
      return {
        kind: shelf.kind,
        title: shelf.title ??
          (shelf.kind === "special" ? t("Best of and special editions") : t("Albums")),
        places: withYears(
          chosen
            ? shelf.entries.filter((e) => e.year && e.year >= chosen.from && e.year <= chosen.to)
            : shelf.entries,
        ),
      };
    }).filter((shelf) => shelf.places.length)
  );
  const play = (order: CollectionOrder) => {
    const { of } = p;
    const chosen = untracked(years);
    void playFrom(() => collectionSongs(of.id, order, chosen), collectionSource(of));
  };
  const facts = () =>
    factLine([
      p.of.artist,
      yearSpan(p.of),
      ownedAlbums(p.of),
      plural(p.of.songs, "{n} song", "{n} songs"),
      p.of.duration_ms ? hoursOf(p.of.duration_ms) : "",
    ]);
  const grid = computed(() => {
    const room = mainWidth() - inset() * 2;
    const columns = columnsIn(room, 178);
    return { columns, rowHeight: Math.floor((room - gap() * (columns - 1)) / columns) + 25 };
  });
  const parts = [sectionPart("Music"), sectionPart("Music", "Collections")];
  const playButton = (small: boolean) => (
    <Button
      primary
      small={small}
      wide={!small}
      id={small ? "collection-play-small" : "collection-play"}
      icon="play"
      label={t("Play")}
      press={() => play("series")}
    />
  );
  return (
    <Cinema
      glow={p.of.covers[0] ? trackCover(p.of.covers[0]) : undefined}
      picture={<CoverWall albums={owned()} />}
      bar={
        <>
          <PathBar parts={[...parts, { id: "go-to-collection", label: p.of.title }]} />
          {playButton(true)}
        </>
      }
    >
      <View
        style={{
          minHeight: heroHeight(),
          justifyContent: "flex-end",
          alignItems: "flex-start",
          gap: low() ? 10 : 16,
          paddingHorizontal: inset(),
          paddingTop: low() ? 14 : compact() ? 150 : 52,
          paddingBottom: compact() || low() ? 12 : 26,
        }}
      >
        <Path parts={parts} />
        <Text role="header" style={headline(p.of.title)}>{p.of.title}</Text>
        <Text testID="collection-facts" style={type.label}>{facts()}</Text>
        <View style={[row, { gap: 10, marginTop: 4, flexWrap: "wrap" }]}>
          {playButton(false)}
          <Button
            id="collection-radio"
            icon="radio"
            label={t("Collection radio")}
            press={() => play("radio")}
          />
          <Button
            id="collection-trip"
            icon="calendar"
            label={t("Trip through time")}
            press={() => play("trip")}
          />
        </View>
      </View>
      <View style={{ paddingHorizontal: inset(), paddingTop: 18, paddingBottom: 46, gap: 26 }}>
        <View style={{ gap: 10 }}>
          <YearStrip entries={entries()} years={years()} choose={(next) => years.set(next)} />
          {years()
            ? (
              <View style={[row, { gap: 12 }]}>
                <Text testID="collection-span" style={type.label}>
                  {t("Only {years}. The buttons above play these years too.", { years: span() })}
                </Text>
                <Button
                  small
                  id="collection-all-years"
                  label={t("All years")}
                  press={() => years.set(undefined)}
                />
              </View>
            )
            : (
              <Text style={type.meta}>
                {t(
                  "Choose years to see and play only those. Trip through time plays one song of each album.",
                )}
              </Text>
            )}
        </View>
        <Each of={shelves()} key={(shelf) => shelf.kind + shelf.title}>
          {(shelf) => (
            <View testID={"shelf-" + shelf().kind} style={{ gap: 14 }}>
              <Heading mono title={shelf().title} count={shelf().places.length} />
              <List
                viewport="parent"
                each={shelf().places}
                keyExtractor={(place, n) => place.entry.album_id ?? "missing-" + n}
                numColumns={grid().columns}
                estimatedItemSize={grid().rowHeight}
                contentStyle={{ columnGap: gap(), rowGap: 20 }}
              >
                {(place) => <Volume place={place()} several={several()} />}
              </List>
            </View>
          )}
        </Each>
      </View>
    </Cinema>
  );
}
