// New and coming albums of the artists that somebody plays or loves (GET /v1/music/releases).
import { request } from "./client";

export interface MusicRelease {
  id: string;
  artist_id: string;
  artist: string;
  /** The artist's name in the language of the library, or in Latin letters. */
  artist_known_as?: string | null;
  title: string;
  /** Album, EP or Single. */
  type: string;
  /** Such as 2027-01-31. */
  date: string;
  cover?: string | null;
  /** The album in the library. Null when it is not there. */
  album_id?: string | null;
}
export interface MusicReleases {
  /** Out in the last 90 days, newest first. */
  recent: MusicRelease[];
  /** Still to come, the next one first. */
  coming: MusicRelease[];
}

export const musicReleases = (singles: boolean): Promise<MusicReleases> =>
  // @ts-expect-error The types come with the server's next version.
  request("GET", "/v1/music/releases", { query: singles ? { singles } : {} });
