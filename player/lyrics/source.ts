// The lyrics of one song as the server has them for this account: asked again while the
// server still looks, after a choice, and when a switch wants more.
import { computed, effect, signal, untracked } from "nsh";
import { describe, failure, request, sessionVersion } from "../../api/client";
import type { components } from "../../api/openapi";
import { lyricsRomaji, lyricsTranslation } from "../../store";
import { listenerLanguage } from "./language";
import { read, type Sheet } from "./model";

const again = 2000;
const tries = 15;
export const none: Sheet = read({});

/** Stores what this account wants for a song. */
export const choose = (id: string, body: components["schemas"]["LyricsChange"]) =>
  request("PUT", "/v1/items/{id}/lyrics/choice", { path: { id }, body });

export function lyricsSheet(id: () => string) {
  const found = signal<{ song: string; sheet: Sheet }>({ song: "", sheet: none });
  /** Counts answers with other lines, so that their rows are built again. */
  const revision = signal(0);
  const problem = signal("");
  /** A request runs, or the server still looks. */
  const busy = signal(true);
  const asked = signal(0);
  /** The song for which the services are asked even though it has lyrics of its own. */
  const deep = signal("");
  let shown = "";
  let lines = "";
  let count = 0;

  effect(() => {
    const song = id();
    const key = song + " " + sessionVersion();
    asked();
    const query = {
      ...(deep() === song ? { others: true } : {}),
      ...(lyricsRomaji() ? { romanize: true } : {}),
      // Not on the server yet: it passes over this until it can translate.
      ...(lyricsTranslation() ? { translate: listenerLanguage() } : {}),
    };
    const changed = key !== shown;
    shown = key;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      if (count++ >= tries) return false;
      timer = setTimeout(run, again);
      return true;
    };
    const run = () =>
      void request("GET", "/v1/items/{id}/lyrics/sheet", { path: { id: song }, query }).then(
        (data) => {
          if (!active) return;
          const sheet = read(data);
          const text = JSON.stringify(sheet.lines);
          if (text !== lines) {
            lines = text;
            revision.update((n) => n + 1);
          }
          found.set({ song, sheet });
          problem.set("");
          busy.set(sheet.pending && later());
        },
        (error) => {
          if (!active) return;
          if (failure(error).code === "lyrics_pending" && later()) return;
          busy.set(false);
          // What is on the screen stays when only asking for more failed.
          if (untracked(found).song !== song) problem.set(describe(error));
        },
      );
    queueMicrotask(() => {
      if (!active) return;
      if (changed) {
        count = 0;
        lines = "";
        found.set({ song: "", sheet: none });
        problem.set("");
      }
      busy.set(true);
      run();
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });

  const reload = () => {
    count = 0;
    problem.set("");
    asked.update((n) => n + 1);
  };
  return {
    sheet: () => found().sheet,
    /** Whether the sheet is the one of the song that is shown. */
    // A boolean of its own: the view must not be built again for every answer.
    loaded: computed(() => found().song === id()),
    revision: () => revision(),
    problem: () => problem(),
    busy: () => busy(),
    reload,
    /** Asks every service, for the list of other lyrics. */
    searchAll: () => {
      count = 0;
      deep.set(untracked(id));
    },
  };
}
