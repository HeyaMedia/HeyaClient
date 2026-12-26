/** Where the queue's song is, kept on this device every few seconds. The server only
 * learns it now and then, and drops it once a song counts as played. So after a restart
 * or a reload, this is what the song goes on from. */
import { Storage, untracked } from "nsh";
import { server, username } from "./client";

export interface SongPlace {
  song: string;
  /** Its place in the queue: the same song can be in it twice. */
  index: number;
  seconds: number;
  playing: boolean;
}
type Kept = SongPlace & { account: string; at: number };

const key = "heya.song-place";
const every = 2;
const account = () => untracked(server) + "/" + untracked(username);
let kept: Kept | undefined;

/** Call it as often as the position moves: it writes every two seconds, and at a pause or jump. */
export function keepSongPlace(place: SongPlace) {
  const same = kept && kept.song === place.song && kept.index === place.index &&
    kept.playing === place.playing && kept.account === account();
  if (same && Math.abs(kept!.seconds - place.seconds) < every) return;
  kept = { ...place, account: account(), at: Date.now() };
  void Storage.setItem(key, JSON.stringify(kept)).catch(() => {});
}

/** Where this song of the queue was, and whether it played until a moment ago. */
export async function songPlace(song: string, index: number) {
  try {
    const last = JSON.parse((await Storage.getItem(key)) ?? "null") as Kept | null;
    if (
      !last || last.account !== account() || last.song !== song || last.index !== index ||
      !Number.isFinite(last.seconds) || last.seconds < 0
    ) return;
    const age = Date.now() - last.at;
    return { seconds: last.seconds, goesOn: last.playing && age >= 0 && age < 10_000 };
  } catch {
    return;
  }
}
