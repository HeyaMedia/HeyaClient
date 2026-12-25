// What the search page offers before the first letter: tiles to browse by, and
// a few rows of the library that change from day to day.
import { signal, untracked } from "nsh";
import { cover, landscape } from "../library";
import type { Art, Title } from "../model";
import { build, titles } from "./catalog";
import { fixtures, request, type Schema, sessionVersion } from "./client";
import type { ServerItem } from "./itemRecords";

export type TileSection = "movie" | "tv" | "anime" | "music" | "book" | "podcast" | "radio";
export interface SearchTile {
  section: TileSection;
  kind: "genre" | "decade" | "mood" | "country" | "category";
  value: string;
  label: string;
  count: number;
  image?: Art;
  color?: string;
}
export interface SearchRow {
  id: string;
  title: string;
  items: Title[];
}
export interface SearchStart {
  backdrop?: Art;
  tiles: SearchTile[];
  rows: SearchRow[];
}

const sectionOf = { artist: "music", book: "book", podcast: "podcast" } as const;
/** The sample library's own answer. */
function sample(): SearchStart {
  const all = untracked(titles);
  const tiles = new Map<string, SearchTile & { from: Title[] }>();
  const add = (t: Title, kind: SearchTile["kind"], value: string, label = value) => {
    const section = t.kind === "movie" || t.kind === "tv" || t.kind === "anime"
      ? t.kind
      : sectionOf[t.kind];
    const key = section + kind + value;
    const tile = tiles.get(key) ??
      { section, kind, value, label, count: 0, from: [] as Title[] };
    tile.count++;
    tile.from.push(t);
    tiles.set(key, tile);
  };
  for (const t of all) {
    if (t.kind === "podcast") continue;
    for (const genre of t.genres) add(t, "genre", genre);
    if (t.kind === "movie") {
      const decade = String(Math.floor(t.year / 10) * 10);
      add(t, "decade", decade, decade + "s");
    }
  }
  // Neighbors do not show the same picture.
  const used = new Set<string>();
  const list = [...tiles.values()].sort((a, b) => b.count - a.count).map(({ from, ...tile }) => {
    const pick = from.find((t) => !used.has(t.id)) ?? from[0];
    used.add(pick.id);
    return { ...tile, image: cover(pick) };
  });
  const screens = all.filter((t) => t.kind === "movie" || t.kind === "tv" || t.kind === "anime");
  return {
    backdrop: screens.map((t) => landscape(t)).find((art) => !!art),
    tiles: list,
    rows: [
      { id: "unwatched", title: "Not watched yet", items: screens.slice(2, 14) },
      {
        id: "not_heard",
        title: "Not heard for a while",
        items: all.filter((t) => t.kind === "artist").slice(0, 12),
      },
    ],
  };
}

const rowTitles: Record<string, string> = {
  unwatched: "Not watched yet",
  not_heard: "Not heard for a while",
};
/** The server's answer, with its items as the titles that cards show. */
function received(answer: Schema["SearchStart"]): SearchStart {
  return {
    backdrop: answer.backdrop?.image_url as Art | undefined,
    tiles: answer.tiles.map(({ image_url, ...tile }) => ({
      ...tile as Omit<SearchTile, "image">,
      label: tile.label.slice(0, 1).toUpperCase() + tile.label.slice(1),
      // A country's picture is the logo of any one station, which says nothing about the country.
      image: tile.kind === "country" ? undefined : (image_url ?? undefined) as Art | undefined,
    })),
    rows: answer.rows.map((row) => {
      const found = new Map(build([], row.items as ServerItem[]).all.map((t) => [t.id, t]));
      return {
        id: row.id,
        title: row.title_item
          ? "More with " + row.title_item.title
          : rowTitles[row.id] ?? "From your library",
        items: row.items.flatMap((item) => found.get(item.id) ?? []),
      };
    }),
  };
}

export const searchStart = signal<SearchStart | undefined>(undefined);
/** What the server offers changes from day to day, so a short while keeps the last answer. */
const fresh = 10 * 60_000;
let read = { session: -1, at: 0 };
export function loadSearchStart() {
  if (untracked(fixtures)) {
    searchStart.set(sample());
    return;
  }
  const session = untracked(sessionVersion);
  if (read.session === session && Date.now() - read.at < fresh) return;
  if (read.session !== session) searchStart.set(undefined);
  const mine = read = { session, at: Date.now() };
  // The page is an extra to the search field, so a failure leaves it empty until the next visit.
  void request("GET", "/v1/search/start").then((answer) => {
    if (read === mine && untracked(sessionVersion) === session) searchStart.set(received(answer));
  }).catch(() => {
    if (read === mine) read = { session, at: 0 };
  });
}
