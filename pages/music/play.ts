// What the Play and Shuffle buttons of an artist, an album and the library start.
import { shuffledSongs, songQueue, songs as libraryTracks } from "../../api/catalog";
import { fixtures } from "../../api/client";
import { mixQueue, playFrom } from "../../components/PlayFrom";
import { albumQueue, type Playable } from "../../library";
import { type Album, type Artist } from "../../model";
import { openLibrary, type QueueSource, start } from "../../store";

export const artistTracks = (a: Artist) => a.albums.flatMap((album) => albumQueue(a, album));

/** Releases and tracks of an artist or album, from the server's child counts when it has them. */
export const releasesOf = (a: Artist) => a.server?.children ?? a.albums.length;

export const tracksIn = (
  album: Album,
) => (fixtures() ? album.tracks.length : (album.server?.children ?? album.tracks.length));

export const tracksOf = (model: { tracksOn: (key: string) => Playable[] }) =>
  model.tracksOn("results");

/** The songs of one artist or the whole library in random order. */
export const serverShuffle = (artist?: string, library_id?: string) =>
  shuffledSongs({ view: "library", id: artist, library_id });

/** An artist's or album's songs in release and track order. */
export const artistSongs = (artist: string) =>
  songQueue({ view: "library", group: "songs", sort: "sequence", id: artist, limit: 100 });

/** What an artist's Play plays: the popular songs first, then the others in release order. */
export const artistQueue = (artist: string, limit = 100) =>
  songQueue({ view: "library", group: "songs", sort: "popular", id: artist, limit });

/** Radio that follows a whole playlist. Songs drawn from all over it take
 * turns as the seed, and each start draws new ones. */
export function playlistRadio(songs: readonly string[], source: QueueSource) {
  const left = songs.slice();
  const seeds = Array.from(
    { length: Math.min(6, left.length) },
    () => left.splice(Math.floor(Math.random() * left.length), 1)[0],
  );
  void playFrom("radio", () => mixQueue("radio", seeds), source);
}

export function shuffleLibrary() {
  const source = { name: "All songs", open: () => openLibrary({ group: "songs" }) };
  if (fixtures()) shuffle(libraryTracks(), source);
  else void playFrom("shuffle", () => serverShuffle(), source);
}

export function shuffle(items: Playable[], source?: QueueSource) {
  const songs = items.slice();
  for (let i = songs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [songs[i], songs[j]] = [songs[j], songs[i]];
  }
  start(songs, 0, true, { source });
}
