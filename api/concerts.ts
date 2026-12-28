// The concerts of an artist: the ones to come, and what was played at past ones. The server
// asks the services when somebody opens the artist. Their terms allow no copy on this device.
import { request, type Schema } from "./client";

export type ConcertSong = Schema["PlayedSong"];
export type Concert = Schema["LiveConcert"];
export type Concerts = Schema["Concerts"];

export const artistConcerts = (id: string) =>
  request("GET", "/v1/music/artists/{id}/concerts", { path: { id } });

export const concertKey = (one: Concert) => one.source + ":" + one.id;
