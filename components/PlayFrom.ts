// Playing something that the server picks: radio, mixes and long lists.
import { untracked } from "nsh";
import { t } from "../i18n";
import { hydrate } from "../api/catalog";
import { describe, request, type Schema, sessionVersion } from "../api/client";
import type { Playable } from "../library";
import { openSection, playing, type QueueSource, start as play } from "../store";
import { beginStart } from "../starting";

/** Loads songs and plays them, or hands them to `then`. The pressed button waits meanwhile. */
export async function playFrom(
  load: () => Promise<Playable[]>,
  then?: ((items: Playable[]) => void) | QueueSource,
) {
  const start = beginStart("", {
    fromSilence: !untracked(playing),
    again: () => void playFrom(load, then),
  });
  const version = untracked(sessionVersion);
  const wanted = () => version === untracked(sessionVersion) && start.wanted();
  try {
    const items = await load();
    if (!wanted()) return;
    if (!items.length) return start.fail(t("There is nothing to play here yet."), false);
    start.goOn(() => {
      if (typeof then === "function") then(items);
      else play(items, 0, true, { source: then });
    });
  } catch (e) {
    if (wanted()) start.fail(describe(e));
  } finally {
    if (version !== untracked(sessionVersion)) start.end();
  }
}
export async function mixQueue(mix: Schema["Mix"], seed?: string | string[]) {
  const seeds = Array.isArray(seed) ? { seed_ids: seed.join(",") } : seed ? { seed_id: seed } : {};
  const ids = await request("GET", "/v1/music/queue", {
    query: { mix, ...seeds, limit: 50 },
  });
  return tracksForQueue(ids);
}

async function tracksForQueue(ids: string[]) {
  return ids.length ? (await hydrate(ids)).tracksOn("results") : [];
}

function radio(load: () => Promise<Playable[]>, source?: QueueSource) {
  return playFrom(
    load,
    source ?? {
      name: t("Song radio"),
      open: () => openSection("Music", "Stations"),
    },
  );
}

export function seedRadio(id: string, source?: QueueSource) {
  void radio(() => mixQueue("radio", id), source);
}

export function factRadio(fact: string) {
  return radio(async () =>
    tracksForQueue(
      await request("GET", "/v1/music/queue", {
        query: { mix: "radio", fact, limit: 50 },
      }),
    )
  );
}
