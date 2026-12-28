// The biography of an artist in the language on the screen, where the page's own is in another.
import { computed, effect, signal, untracked } from "nsh";
import { shownLanguage } from "../i18n";
import type { Artist, TextSource } from "../model";
import { request, sessionVersion } from "./client";
import { readPending } from "./pending";

type Biography = {
  state: string;
  /** None when somebody wrote the page's text, or nobody has one in this language. */
  text?: string | null;
  language?: string | null;
  source?: TextSource | null;
};
// The generated types do not know this route yet.
const ask = request as unknown as (
  method: "GET",
  route: string,
  options: { path: { id: string }; query: { language: string } },
) => Promise<Biography>;

/** "da" of "da-DK". Both names of Norwegian Bokmål count as one language. */
const base = (tag: string) => {
  const first = tag.toLowerCase().split("-")[0];
  return first === "no" ? "nb" : first;
};

/** The text to show and where it comes from: the page's own until a better one is there. */
export function useBiography(artist: () => Artist) {
  const found = signal<{ key: string; text: string; source?: TextSource } | null>(null);
  const language = computed(() => shownLanguage() === "pseudo" ? "en" : shownLanguage());
  const wanted = computed(() => {
    const own = artist().textLanguage;
    return own && base(own) !== base(language()) ? artist().id + " " + language() : "";
  });
  effect(() => {
    const key = wanted();
    if (!key) return;
    const [id, tag] = key.split(" ");
    const version = untracked(sessionVersion);
    // The page keeps its own text when this fails.
    return readPending(
      () =>
        ask("GET", "/v1/music/artists/{id}/biography", { path: { id }, query: { language: tag } }),
      (next) => {
        if (!next.text || version !== untracked(sessionVersion)) return;
        found.set({ key, text: next.text, source: next.source ?? undefined });
      },
    );
  });
  const better = () => found()?.key === wanted() ? found() : null;
  return {
    text: computed(() => better()?.text ?? artist().summary),
    source: computed(() => better() ? better()!.source : artist().textSource),
  };
}
