// Which language lyrics are in, and which one the listener reads.
import { locale } from "nsh";
import type { Sheet } from "./model";

/** The client's language, which a translation is made into. */
export const listenerLanguage = () => locale().split(/[-_]/)[0].toLowerCase() || "en";

const names: Record<string, string> = { ja: "Japanese", ko: "Korean" };
export const languageName = (code: string) => names[code] ?? "the language";

/** The server's word for the language, or the script's where that says it by itself. */
export function originalLanguage(sheet: Sheet) {
  if (sheet.language) return sheet.language;
  if (sheet.lines.some((line) => /[\u3040-\u30ff]/.test(line.text))) return "ja";
  return sheet.lines.some((line) => /[\uac00-\ud7af]/.test(line.text)) ? "ko" : "";
}
