// Songs that the server has not measured yet. The app names the ones that play
// soon, and the server measures them first: their volume, then the rest.
import { computed, effect } from "nsh";
import { link, request, type Schema, sessionVersion, signedIn } from "./client";
import { eventStreamLive } from "./events";
import type { SongEdges } from "./music";
import { songOf, upcoming } from "./songStore";
import { playing } from "../store";

/** The server takes this many songs in one request. */
const MOST = 20;

/** What the server knows about these songs now. It measures what is missing. */
export async function analyzeSongs(items: Schema["Song"][]) {
  const { songs } = await request("POST", "/v1/songs/analyze", { body: { items } });
  return songs as (Schema["AnalyzedSong"] & { edges?: SongEdges | null })[];
}

/** Names the songs that the queue loads ahead, each one once. */
export function AnalyzeSongs() {
  // The playing song asks for itself when it opens.
  const wanted = computed(() =>
    signedIn() && link() === "online"
      ? upcoming().filter((id) => id !== songOf(playing())).slice(0, MOST).join()
      : ""
  );
  let asked = new Set<string>();
  effect(() => {
    // A server that restarted has forgotten what it was asked. A lost connection alone is no news.
    sessionVersion();
    if (eventStreamLive()) asked = new Set();
  });
  effect(() => {
    const ids = wanted().split(",").filter(Boolean);
    eventStreamLive();
    if (!ids.length) return;
    // Skipping through a queue asks once, for the songs that stay.
    const timer = setTimeout(() => {
      const fresh = ids.filter((id) => !asked.has(id));
      asked = new Set(ids);
      if (!fresh.length) return;
      // The songs play without it too, so a failure is not told.
      void analyzeSongs(fresh.map((id) => ({ id }))).catch(() => {
        for (const id of fresh) asked.delete(id);
      });
    }, 1500);
    return () => clearTimeout(timer);
  });
  return null;
}
