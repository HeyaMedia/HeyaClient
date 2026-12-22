// The audio and subtitle languages that a library or a series has for itself
// (GET /v1/languages/rules). Without one, the account's own setting applies.
import { batch, signal, untracked } from "nsh";
import { fixtures, onLibraryChange, request, type Schema, sessionVersion } from "./client";

export type LanguageRule = Schema["LanguageRule"];
export type RuleTarget = Pick<LanguageRule, "id" | "kind" | "title">;

/** The account's rules; undefined until the server answers. */
export const languageRules = signal<LanguageRule[] | undefined>(undefined);
/** The video libraries the account can open. */
export const videoLibraries = signal<Schema["Library"][]>([]);
const videoKinds = ["movies", "tv", "anime"];

export async function loadLanguageRules() {
  if (untracked(fixtures)) return;
  const session = untracked(sessionVersion);
  try {
    const [rules, libraries] = await Promise.all([
      request("GET", "/v1/languages/rules"),
      request("GET", "/v1/libraries"),
    ]);
    if (session !== untracked(sessionVersion)) return;
    batch(() => {
      languageRules.set(rules);
      videoLibraries.set(libraries.filter((l) => videoKinds.includes(l.kind)));
    });
  } catch {
    // The pages work without the rules. They are read again on the next visit.
  }
}

/** Saves one language of a library or a series. Null follows the wider setting. */
export async function setLanguageRule(
  target: RuleTarget,
  change: { audio?: string | null; subtitles?: string | null },
) {
  const before = untracked(languageRules) ?? [];
  const old = before.find((r) => r.id === target.id);
  const next = { audio: old?.audio ?? null, subtitles: old?.subtitles ?? null, ...change };
  const others = before.filter((r) => r.id !== target.id);
  languageRules.set(
    next.audio || next.subtitles
      ? [...others, { id: target.id, kind: target.kind, title: target.title, ...next }]
      : others,
  );
  try {
    await request("PUT", "/v1/languages/rules/{id}", { path: { id: target.id }, body: next });
  } catch (e) {
    languageRules.set(before);
    throw e;
  }
}

onLibraryChange(() => {
  batch(() => {
    languageRules.set(undefined);
    videoLibraries.set([]);
  });
});
