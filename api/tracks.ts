// What Play would take for a movie or an episode: its version, sound and subtitles,
// by the same rule on the server that starts a video.
import { effect, signal, untracked } from "nsh";
import { fixtures, request, type Schema, sessionVersion } from "./client";
import { languageRules } from "./languages";

export type ItemTracks = Schema["ItemTracks"];

/** The tracks of `item` for a version. A changed language rule asks again. */
export function useTracks(item: string | undefined, file: () => string | undefined) {
  const tracks = signal<ItemTracks | undefined>(undefined);
  let turn = 0;
  effect(() => {
    const file_id = file();
    languageRules();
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
