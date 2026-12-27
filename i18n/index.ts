// The words of the client in the language someone chose.
//
// The English text stays in the code and is the key in i18n/texts/<language>.json. A text without
// a translation shows in English. See docs/translations.md.
import { batch, locale, localeSettings, signal, untracked } from "nsh";
import { setLocale } from "nsh/i18n";
import {
  bestLanguage,
  english,
  isLanguage,
  type Language,
  languages,
  type PluralForm,
  type Rules,
} from "./rules";
import cs from "./texts/cs.json?url";
import da from "./texts/da.json?url";
import de from "./texts/de.json?url";
import el from "./texts/el.json?url";
import es from "./texts/es.json?url";
import fi from "./texts/fi.json?url";
import fr from "./texts/fr.json?url";
import hu from "./texts/hu.json?url";
import it from "./texts/it.json?url";
import ja from "./texts/ja.json?url";
import ko from "./texts/ko.json?url";
import nb from "./texts/nb.json?url";
import nl from "./texts/nl.json?url";
import pl from "./texts/pl.json?url";
import ptBR from "./texts/pt-BR.json?url";
import ru from "./texts/ru.json?url";
import sv from "./texts/sv.json?url";
import tr from "./texts/tr.json?url";
import uk from "./texts/uk.json?url";
import zhHans from "./texts/zh-Hans.json?url";
import zhHant from "./texts/zh-Hant.json?url";

export { type Language, languages } from "./rules";

export type Dictionary = Record<string, string | Partial<Record<PluralForm, string>>>;
/** "pseudo" is a stretched English that shows forgotten texts and narrow places. */
export type Shown = Language | "en" | "pseudo";

/** The names in braces of a text: "Play {title}" needs a `title`. */
type Names<S extends string> = S extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Names<Rest>
  : never;
export type Values = Record<string, string | number>;
type Arguments<Name extends string, V> = [Name] extends [never] ? [] : [values: Record<Name, V>];

/** The language on the screen. Texts outside the pages, such as the menu bar, read it to follow. */
export const shownLanguage = signal<Shown>("en");

// Plain variables: the pages are drawn again after a switch, so a text costs one lookup and no
// subscription, also in a list of a thousand songs.
let words: Dictionary = {};
let rules: Rules = english;
let pseudo = false;
let shown: Shown = "en";

const fill = (text: string, values?: Values) =>
  values
    ? text.replace(
      /\{(\w+)\}/g,
      (place, name: string) => name in values ? String(values[name]) : place,
    )
    : text;

const accents: Record<string, string> = {
  a: "á",
  c: "č",
  e: "é",
  i: "í",
  n: "ñ",
  o: "ö",
  s: "š",
  t: "ť",
  u: "ü",
  y: "ý",
};
/** "[!!! Ťéxť ~~ !!!]", 40% longer. Places for values stay as they are. */
function stretch(text: string) {
  const strange = text.replace(/\{\w+\}|[aceinostuy]/g, (part) => accents[part] ?? part);
  return "[!!! " + strange + " " + "~".repeat(Math.ceil(text.length * 0.4)) + " !!!]";
}

function find(key: string, text: string) {
  if (pseudo) return stretch(text);
  const own = words[key];
  return typeof own === "string" && own ? own : text;
}

/** The text in the chosen language, with `values` in its places: `t("Play {title}", { title })`. */
export function t<const S extends string>(
  text: S,
  ...[values]: Arguments<Names<S>, string | number>
): string {
  return fill(find(text, text), values);
}

/**
 * `t` for a word with more than one meaning. `hint` tells the translator which one it is and
 * never shows: `tx("a day of the week", "Sun")`.
 */
export function tx<const S extends string>(
  hint: string,
  text: S,
  ...[values]: Arguments<Names<S>, string | number>
): string {
  return fill(find(text + " @ " + hint, text), values);
}

/**
 * A text with a number: `plural(songs, "{n} song", "{n} songs")`. `{n}` is the number with the
 * marks of the language, or the short form of a pair: `plural([votes, count(votes)], …)`. Other
 * places take their value from `values`.
 */
export function plural<const One extends string, const Many extends string>(
  amount: number | readonly [n: number, shown: string],
  one: One,
  many: Many,
  ...[values]: Arguments<Exclude<Names<One | Many>, "n">, string | number>
): string {
  const [n, shown] = typeof amount === "number" ? [amount, number(amount)] : amount;
  const all = { n: shown, ...values as Values | undefined };
  if (pseudo) return fill(stretch(n === 1 ? one : many), all);
  const own = words[one + " | " + many];
  const form = own && typeof own === "object" ? own[rules.plural(n)] ?? own.other : undefined;
  return fill(form || (n === 1 ? one : many), all);
}

/**
 * A text with other elements inside, for the children of a Text:
 * `parts("Read {link} first.", { link: () => <Link /> })`.
 */
