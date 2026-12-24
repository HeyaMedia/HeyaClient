// The song that a radio station plays now. The server reads it from the stream,
// because the player does not report it. Many stations name none.
import { effect, signal, untracked } from "nsh";
import { paused, playing } from "../store";
import { request, sessionVersion } from "./client";
import type { Station } from "../model";

const every = 20_000;
const reported = signal<{ stream: string; title: string; artist: string } | undefined>(undefined);

/** What the playing station says is on air (reactive). */
export function songOnAir(station?: Station) {
  const now = reported();
  return station?.stream && now?.stream === station.stream ? now : undefined;
}

/** Reads the song of the playing station, and tells the directory once that it was played. */
export function StationSongs() {
  let counted = "";
  effect(() => {
    const station = playing()?.live ? playing()?.station : undefined;
    const stream = station?.stream;
    const session = sessionVersion();
    if (!stream || paused()) return;
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    if (station.directory && counted !== station.directory) {
      counted = station.directory;
      void request("POST", "/v1/radio/directory/{stationuuid}/click", {
        path: { stationuuid: station.directory },
      }).catch(() => {/* The count helps the directory only. */});
    }
    const read = async () => {
      let wait = every;
      try {
        const now = await request("GET", "/v1/radio/now-playing", { query: { url: stream } });
        if (gone || session !== untracked(sessionVersion)) return;
        const title = now?.title?.trim();
        reported.set(title ? { stream, title, artist: now?.artist?.trim() ?? "" } : undefined);
        // A station that names no song now seldom starts to.
        if (!title) wait = every * 6;
      } catch {
        wait = every * 6;
      }
      if (!gone) timer = setTimeout(() => void read(), wait);
    };
    timer = setTimeout(() => void read(), 0);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  });
  return null;
}
