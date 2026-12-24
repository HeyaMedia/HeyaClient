// What Play would take for a movie or an episode: its version, sound and subtitles,
// by the same rule on the server that starts a video.
import { effect, signal, untracked } from "nsh";
import { fixtures, request, type Schema, sessionVersion } from "./client";
import { languageRules } from "./languages";

export type ItemTracks = Schema["ItemTracks"];

/** Counts the choices made here, so every page that shows them asks again. */
const choices = signal(0);

/**
 * Keeps an exact track for this title, and for the next episodes as well as the server can.
 * Null follows the settings again; -1 switches subtitles off.
 */
export async function saveTrack(
  item: string,
  file_id: string,
  change: { audio_track?: number | null; subtitle_track?: number | null },
) {
  await request("PUT", "/v1/items/{id}/tracks", {
    path: { id: item },
    body: { file_id, ...change },
  });
  choices.update((n) => n + 1);
}

/** The tracks of `item` for a version. A changed language rule asks again. */
export function useTracks(item: string | undefined, file: () => string | undefined) {
  const tracks = signal<ItemTracks | undefined>(undefined);
  let turn = 0;
  effect(() => {
    const file_id = file();
    languageRules();
    choices();
    if (!item || fixtures()) return;
    const mine = ++turn;
    const session = untracked(sessionVersion);
    request("GET", "/v1/items/{id}/tracks", { path: { id: item }, query: { file_id } })
      .then((found) => {
        if (mine === turn && session === untracked(sessionVersion)) tracks.set(found);
      })
      // The file's own list stays on the page.
      .catch(() => {});
  });
  return tracks;
}
