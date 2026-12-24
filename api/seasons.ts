// The seasons of a series, for the list beside a season's name. A season's own page
// loads only that season.
import { signal, untracked } from "nsh";
import type { Series } from "../model";
import { onLibraryChange, request, sessionVersion } from "./client";

interface Row {
  id: string;
  number?: number | null;
  title?: string;
}
const held = signal<Record<string, Row[]>>({});
const asked = new Set<string>();
onLibraryChange(() => {
  asked.clear();
  held.set({});
});

async function load(series: string) {
  if (asked.has(series)) return;
  asked.add(series);
  const session = untracked(sessionVersion);
  try {
    const rows = await request("GET", "/v1/items", { query: { parent_id: series, limit: 200 } });
    if (session !== untracked(sessionVersion)) return;
    held.update((all) => ({ ...all, [series]: rows.filter((r) => r.kind === "season") }));
  } catch {
    // The list is an extra way to go. The next page asks again.
    asked.delete(series);
  }
}

/** The seasons by number, with the specials last. */
export function seasonsOf(series: Series): Row[] {
  if (series.server) void load(series.server.id);
  const rows = (series.server && held()[series.server.id]) || series.seasons;
  return [...rows].sort((a, b) => (a.number || Infinity) - (b.number || Infinity));
}
