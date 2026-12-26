// How each language counts, writes numbers and orders a date.
//
// Taken from Unicode CLDR 49 (https://cldr.unicode.org), Copyright © 1991-2026 Unicode, Inc.,
// under the Unicode License v3 (https://www.unicode.org/license.txt). The runtime has no plural
// rules, and no number or date data for seven of these languages, so all of them come from here.
// scripts/texts compares this table with CLDR.

export type PluralForm = "one" | "few" | "many" | "other";

export interface Rules {
  /** The language in its own words, for the list to choose from. */
  name: string;
  /** What a system calls this language: the starts of its language tags. */
  tags: string[];
  /** The plural forms a text needs. */
  forms: PluralForm[];
  plural: (n: number) => PluralForm;
  /** Between thousands, and before a fraction. */
  group: string;
  decimal: string;
  /** The first number that gets a mark between thousands. */
  groupFrom: number;
}

const whole = Number.isInteger;
const space = "\u00a0";

const always = { forms: ["other"], plural: () => "other" } satisfies Partial<Rules>;
const single = {
  forms: ["one", "other"],
  plural: (n: number) => n === 1 ? "one" : "other",
} satisfies Partial<Rules>;
/** "One" covers everything below two: 0 titre, 1,5 titre. */
const belowTwo = {
  forms: ["one", "other"],
  plural: (n: number) => n >= 0 && n < 2 ? "one" : "other",
} satisfies Partial<Rules>;
const eastSlavic = {
  forms: ["one", "few", "many", "other"],
  plural: (n: number) => {
    if (!whole(n)) return "other";
    const ten = n % 10;
    const hundred = n % 100;
    if (ten === 1 && hundred !== 11) return "one";
    return ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? "few" : "many";
  },
} satisfies Partial<Rules>;

const dots = { group: ".", decimal: ",", groupFrom: 1000 };
const spaces = { group: space, decimal: ",", groupFrom: 1000 };
const commas = { group: ",", decimal: ".", groupFrom: 1000 };

export const english: Rules = { name: "English", tags: ["en"], ...single, ...commas };

/** The languages Heya has texts for, besides English. */
export const languages = {
  cs: {
    name: "Čeština",
    tags: ["cs"],
    forms: ["one", "few", "many", "other"],
    plural: (n) => !whole(n) ? "many" : n === 1 ? "one" : n >= 2 && n <= 4 ? "few" : "other",
    ...spaces,
  },
  da: {
    name: "Dansk",
    tags: ["da"],
    forms: ["one", "other"],
    plural: (n) => n === 1 || (!whole(n) && n > 0 && n < 2) ? "one" : "other",
    ...dots,
  },
  de: { name: "Deutsch", tags: ["de"], ...single, ...dots },
  el: { name: "Ελληνικά", tags: ["el"], ...single, ...dots },
  es: { name: "Español", tags: ["es"], ...single, ...dots, groupFrom: 10000 },
  fi: { name: "Suomi", tags: ["fi"], ...single, ...spaces },
  fr: { name: "Français", tags: ["fr"], ...belowTwo, ...spaces, group: "\u202f" },
  hu: { name: "Magyar", tags: ["hu"], ...single, ...spaces, groupFrom: 10000 },
  it: { name: "Italiano", tags: ["it"], ...single, ...dots, groupFrom: 10000 },
  ja: { name: "日本語", tags: ["ja"], ...always, ...commas },
  ko: { name: "한국어", tags: ["ko"], ...always, ...commas },
  nb: { name: "Norsk bokmål", tags: ["nb", "no", "nn"], ...single, ...spaces },
  nl: { name: "Nederlands", tags: ["nl"], ...single, ...dots },
  pl: {
    name: "Polski",
    tags: ["pl"],
    forms: ["one", "few", "many", "other"],
    plural: (n) => {
      if (!whole(n)) return "other";
      if (n === 1) return "one";
      return eastSlavic.plural(n) === "few" ? "few" : "many";
    },
    ...spaces,
    groupFrom: 10000,
  },
  "pt-BR": { name: "Português (Brasil)", tags: ["pt"], ...belowTwo, ...dots },
  ru: { name: "Русский", tags: ["ru"], ...eastSlavic, ...spaces },
  sv: { name: "Svenska", tags: ["sv"], ...single, ...spaces },
  tr: { name: "Türkçe", tags: ["tr"], ...single, ...dots },
  uk: { name: "Українська", tags: ["uk"], ...eastSlavic, ...spaces },
  "zh-Hans": { name: "简体中文", tags: ["zh"], ...always, ...commas },
  "zh-Hant": {
    name: "繁體中文",
    tags: ["zh-Hant", "zh-TW", "zh-HK", "zh-MO"],
    ...always,
    ...commas,
  },
} satisfies Record<string, Rules>;

export type Language = keyof typeof languages;
export const isLanguage = (code: unknown): code is Language =>
  typeof code === "string" && Object.hasOwn(languages, code);

/** The first of the system's languages that Heya has, or English. */
export function bestLanguage(wanted: readonly string[]): Language | "en" {
  for (const tag of wanted) {
    const like = (start: string) => (tag + "-").toLowerCase().startsWith(start.toLowerCase() + "-");
    if (like("en")) return "en";
    // "zh-Hant-TW" fits both Chinese scripts; the longer start is the closer one.
    const [best] = (Object.keys(languages) as Language[])
      .map((code) => ({ code, fit: languages[code].tags.filter(like).map((s) => s.length) }))
      .filter(({ fit }) => fit.length)
      .sort((a, b) => Math.max(...b.fit) - Math.max(...a.fit));
    if (best) return best.code;
  }
  return "en";
}
