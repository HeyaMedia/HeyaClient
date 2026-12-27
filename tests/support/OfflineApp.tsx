// The app without sound, with a look into the songs on this device's disk.
// It writes what the store and the player hold to the test's storage, and
// lets a test jump to the end of a song or shrink the space for music.
import "../../App";
import { SongStore } from "heya-native";
import { Storage, untracked } from "nsh";
import { waitingAudio } from "../../player/ServerAudio";
import { native, paused, playing, position, queue, queueIndex, volume } from "../../store";
import { songSpace } from "../../preferences";

export interface Offline {
  /** Titles of the queue, and the ones on disk. */
  queue: string[];
  stored: string[];
  at: number;
  title: string;
  position: number;
  paused: boolean;
  waiting: boolean;
  songs: number;
  bytes: number;
  unsent: number;
}

const mute = () => volume.set(0);
mute();
// Signing in restores the account's settings.
setInterval(mute, 50);

const songId = (item: ReturnType<typeof queue>[number]) => item.serverAudio?.id ?? "";
setInterval(() =>
  untracked(() => {
    const items = queue();
    const found = new Set(SongStore.find(items.map(songId)).map((song) => song.item));
    const space = SongStore.space();
    const state: Offline = {
      queue: items.map((item) => item.title),
      stored: items.filter((item) => found.has(songId(item))).map((item) => item.title),
      at: queueIndex(),
      title: playing()?.title ?? "",
      position: position(),
      paused: paused(),
      waiting: waitingAudio(),
      songs: space.songs,
      bytes: space.bytes,
      unsent: SongStore.listens(100).length,
    };
    void Storage.setItem("test.offline", JSON.stringify(state));
  }), 200);

// What the test tells the app: "end" goes to the last seconds of the song,
// and "space 50" leaves 50 MB for music.
async function listen() {
  const url = await Storage.getItem("test.control");
  if (!url) return;
  const answer = await fetch(url, { method: "POST", body: JSON.stringify({ action: "told" }) });
  for (const word of await answer.json() as string[]) {
    const [name, value] = word.split(" ");
    const song = untracked(native);
    if (name === "end") song?.seek(song.length - 3);
    if (name === "space") songSpace.set(Number(value) / 1000);
  }
}
const again = () => setTimeout(() => void listen().catch(() => {}).finally(again), 300);
again();
