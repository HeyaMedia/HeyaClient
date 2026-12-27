// Series of albums, such as Dream Dance Vol. 1 to 95 (/v1/music/collections).
import { resolveQueueEntries } from "./catalog";
import { request, type Schema } from "./client";
import type { Playable } from "../library";

/** A series of albums, as its tile shows it. */
export type MusicCollection = Schema["MusicCollectionSummary"];
/** One place in a series. Without `album_id` the library does not have it. */
export type CollectionEntry = Schema["MusicCollectionEntry"];
export type CollectionShelf = Schema["MusicCollectionShelf"];
export type MusicCollectionPage = Schema["MusicCollection"];
/** The songs mixed, one of each volume in order, or whole volumes in order. */
export type CollectionOrder = NonNullable<
  Extract<Schema["MusicMixSeed"], { kind: "collection" }>["order"]
>;
export interface Years {
  from: number;
  to: number;
}

export const musicCollections = async () =>
  (await request("GET", "/v1/music/collections")).collections;
export const musicCollection = (id: string) =>
  request("GET", "/v1/music/collections/{id}", { path: { id } });

// A trip has one song of each volume. Whole volumes start as one read of three parts.
const most: Record<CollectionOrder, number> = { radio: 50, trip: 500, series: 300 };
export async function collectionSongs(
  id: string,
  order: CollectionOrder,
  years?: Years,
): Promise<Playable[]> {
  const seed = {
    kind: "collection" as const,
    id,
    order,
    ...(years && { from_year: years.from, to_year: years.to }),
  };
  const songs = await request("POST", "/v1/music/mix", {
    body: { seed, limit: most[order] },
  });
  return songs.length ? resolveQueueEntries(songs) : [];
}
