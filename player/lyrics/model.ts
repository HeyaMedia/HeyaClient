// The lyrics of a song as the view reads them: lines, and where the server has them,
// the times of their words. Nothing here is guessed: a line without word times stays whole.
import type { components } from "../../api/openapi";
import { fromSay } from "../../i18n/say";

export interface Word {
  at_ms: number;
  end_ms: number;
  /** A syllable joins the next one; a word ends in its space. */
  text: string;
}
export interface Line {
  /** Null for plain text. */
  at_ms: number | null;
  end_ms: number | null;
  text: string;
  /** Every second singer stands on the other side. */
  second: boolean;
  words: Word[];
  /** The line in Latin letters, and in the listener's language, where there is one. */
  romanized: Romanized | null;
  translation: string;
  background: Part | null;
}
export interface Romanized {
  text: string;
  words: Word[];
}
export interface Part {
  text: string;
  words: Word[];
  romanized: Romanized | null;
  translation: string;
}
export interface Credit {
  text: string;
  url: string;
}
export interface Sheet {
  timing: "word" | "line" | "none";
  instrumental: boolean;
  lines: Line[];
  credit: Credit[];
  /** The language of the original, empty when the server is not sure. */
  language: string;
  /** Who translated the lines, for the credit beside them. */
  translatedBy: string;
  /** Whether the server can translate by itself. */
  translates: boolean;
  /** Why the server did not translate although it was asked, such as "limit". */
  untranslated: string;
  /** More is on its way: ask again. */
  pending: boolean;
  /** Where these come from, and what else the server has for the song. */
  source: { key: string; name: string } | null;
  others: components["schemas"]["LyricsOther"][];
  /** How many this account marked as wrong. */
  hidden: number;
  /** What this account adds to every time. */
  shift: number;
}

type Raw = Record<string, unknown>;
const raw = (value: unknown) => (value && typeof value === "object" ? value : {}) as Raw;
const list = (value: unknown) => (Array.isArray(value) ? value : []);
const ms = (value: unknown) => (typeof value === "number" && value >= 0 ? value : null);
const string = (value: unknown) => (typeof value === "string" ? value : "");

/** A word without an end lasts to the next word, and the last one to `until`. */
function words(value: unknown, until: number | null): Word[] {
  const found = list(value).map((item) => {
    const word = raw(item);
    return { at_ms: ms(word.at_ms), end_ms: ms(word.end_ms), text: string(word.text) };
  });
  // One word without a time, and the line is shown whole.
  if (!found.every((w) => w.at_ms !== null)) return [];
  return found.map((w, i) => ({
    at_ms: w.at_ms!,
    end_ms: w.end_ms ?? found[i + 1]?.at_ms ?? until ?? w.at_ms! + 1000,
    text: w.text,
  }));
}

function romanized(value: unknown, until: number | null): Romanized | null {
  const found = raw(value);
  const text = string(found.text);
  if (!text) return null;
  // The first part of a word can carry the reading of all of it. The empty parts after it
  // give it their time, so that it does not fill up too early.
  const kept: Word[] = [];
  for (const word of words(found.words, until)) {
    const before = kept.at(-1);
    if (word.text) kept.push(word);
    else if (before) before.end_ms = word.end_ms;
  }
  return { text, words: kept };
}

/** What a line of the credit says, in the chosen language. */
const creditText = (credit: Record<string, unknown>) =>
  fromSay(credit.say as components["schemas"]["Say"] | null | undefined, string(credit.text));

/** Reads the server's answer: a list of lines, or a sheet with its lines and credit. */
export function read(data: unknown): Sheet {
  const whole = raw(data);
  const given = list(Array.isArray(data) ? data : whole.lines).map(raw);
  const lines = given.map((line, index): Line => {
    const back = raw(line.background);
    const until = ms(line.end_ms) ?? ms(given[index + 1]?.at_ms);
    return {
      at_ms: ms(line.at_ms),
      end_ms: ms(line.end_ms),
      text: string(line.text),
      second: typeof line.singer === "number" && line.singer % 2 === 0,
      words: words(line.words, until),
      romanized: romanized(line.romanized, until),
      translation: string(line.translation),
      background: back.text
        ? {
          text: string(back.text),
          words: words(back.words, until),
          romanized: romanized(back.romanized, until),
          translation: string(back.translation),
        }
        : null,
    };
  });
  const timed = lines.length > 0 && lines.every((line) => line.at_ms !== null);
  return {
    timing: !timed ? "none" : lines.some((line) => line.words.length) ? "word" : "line",
    instrumental: whole.timing === "instrumental",
    lines: timed ? lines : lines.map((line) => ({ ...line, at_ms: null, words: [] })),
    credit: list(whole.credit).map((item) => ({
      text: creditText(raw(item)),
      url: /^https?:\/\//.test(string(raw(item).url)) ? string(raw(item).url) : "",
    })).filter((c) => c.text),
    language: string(whole.language),
    translatedBy: string(raw(whole.translation).name),
    translates: list(whole.translators).length > 0,
    untranslated: string(whole.untranslated),
    pending: whole.pending === true,
    source: whole.source ? raw(whole.source) as Sheet["source"] : null,
    others: list(whole.others) as Sheet["others"],
    hidden: typeof whole.hidden === "number" ? whole.hidden : 0,
    shift: typeof whole.shift_ms === "number" ? whole.shift_ms : 0,
  };
}

/** The last line that has started at `time`, or -1. */
export function lineAt(lines: Line[], time: number) {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (lines[mid].at_ms! <= time) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

// Scripts that are written without spaces, so a line may break after any of their words.
const unspaced = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u0e00-\u0e7f]$/;

/** The words that stay together when a line wraps: the syllables of one word. */
export function units(all: Word[]) {
  const found: { words: Word[]; space: boolean }[] = [];
  let open: Word[] = [];
  for (const word of all) {
    open.push(word);
    const space = /\s$/.test(word.text);
    if (space || unspaced.test(word.text)) {
      found.push({ words: open, space });
      open = [];
    }
  }
  if (open.length) found.push({ words: open, space: false });
  return found;
}

/** Whether a line reads from the right, by its first letter. */
export function rightToLeft(text: string) {
  const first = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]|\p{L}/u.exec(text)?.[0];
  return !!first && /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(first);
}