export function parts<const S extends string, Element>(
  text: S,
  values: Record<Names<S>, string | number | (() => Element)>,
): (string | Element)[] {
  return find(text, text).split(/(\{\w+\})/).filter(Boolean).map((part) => {
    const value = (values as Record<string, string | number | (() => Element)>)[part.slice(1, -1)];
    if (part[0] !== "{" || value === undefined) return part;
    return typeof value === "function" ? value() : String(value);
  });
}

/**
 * Marks a text in a table that is read once at start. It comes back unchanged in English;
 * `said` translates it where it shows. Give the hint of `tx` when the word needs one.
 */
export const later = <const S extends string>(text: S, hint?: string): S =>
  (hint ? text + " @ " + hint : text) as S;

/** A text that `later` marked, in English and without its hint: for test IDs and comparisons. */
export const plain = (text: string) => text.split(" @ ")[0]!;

/** A text that `later` marked, in the chosen language. Nothing stays nothing. */
export function said(text: string, values?: Values): string;
export function said(text: string | undefined, values?: Values): string | undefined;
export function said(text: string | undefined, values?: Values) {
  return text && fill(find(text, plain(text)), values);
}

/** A country in the chosen language, by its code such as "DE". `name` is its English name. */
export const country = (code: string, name: string) => find(code + " @ country", name);

/** 1234.5 as "1,234.5", "1.234,5" or "1 234,5". */
export function number(n: number, digits?: number) {
  if (!Number.isFinite(n)) return String(n);
  const [whole, rest] = (digits === undefined ? String(Math.abs(n)) : Math.abs(n).toFixed(digits))
    .split(".");
  if (whole!.includes("e")) return String(n);
  const marked = Math.abs(n) >= rules.groupFrom
    ? whole!.replace(/\B(?=(\d{3})+(?!\d))/g, rules.group)
    : whole;
  return (n < 0 ? "-" : "") + marked + (rest ? rules.decimal + rest : "");
}

/** The comma between parts that stand for themselves, and the mark that ends them. */
export const comma = () => shown === "ja" ? "、" : shown.startsWith("zh") ? "，" : ", ";
export const ended = (text: string) => text + (/^(ja|zh)/.test(shown) ? "。" : ".");

/** Parts that stand for themselves, such as "2 running, 1 paused"; empty ones fall out. */
export const listed = (...texts: (string | undefined | false)[]) =>
  texts.filter(Boolean).join(comma());

/** Several whole sentences in a row; empty ones fall out. Chinese and Japanese have no space here. */
export const sentences = (...texts: (string | undefined)[]) =>
  texts.filter(Boolean).join(/^(ja|zh)/.test(shown) ? "" : " ");

/** Capitals for a heading. Turkish has its own capital i, and Greek capitals have no accents. */
export function capitals(text: string) {
  if (rules === languages.tr) text = text.replace(/i/g, "İ").replace(/ı/g, "I");
  if (rules === languages.el) {
    text = text.normalize("NFD").replace(/\u0301/g, "").normalize("NFC");
  }
  return text.toUpperCase();
}

/** A name in the middle of a sentence: English writes it small, German for one does not. */
export const inside = (text: string) => rules === english ? text.toLowerCase() : text;

// Files beside the program. Only the chosen one is read, so the others cost nothing at start.
const files: Record<Language, string> = {
  cs,
  da,
  de,
  el,
  es,
  fi,
  fr,
  hu,
  it,
  ja,
  ko,
  nb,
  nl,
  pl,
  "pt-BR": ptBR,
  ru,
  sv,
  tr,
  uk,
  "zh-Hans": zhHans,
  "zh-Hant": zhHant,
};

let asked = 0;
/** The system's own languages, kept while a chosen language is set over them. */
let covered: { tag: string; languages: readonly string[] } | undefined;
/** The system's language tag, such as "en-DK". A chosen language does not move the device. */
export const systemTag = () => {
  shownLanguage();
  const now = locale();
  return covered?.tag ?? now;
};
/**
 * Shows the client in `choice`, or in the system's language without one. The language on the
 * screen stays until the texts of the new one are there. `system` keeps the dates and the region
 * of the system although `choice` names the texts.
 */
export async function showLanguage(choice?: Shown, system = !choice) {
  const turn = ++asked;
  // The runtime reads the system again a moment later, so the kept list answers until then.
  const own = covered?.languages ?? untracked(localeSettings).languages;
  if (system && covered) {
    covered = undefined;
    setLocale(null);
  }
  const next = choice ?? bestLanguage(own);
  let loaded: Dictionary = {};
  if (isLanguage(next)) {
    try {
      loaded = await (await fetch(files[next])).json() as Dictionary;
    } catch {
      return;
    }
  }
  if (turn !== asked) return;
  words = loaded;
  rules = isLanguage(next) ? languages[next] : english;
  pseudo = next === "pseudo";
  shown = next;
  batch(() => {
    if (!system) {
      covered ??= { tag: untracked(locale), languages: untracked(localeSettings).languages };
      setLocale(pseudo ? "en" : next);
    }
    shownLanguage.set(next);
  });
}
