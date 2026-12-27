import type { BrowsePage, BrowseQuery } from "./catalog";
import type { BrowseEvent, CatalogSection } from "./events";

type Section = CatalogSection | "watching" | "*";
const video = ["tv", "anime"] as const;
const kinds = new Map<string, readonly CatalogSection[]>([
  ["movie", ["movies"]],
  ["series", video],
  ["tv", ["tv"]],
  ["anime", ["anime"]],
  ["season", video],
  ["episode", video],
  ["artist", ["music"]],
  ["album", ["music"]],
  ["track", ["music"]],
  ["book", ["books"]],
  ["audiobook", ["audiobooks"]],
]);
const groups = new Map<string, readonly Section[]>([
  ["movies", ["movies"]],
  ["tv", ["tv"]],
  ["series", video],
  ["anime", ["anime"]],
  ["episodes", video],
  ["music", ["music"]],
  ["albums", ["music"]],
  ["songs", ["music"]],
  ["books", ["books"]],
  ["audiobooks", ["audiobooks"]],
  ["watching", ["watching"]],
  ["top-rated", ["movies", ...video]],
  ["for-you", ["movies", ...video]],
  ["artists", ["music"]],
]);

export interface BrowseClock {
  sequence: number;
  reset: number;
  catalog: number;
  marks: ReadonlyMap<string, number>;
}
export const emptyBrowseClock: BrowseClock = {
  sequence: 0,
  reset: 0,
  catalog: 0,
  marks: new Map(),
};
const key = (library: string, section: Section) => `${library}/${section}`;

/** Whether an event only tells that a song moved on. The event itself carries the place. */
export const onlyPlaying = (event: BrowseEvent) =>
  event.type === "watch" && !event.up_next.length &&
  event.changes.every((row) => row.kind === "track" && !row.finished);

/** The kinds of titles that a change of the library concerns. */
const sectionsOf = (row: { kind: string; sections: readonly CatalogSection[] }) =>
  row.sections.some((section) => section !== "home")
    ? row.sections
    : (kinds.get(row.kind) ?? row.sections);
/** What a change of a kind can change on Home. "shell" holds the numbers of the menus. */
const filmRows = ["banner", "for-you", "top-rated"];
const homeRows = new Map<CatalogSection, readonly string[]>([
  ["movies", ["movies", ...filmRows]],
  // A new episode can also continue a show that was at its end.
  ["tv", ["series", "watching", ...filmRows]],
  ["anime", ["anime", "watching", ...filmRows]],
  ["music", ["albums", "artists"]],
  ["books", ["books"]],
  ["audiobooks", ["audiobooks"]],
]);

/** The parts of Home that events can change, or nothing when they can change all of it. */
export function homeRowsOf(events: readonly BrowseEvent[]): string[] | undefined {
  const rows = new Set<string>();
  for (const event of events) {
    if (event.type === "catalog") {
      rows.add("shell");
      for (const row of event.changes) {
        // A title that goes can be in any row.
        if (row.op === "remove") return;
        // One that changes can be one that somebody watches.
        if (row.kind === "movie" && row.op === "update") rows.add("watching");
        for (const section of sectionsOf(row)) {
          if (section === "home") continue;
          const parts = homeRows.get(section);
          if (!parts) return;
          for (const part of parts) rows.add(part);
        }
        if (sectionsOf(row).every((section) => section === "home")) return;
      }
      continue;
    }
    for (const row of event.changes) {
      rows.add("for-you").add(row.kind === "track" ? "artists" : "watching");
    }
    if (event.up_next.length) rows.add("for-you").add("watching");
  }
  return [...rows];
}

/** A bounded set of section marks per library, shared by mounted and cached pages. */
export function advanceBrowseClock(
  clock: BrowseClock,
  events?: readonly BrowseEvent[],
  page?: BrowsePage,
): BrowseClock {
  const sequence = clock.sequence + 1;
  if (!events) return { sequence, reset: sequence, catalog: sequence, marks: new Map() };
  const marks = new Map(clock.marks);
  function mark(library: string | null | undefined, sections: readonly Section[]) {
    for (const section of ["*", "home", ...sections] as const) {
      marks.set(key("*", section), sequence);
      marks.set(key(library ?? "", section), sequence);
    }
  }
  function markMedia(library: string, sections: readonly CatalogSection[]) {
    const watching = sections.some((section) => section !== "home" && section !== "music");
    mark(library, watching ? [...sections, "watching"] : sections);
  }
  for (const event of events) {
    if (event.type === "catalog") {
      for (const row of event.changes) {
        markMedia(row.library_id, sectionsOf(row));
      }
    } else {
      for (const row of event.changes) markMedia(row.library_id, kinds.get(row.kind) ?? ["home"]);
      for (const next of event.up_next) {
        const library = next.library_id ??
          page?.items.find((item) => item.id === next.series_id)?.library_id;
        mark(library, [...video, "watching"]);
      }
    }
  }
  const catalog = events.some((event) => event.type === "catalog") ? sequence : clock.catalog;
  return { sequence, reset: clock.reset, catalog, marks };
}

/** Use the query's selected library and domain. A detail's current record
 * supplies its domain and library when navigation did not specify them. */
export function scopedBrowseRevision(clock: BrowseClock, query?: BrowseQuery, page?: BrowsePage) {
  const item = query?.view === "detail" && query.id
    ? page?.items.find((row) => row.id === query.id)
    : undefined;
  const library = query?.library_id ?? item?.library_id ?? "*";
  let sections: readonly Section[] | undefined;
  if (query?.view === "home") sections = query.section ? groups.get(query.section) : ["home"];
  else if (query?.view === "music") sections = ["music"];
  else if (query?.view === "dashboard" && query.group === "tv") sections = video;
  else if (query?.view === "dashboard" && query.group === "books") {
    sections = ["books", "audiobooks"];
  } else if (item) sections = kinds.get(item.kind);
  else if (query?.group) sections = groups.get(query.group);

  let revision = clock.reset;
  for (const section of sections ?? ["*"] as const) {
    revision = Math.max(
      revision,
      clock.marks.get(key(library, section)) ?? 0,
      clock.marks.get(key("", section)) ?? 0,
    );
  }
  return revision;
}
