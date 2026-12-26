// Which language lyrics are in, and which one the listener reads.
import { locale } from "nsh";
import { later, said, t } from "../../i18n";
import type { Sheet } from "./model";

/** The client's language, which a translation is made into. */
export const listenerLanguage = () => locale().split(/[-_]/)[0].toLowerCase() || "en";

// macOS downloads one variant of these languages, and says "not installed" to every other name.
const regions: Record<string, string[]> = {
  en: ["en-GB", "en-US"],
  pt: ["pt-BR", "pt-PT"],
  zh: ["zh-Hans", "zh-Hant"],
};
/** The names to ask macOS for a language by, the likeliest first. */
export const variants = (language: string, full?: string) => [
  ...new Set([
    ...(full ? [full.replaceAll("_", "-")] : []),
    ...(regions[language] ?? []),
    language,
  ]),
];

const names: Record<string, string> = { ja: later("Japanese"), ko: later("Korean") };
export const languageName = (code: string) => said(names[code]) ?? t("the language");

/** The server's word for the language, or the script's where that says it by itself. */
export function originalLanguage(sheet: Sheet) {
  if (sheet.language) return sheet.language;
  if (sheet.lines.some((line) => /[\u3040-\u30ff]/.test(line.text))) return "ja";
  return sheet.lines.some((line) => /[\uac00-\ud7af]/.test(line.text)) ? "ko" : "";
}
