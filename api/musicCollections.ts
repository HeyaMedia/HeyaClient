// Series of albums, such as Dream Dance Vol. 1 to 95 (/v1/music/collections).
import { resolveQueueEntries } from "./catalog";
import { request } from "./client";
import type { Playable } from "../library";

/** A series of albums, as its tile shows it. */
export interface MusicCollection {
  id: string;
  title: string;
  /** Null when the albums have several artists. */
  artist: string | null;
  owned: number;
  /** How many the series has in all, when someone knows. */
  total: number | null;
  songs: number;
  duration_ms: number;
  first_year: number | null;
  last_year: number | null;
  /** Up to four albums, spread over the years. */
  covers: string[];
}
/** One place in a series. Without `album_id` the library does not have it. */
export interface CollectionEntry {
  position: number | null;
  /** "Vol. 12" */
  label: string | null;
  title: string;
  year: number | null;
  album_id: string | null;
  artist_id: string | null;
  artist: string | null;
  songs: number | null;
  known_as: string | null;
  /** Other albums on the same place. */
  editions: string[];
}
export interface CollectionShelf {
  kind: "main" | "special";
  title: string | null;
  entries: CollectionEntry[];
}
export interface MusicCollectionPage extends MusicCollection {
  shelves: CollectionShelf[];
}
/** The songs mixed, one of each volume in order, or whole volumes in order. */
export type CollectionOrder = "radio" | "trip" | "series";
export interface Years {
  from: number;
  to: number;
}

// Until the server's types hold these routes, they are described above.
const ask = request as unknown as <T>(
  method: "GET" | "POST",
  path: string,
  options?: { path?: { id: string }; body?: unknown },
) => Promise<T>;

export const musicCollections = async () =>
  (await ask<{ collections: MusicCollection[] }>("GET", "/v1/music/collections")).collections;
export const musicCollection = (id: string) =>
  ask<MusicCollectionPage>("GET", "/v1/music/collections/{id}", { path: { id } });

// A trip has one song of each volume. Whole volumes start as one read of three parts.
const most: Record<CollectionOrder, number> = { radio: 50, trip: 500, series: 300 };
export async function collectionSongs(
  id: string,
  order: CollectionOrder,
  years?: Years,
): Promise<Playable[]> {
  const seed = {
    kind: "collection",
    id,
    order,
    ...(years && { from_year: years.from, to_year: years.to }),
  };
  const songs = await ask<string[]>("POST", "/v1/music/mix", {
    body: { seed, limit: most[order] },
  });
  return songs.length ? resolveQueueEntries(songs) : [];
}
