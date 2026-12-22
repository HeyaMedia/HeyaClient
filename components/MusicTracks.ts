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
