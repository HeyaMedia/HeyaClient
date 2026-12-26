// The main colors of artwork. A page asks for all its covers in one request.
import type { Art } from "../model";
import { failure, onLibraryChange, passes, request, type Schema } from "./client";

type Palette = string[];
interface Watcher {
  keys: (string | undefined)[];
  found: (Palette | undefined)[];
  tell: (found: readonly (Palette | undefined)[], settled: boolean) => void;
}
interface Want {
  id: string;
  role: Schema["Role"];
  watchers: Set<Watcher>;
  tries: number;
  due: number;
  asked: boolean;
}

const artworkPath =
  /^\/v1\/items\/([^/?]+)\/artwork\/(poster|backdrop|logo|still|cover|portrait)(?:\?.*)?$/;
/** Covers in one request, as many as the server takes. */
const BATCH = 100;
/** A palette is a few words, and a page of playlists shows more than a hundred covers. */
const KEPT = 1000;
/** Pauses before the server is asked again for colors that it did not have yet. */
const PAUSES = [3000, 6000, 12_000, 24_000];
const known = new Map<string, Palette>();
const wants = new Map<string, Want>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** Counts the sessions and grants, so that a late answer from before a change is dropped. */
let epoch = 0;
/** The server is older and takes one cover at a time. */
let single = false;

onLibraryChange(() => {
  epoch++;
  single = false;
  known.clear();
  for (const want of wants.values()) Object.assign(want, { tries: 0, due: 0, asked: false });
  schedule();
});

/** Ask when the next want is due. The short wait collects the covers of a whole page. */
function schedule() {
  clearTimeout(timer);
  timer = undefined;
  let next = Infinity;
  for (const want of wants.values()) if (!want.asked) next = Math.min(next, want.due);
  if (next < Infinity) timer = setTimeout(ask, Math.max(20, next - Date.now()));
}

function ask() {
  const now = Date.now();
  const due = [...wants].filter(([, want]) => !want.asked && want.due <= now).slice(0, BATCH);
  for (const [, want] of due) want.asked = true;
  if (due.length) void (single ? askEach(due) : askAll(due));
  schedule();
}

async function askAll(due: [string, Want][]) {
  const asked = epoch;
  try {
    const { palettes } = await request("POST", "/v1/artwork/palettes", {
      body: { items: due.map(([, { id, role }]) => ({ id, role })) },
    });
    if (asked !== epoch) return;
    settle(due.map(([key], i) => {
      const entry = palettes[i];
      return [key, entry?.later ? undefined : entry?.colors ?? []];
    }));
  } catch (e) {
    if (asked !== epoch) return;
    if ([404, 405].includes(failure(e).status)) {
      single = true;
      return askEach(due);
    }
    settle(due.map(([key]) => [key, passes(e) ? undefined : []]));
  }
}

async function askEach(due: [string, Want][]) {
  const asked = epoch;
  await Promise.all(due.map(async ([key, { id, role }]) => {
    let colors: Palette | undefined;
    try {
      colors = (await request("GET", "/v1/items/{id}/artwork/{role}/palette", {
        path: { id, role },
      })).colors;
    } catch (e) {
      // Files that are away for now say nothing about the colors.
      if (!passes(e)) colors = [];
    }
    if (asked === epoch) settle([[key, colors]]);
  }));
}

/** Hand out an answer. Colors that are not there yet are asked for again, a few times. */
function settle(answers: [string, Palette | undefined][]) {
  const told = new Set<Watcher>();
  for (const [key, colors] of answers) {
    const want = wants.get(key);
    if (colors) {
      if (known.size >= KEPT) known.delete(known.keys().next().value!);
      known.set(key, colors);
    }
    if (!want) continue;
    if (!colors && want.tries < PAUSES.length) {
      want.due = Date.now() + PAUSES[want.tries++];
      want.asked = false;
      // Those beside it may be there already.
      for (const watcher of want.watchers) told.add(watcher);
      continue;
    }
    wants.delete(key);
    for (const watcher of want.watchers) {
      watcher.keys.forEach((k, i) => {
        if (k === key) watcher.found[i] = colors ?? [];
      });
      told.add(watcher);
    }
  }
  for (const watcher of told) {
    if (watcher.found.some(Boolean)) {
      watcher.tell(watcher.found, !watcher.found.includes(undefined));
    }
  }
  schedule();
}

/** Hear the main colors of several artworks as `#rrggbb`, the most prominent first, each time
 * more of them are known. A palette is undefined until then, and empty for art of other places
 * or without a clear color. Call the result to stop. */
export function watchPalettes(
  arts: readonly (Art | null | undefined)[],
  tell: Watcher["tell"],
): () => void {
  const watcher: Watcher = { keys: [], found: [], tell };
  let live = true;
  for (const art of arts) {
    const match = typeof art === "string" ? artworkPath.exec(art) : null;
    // One answer for every width of the same artwork revision.
    const key = match?.[0].replace(/w=\d+&?/, "");
    const palette = key === undefined ? [] : known.get(key);
    watcher.keys.push(key);
    watcher.found.push(palette);
    if (!match || !key || palette) continue;
    let want = wants.get(key);
    if (!want) {
      want = {
        id: match[1],
        role: match[2] as Schema["Role"],
        watchers: new Set(),
        tries: 0,
        due: 0,
        asked: false,
      };
      wants.set(key, want);
    }
    want.watchers.add(watcher);
  }
  if (watcher.found.includes(undefined)) schedule();
  if (!watcher.found.length || watcher.found.some(Boolean)) {
    queueMicrotask(() => live && tell(watcher.found, !watcher.found.includes(undefined)));
  }
  return () => {
    live = false;
    for (const key of watcher.keys) {
      const want = key === undefined ? undefined : wants.get(key);
      want?.watchers.delete(watcher);
      if (want && !want.watchers.size) wants.delete(key!);
    }
  };
}

/** The main colors of one artwork. Empty when there are none, or the server cannot answer. */
export const artPalette = (art: Art | null | undefined) =>
  new Promise<Palette>((resolve) => {
    watchPalettes([art], ([colors], settled) => settled && resolve(colors ?? []));
  });
