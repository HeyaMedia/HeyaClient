// The concerts of an artist: the ones to come, and what was played at past ones. The server
// asks the services when somebody opens the artist. Their terms allow no copy on this device.
import { request } from "./client";

/** A service that the answer comes from. Its terms ask for its name and a link. */
export type ConcertSource = { id: string; name: string; url?: string | null };
export type ConcertSong = {
  title: string;
  /** The library's own song. */
  song?: string | null;
  /** Such as "Encore". */
  part?: string | null;
  original_artist?: string | null;
  note?: string | null;
  /** From tape, as before the first song. */
  tape?: boolean;
};
export type Concert = {
  source: string;
  /** The same in every answer, within its source. */
  id: string;
  /** The date at the place, such as "2027-03-14". */
  day: string;
  /** The clocks at the place, such as "20:00". */
  local_time?: string | null;
  status: "planned" | "moved" | "postponed" | "cancelled" | "over";
  title?: string | null;
  tour?: string | null;
  venue?: string | null;
  city?: string | null;
  /** A code such as "DK". */
  country?: string | null;
  url?: string | null;
  songs: ConcertSong[];
};
export type Concerts = {
  state: string;
  sources: ConcertSource[];
  /** The next one first. */
  coming: Concert[];
  /** The last one first, at most 20. */
  past: Concert[];
};

// The generated types do not know this route yet.
const ask = request as unknown as (
  method: "GET",
  route: string,
  options: { path: { id: string } },
) => Promise<Concerts>;
export const artistConcerts = (id: string) =>
  ask("GET", "/v1/music/artists/{id}/concerts", { path: { id } });

export const concertKey = (one: Concert) => one.source + ":" + one.id;
