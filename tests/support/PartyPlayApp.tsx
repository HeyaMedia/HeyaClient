// The app without sound and with parties, for a test in which a second person
// uses the same server. It writes what plays, and how far off it is, to the test's storage.
import "./MutedApp";
import { Audio, Video } from "heya-native";
import { Storage, untracked } from "nsh";
import { serverNow } from "../../party/server";
import { present, room } from "../../party/state";
import { targetPlace } from "../../party/sync";
import { filmSession } from "../../player/NativeVideo";
import { expanded, playbackError, playing, queue } from "../../store";

export interface PartyPlay {
  title: string;
  queue: number;
  sounds: "film" | "song" | "";
  /** Whether it runs, by the player's own word. */
  runs: boolean;
  place: number;
  /** How far the player is ahead of the party, in milliseconds. */
  off: number | null;
  people: number;
  waiting: boolean;
  party: boolean;
  film: boolean;
  error: string;
  /** The last changes, for a test that fails. */
  trail: string[];
}
const trail: string[] = [];
let before = -1;
setInterval(() =>
  untracked(() => {
    const here = room();
    const film = filmSession();
    const song = Audio.status();
    const at = film ? Video.place(film.id) : song?.id ? song.position - (song.delay ?? 0) : null;
    const place = at == null ? -1 : at * 1000;
    const state: PartyPlay = {
      title: playing()?.title ?? "",
      queue: queue().length,
      sounds: film ? "film" : song?.id ? "song" : "",
      runs: film ? place > before && before >= 0 : song?.state === "playing",
      place,
      off: here?.state.playing && !here.state.waiting && at != null
        ? place - targetPlace(here.state, serverNow())
        : null,
      people: present().length,
      waiting: !!here?.state.waiting,
      party: !!here,
      film: expanded(),
      error: playbackError(),
      trail,
    };
    before = place;
    const line = [
      here?.state.entry?.slice(-4),
      here?.state.playing ? "plays" : "stands",
      here?.state.place_ms,
      "of " + here?.state.item?.duration_ms,
      state.title,
      state.sounds,
      state.runs,
    ].join(" ");
    if (trail.at(-1)?.split(" @")[0] !== line) {
      trail.push(line + " @" + Math.round(place));
      if (trail.length > 12) trail.shift();
    }
    void Storage.setItem("test.party", JSON.stringify(state));
  }), 200);
