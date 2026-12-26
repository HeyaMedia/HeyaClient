// What the search page offers before the first letter: tiles to browse by, and
// a few rows of the library that change from day to day.
import { signal, untracked } from "nsh";
import { later, said, t } from "../i18n";
import type { Art, Title } from "../model";
import { build } from "./catalog";
import { request, type Schema, sessionVersion } from "./client";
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

const rowTitles: Record<string, string> = {
  unwatched: later("Not watched yet"),
  not_heard: later("Not heard for a while"),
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
      const found = new Map(
        build([], row.items as ServerItem[]).all.map((entry) => [entry.id, entry]),
      );
      return {
        id: row.id,
        title: row.title_item
          ? t("More with {title}", { title: row.title_item.title })
          : said(rowTitles[row.id]) ?? t("From your library"),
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
