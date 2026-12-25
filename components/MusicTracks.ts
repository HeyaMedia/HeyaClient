import { browse, type BrowseQuery } from "../api/catalog";
import { sessionVersion } from "../api/client";
import type { Playable } from "../library";

/** Read a whole music list without attaching playback continuation to its rows. */
export async function collectTracks(query: BrowseQuery, active = () => true) {
  const version = sessionVersion();
  const current = () => active() && sessionVersion() === version;
  const size = 100;
  const tracks = new Map<string, Playable>();
  let offsets = [0];
  while (current()) {
    const models = await Promise.all(
      offsets.map((offset) => browse({ ...query, limit: size, offset })),
    );
    if (!current()) break;
    for (const track of models.flatMap((model) => model.tracksOn("results"))) {
      if (!tracks.has(track.id)) tracks.set(track.id, track);
    }
    const last = models.at(-1)!.page;
    const next = last?.next_offset;
    if (next == null || next <= offsets.at(-1)!) return [...tracks.values()];
    // Three pages at a time, once the first has told how long the list is.
    offsets = [next, next + size, next + 2 * size].filter((offset) =>
      offset === next || offset < (last?.total ?? 0)
    );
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
