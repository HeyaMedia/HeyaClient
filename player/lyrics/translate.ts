// Translation by macOS on this machine, for lines that come without one. The text goes to
// nobody: it is never sent to a server, and the result is kept only while the app runs.
import { Translator } from "heya-native";
import { computed, effect, lifecycle, signal, untracked } from "nsh";
import { lyricsTranslation } from "../../store";
import type { Sheet } from "./model";

import { listenerLanguage, originalLanguage } from "./language";

/** "installed": it can be done now. "download": the system needs the language first. */
export type LocalState = "none" | "installed" | "download";
export interface Translated {
  line: string;
  background: string;
}

/** By song, language and text, for as long as the app runs. */
const kept = new Map<string, Translated[]>();

export function localTranslation(id: () => string, sheet: () => Sheet) {
  const state = signal<LocalState>("none");
  const found = signal<{ key: string; lines: Translated[] } | null>(null);
  const source = computed(() => originalLanguage(sheet()));

  effect(() => {
    const from = source();
    const to = listenerLanguage();
    // The language may have been downloaded while the app was in the background.
    lifecycle();
    let active = true;
    const asked = from && from !== to ? Translator.status(from, to) : Promise.resolve("");
    void asked.catch(() => "").then((answer) => {
      if (!active) return;
      state.set(
        answer === "installed" ? "installed" : answer === "supported" ? "download" : "none",
      );
    });
    return () => {
      active = false;
    };
  });

  /** The rows to translate: each line and its background voices, where no person did it. */
  const rows = computed(() =>
    sheet().lines.flatMap((line) => [
      line.translation ? "" : line.text,
      line.background && !line.background.translation ? line.background.text : "",
    ])
  );
  const key = computed(() => [id(), source(), listenerLanguage(), ...rows()].join("\n"));
  const wanted = computed(() =>
    lyricsTranslation() && state() === "installed" && rows().some((row) => row.trim())
  );

  effect(() => {
    if (!wanted()) return;
    // The key holds all that the request is made of. A sheet that is read again with the
    // same lines must not cancel the request and start it over.
    const asked = key();
    const from = untracked(source);
    const to = untracked(listenerLanguage);
    const all = untracked(rows);
    const known = kept.get(asked);
    let active = true;
    let running = false;
    const show = (lines: Translated[]) => found.set({ key: asked, lines });
    if (known) {
      queueMicrotask(() => active && show(known));
    } else {
      const sent = all.flatMap((row, at) => row.trim() ? [at] : []);
      running = true;
      void Translator.translate(from, to, sent.map((at) => all[at])).then((answers) => {
        running = false;
        if (answers.length !== sent.length) return;
        const flat = all.map(() => "");
        sent.forEach((at, i) => flat[at] = answers[i]);
        const lines = flat.flatMap((line, at) =>
          at % 2 ? [] : [{ line, background: flat[at + 1] }]
        );
        kept.set(asked, lines);
        if (active) show(lines);
      }, () => {
        running = false;
      });
    }
    return () => {
      active = false;
      // One song at a time: the one that was left is not worth finishing.
      if (running) void Translator.cancel();
    };
  });

  return {
    state: () => state(),
    /** One entry for each line, or null while there is none. */
    lines: computed(() => (wanted() && found()?.key === key() ? found()!.lines : null)),
  };
}
