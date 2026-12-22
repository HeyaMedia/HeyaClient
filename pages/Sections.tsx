// The server's ordered sections, shared by Home and the section dashboards:
// each layout maps to the same tiles, and an unknown one shows posters.
import { computed, untracked } from "nsh";
import { cardWidth, compact, inset, tileWidth, width } from "../theme";
import { cover, score } from "../library";
import { Rail } from "../components/Layout";
import { Card, ListeningCard, ReadingCard, ResumeCard, TitleCard } from "../components/Cards";
import { TileSkeleton } from "../components/LibraryViews";
import {
  continueId,
  current,
  openAlbum,
  openEpisode,
  openTitle,
  type Resume,
  resumeOf,
  withContinueEdits,
} from "../store";
import type { BrowsePage, BrowseQuery, HomeItem } from "../api/catalog";
import { useSectionPages } from "../api/sectionPages";
import type { Album, Artist, Title } from "../model";
import { AudiobookCard } from "./Podcasts";
import { SeeAll } from "../components/BrowseControls";

/** What a section row needs from a Home or dashboard section. */
export interface SectionShape {
  id: string;
  title: string;
  layout: string;
  total: number;
}

const sampleRating = (t: Title) =>
  "ratings" in t ? (t.ratings?.find((r) => r.source === "IMDb") ?? t.ratings?.[0]) : undefined;

/** A movie, episode, book or audiobook in Continue. */
export function ResumeTile(p: { item: Resume }) {
  const item = () => p.item;
  return (
    <>
      {(() => {
        const r = item();
        if (r.kind === "video") return <ResumeCard item={r.item} />;
        if (r.kind === "book") return <ReadingCard book={r.book} />;
        return <ListeningCard book={r.book} />;
      })()}
    </>
  );
}

/** A title with its rating under it, for ranked rows. Samples show their best provider score. */
export function RankedTile(p: { title: Title; sample?: boolean }) {
  const value = () => (p.sample ? sampleRating(p.title) : undefined);
  const label = () => {
    const r = value();
    return r ? r.source + " " + score(r) : "rating" in p.title ? p.title.rating : undefined;
  };
  return (
    <Card
      id={"top-" + p.title.id}
      preview={p.title.kind === "movie" || p.title.kind === "tv" || p.title.kind === "anime"
        ? p.title
        : undefined}
      title={p.title.title}
      subtitle={[label(), "year" in p.title ? p.title.year : undefined].filter(Boolean).join(
        "  ·  ",
      )}
      src={cover(p.title)}
      press={() => openTitle(p.title)}
    />
  );
}

export function AlbumTile(p: { artist: Artist; album: Album; square?: boolean }) {
  return (
    <Card
      shape={p.square ? "square" : undefined}
      title={p.album.title}
      subtitle={p.artist.title}
      src={p.album.cover}
      id={"home-" + p.album.id}
      press={() => openAlbum(p.artist, p.album)}
    />
  );
}

/** One item in a section, drawn for the section's layout. */
export function SectionTile(p: { id: string; layout: string; item: HomeItem }) {
  return (
    <>
      {(() => {
        const item = p.item;
        const square = p.layout === "squares";
        if (item.kind === "album") {return (
            <AlbumTile artist={item.artist} album={item.album} square={square} />
          );}
        if (item.kind === "audiobook") return <AudiobookCard book={item.book} prefix={p.id} />;
        if (item.kind === "episode") {
          return (
            <Card
              id={p.id + "-" + item.id}
              title={item.episode.title}
              subtitle={item.series.title}
              src={item.episode.still ?? item.series.poster}
              press={() => openEpisode(item.series, item.episode)}
            />
          );
        }
        if (p.layout === "ranked") return <RankedTile title={item.title} />;
        return <TitleCard prefix={p.id} item={item.title} />;
      })()}
    </>
  );
}

/** The width of a Continue tile in a page `available` points wide. */
export const resumeWidth = (available = width()) =>
  compact()
    ? Math.min(available * 0.73, 325)
    : tileWidth(available - 2 * inset(), available < 1040 ? 3 : available < 1560 ? 4 : 5);

// Keep a rail's membership across server refreshes so Undo can put a removed
// card back in that rail without inserting it in other sections or libraries.
const continueMembership = new WeakMap<object, Map<string, Set<string>>>();

/**
 * A section's items in the server's order, with its total in the header and
 * See all when it leads somewhere. The rail starts with the items `page`
 * lists and, given the section's `query`, reads the rest as it scrolls.
 * `available` is the page's width beside any sidebar.
 */
export function SectionRail(p: {
  section: SectionShape;
  items: HomeItem[];
  page?: BrowsePage;
  query?: BrowseQuery;
  more?: () => void;
  available?: number;
}) {
  const s = () => p.section;
  const space = () => p.available ?? width();
  const place = untracked(current);
  const pages = useSectionPages({
    query: () => p.query,
    head: () => p.items,
    page: () => p.page,
    total: () => s().total,
    pick: (model) => model.homeItemsOn("results"),
    key: (item) => item.id,
    place,
  });
  const tile =
    () => (s().layout === "continue"
      ? resumeWidth(space())
      : cardWidth(space(), s().layout === "squares"));
  const height = () =>
    tile() * (s().layout === "continue" ? 9 / 16 : s().layout === "squares" ? 1 : 1.5);
  const cards = computed<readonly (HomeItem | { kind: "resume"; id: string; resume: Resume })[]>(
    () => {
      if (s().layout !== "continue") return pages.rows();
      const rails = continueMembership.get(place) ?? new Map<string, Set<string>>();
      const seen = rails.get(s().id) ?? new Set<string>();
      const resumes = pages.rows().flatMap((item) => resumeOf(item) ?? []);
      for (const entry of resumes) seen.add(continueId(entry));
      rails.set(s().id, seen);
      continueMembership.set(place, rails);
      return withContinueEdits(resumes, p.page, seen).map((resume) => ({
        kind: "resume" as const,
        id: continueId(resume),
        resume,
      }));
    },
  );
  return (
    <Rail
      id={s().id}
      title={s().title}
      note={String(s().total)}
      items={cards()}
      keyOf={(item) => item.id}
      itemWidth={tile()}
      more={p.more}
      extra={p.more
        ? <SeeAll id={"see-all-" + s().id} label={s().title} press={p.more} />
        : undefined}
      onEnd={pages.more}
      end={pages.done() ? undefined : (
        <TileSkeleton
          testID={s().id + "-loading"}
          width={tile()}
          height={height()}
          label={"Loading more " + s().title.toLowerCase()}
        />
      )}
      cell={(item) =>
        item.kind === "resume"
          ? <ResumeTile item={item.resume} />
          : <SectionTile id={s().id} layout={s().layout} item={item} />}
    />
  );
}
