// What the search page offers before the first letter: tiles to browse by, and
// a few rows of the library that change from day to day.
import { signal, untracked } from "nsh";
import { cover, landscape } from "../library";
import type { Art, Title } from "../model";
import { titles } from "./catalog";
import { fixtures } from "./client";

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

export const searchStart = signal<SearchStart | undefined>(undefined);
export function loadSearchStart() {
  if (untracked(fixtures)) searchStart.set(sample());
}
