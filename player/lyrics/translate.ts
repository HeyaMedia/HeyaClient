// Translation by macOS on this machine, for lines that come without one. The text goes to
// nobody: it is never sent to a server, and the result is kept only while the app runs.
import { Translator } from "heya-native";
import { batch, computed, effect, lifecycle, locale, openUrl, signal, untracked } from "nsh";
import { t } from "../../i18n";
import { notify } from "../../components/Toast";
import { lyricsTranslation } from "../../store";
import type { Sheet } from "./model";

import { languageName, listenerLanguage, originalLanguage, variants } from "./language";

/** System Settings at Language & Region, where Translation Languages is. */
const settings = "x-apple.systempreferences:com.apple.Localization-Settings.extension";
/** How often a missing language is looked for while the lyrics are on the screen. */
const lookAgain = 10_000;

async function openSettings(language: string) {
  const name = languageName(language);
  if (await openUrl(settings).then((r) => r.opened, () => false)) {
    notify(t("Choose Translation Languages, then download {name}.", { name }));
  } else {
    notify(
      t(
        "Open System Settings > General > Language & Region > Translation Languages, then download {name}.",
        { name },
      ),
      { tone: "poor" },
    );
  }
}

/** "installed": it can be done now. "download": the system needs the language first. */
export type LocalState = "none" | "installed" | "download";
export interface Translated {
  line: string;
  background: string;
}

/** What macOS can do between two languages, and the variants that it has installed. */
async function available(source: string, target: string, full: string) {
  let state: LocalState = "none";
  for (const from of variants(source)) {
    for (const to of variants(target, full)) {
      const answer = await Translator.status(from, to).catch(() => "");
      if (answer === "installed") return { state: "installed" as const, from, to };
      if (answer === "supported") state = "download";
    }
  }
  return { state, from: source, to: target };
}

/** By song, language and text, for as long as the app runs. */
const kept = new Map<string, Translated[]>();

export function localTranslation(id: () => string, sheet: () => Sheet) {
  const state = signal<LocalState>("none");
  const found = signal<{ key: string; lines: Translated[] } | null>(null);
  const source = computed(() => originalLanguage(sheet()));
  /** The installed variants, by the names that macOS knows them by. */
  const pair = signal({ from: "", to: "" }, {
    equals: (a, b) => a.from === b.from && a.to === b.to,
  });
  const asks = signal(0);
  const check = () => asks.update((n) => n + 1);

  effect(() => {
    const from = source();
    const to = listenerLanguage();
    // The language may have been downloaded while the app was in the background.
    lifecycle();
    asks();
    let active = true;
    const full = locale();
    if (!from || from === to) queueMicrotask(() => active && state.set("none"));
    else {
      void available(from, to, full).then((found) => {
        if (!active) return;
        batch(() => {
          pair.set({ from: found.from, to: found.to });
          state.set(found.state);
        });
      });
    }
    return () => {
      active = false;
    };
  });

  // The system tells nobody when a download ends.
  effect(() => {
    if (state() !== "download" || lifecycle() === "background") return;
    const timer = setInterval(check, lookAgain);
    return () => clearInterval(timer);
  });

  /** The rows to translate: each line and its background voices, where no person did it. */
  const rows = computed(() =>
    sheet().lines.flatMap((line) => [
      line.translation ? "" : line.text,
      line.background && !line.background.translation ? line.background.text : "",
    ])
  );
  const key = computed(() => [id(), pair().from, pair().to, ...rows()].join("\n"));
  const wanted = computed(() =>
    lyricsTranslation() && state() === "installed" && rows().some((row) => row.trim()) &&
    // The server goes first: it may have a person's translation or a better service.
    !(sheet().pending && sheet().translates) && sheet().untranslated !== "same_language"
  );

  effect(() => {
    if (!wanted()) return;
    // The key holds all that the request is made of. A sheet that is read again with the
    // same lines must not cancel the request and start it over.
    const asked = key();
    const { from, to } = untracked(pair);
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
    check,
    download: () => void openSettings(untracked(source)),
    /** One entry for each line, or null while there is none. */
    lines: computed(() => (wanted() && found()?.key === key() ? found()!.lines : null)),
  };
}
