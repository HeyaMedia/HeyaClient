// Playing something that the server picks: radio, mixes and long lists.
import { signal, untracked } from "nsh";
import { t } from "../i18n";
import { hydrate } from "../api/catalog";
import { describe, request, type Schema, sessionVersion } from "../api/client";
import type { Playable } from "../library";
import { openSection, type QueueSource, start } from "../store";

// A play action that needs the server: one at a time, with its state and
// any refusal shown in the music frame.
export const busy = signal("");
export const problem = signal("");
export async function playFrom(
  key: string,
  load: () => Promise<Playable[]>,
  then?: ((items: Playable[]) => void) | QueueSource,
) {
  if (untracked(busy)) return;
  const version = untracked(sessionVersion);
  busy.set(key);
  problem.set("");
  try {
    const items = await load();
    if (version !== untracked(sessionVersion)) return;
    if (!items.length) problem.set(t("There is nothing to play here yet."));
    else if (typeof then === "function") then(items);
    else start(items, 0, true, { source: then });
  } catch (e) {
    if (version === untracked(sessionVersion)) problem.set(describe(e));
  } finally {
    busy.set("");
  }
}
export const working = (key: string) => busy() === key;
export async function mixQueue(mix: Schema["Mix"], seed?: string | string[]) {
  const seeds = Array.isArray(seed) ? { seed_ids: seed.join(",") } : seed ? { seed_id: seed } : {};
  const ids = await request("GET", "/v1/music/queue", {
    query: { mix, ...seeds, limit: 50 },
  });
  return ids.length ? (await hydrate(ids)).tracksOn("results") : [];
}

export function seedRadio(id: string, source?: QueueSource) {
  void playFrom(
    "radio",
    () => mixQueue("radio", id),
    source ?? {
      name: t("Song radio"),
      open: () => openSection("Music", "Stations"),
    },
  );
}
