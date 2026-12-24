import { browse, type BrowseQuery } from "../api/catalog";
import { sessionVersion } from "../api/client";
import type { Playable } from "../library";

/** Read a whole music list without attaching playback continuation to its rows. */
export async function collectTracks(query: BrowseQuery, active = () => true) {
  const version = sessionVersion();
  const tracks = new Map<string, Playable>();
  let offset = 0;
  while (active() && sessionVersion() === version) {
    const model = await browse({ ...query, limit: 100, offset });
    if (!active() || sessionVersion() !== version) break;
    for (const track of model.tracksOn("results")) {
      if (!tracks.has(track.id)) tracks.set(track.id, track);
    }
    const next = model.page?.next_offset;
    if (next == null || next <= offset) return [...tracks.values()];
    offset = next;
  }
  return [];
}

/** The songs from `start` up to `end` of a list, in its order, a few pages at a time. */
export async function readTracks(query: BrowseQuery, start: number, end: number) {
  const size = 100;
  const pages: Playable[][] = [];
  for (let at = start; at < end; at += 3 * size) {
    const offsets = [at, at + size, at + 2 * size].filter((offset) => offset < end);
    pages.push(
      ...await Promise.all(offsets.map(async (offset) => {
        const limit = Math.min(size, end - offset);
        return (await browse({ ...query, limit, offset })).tracksOn("results").slice(0, limit);
      })),
    );
  }
  return pages.flat();
}
