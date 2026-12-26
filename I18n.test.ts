// The words of the client: places, plural forms, numbers, and a language without a text.
import { expect, test } from "nsh/test";
import {
  capitals,
  country,
  later,
  number,
  parts,
  plural,
  said,
  showLanguage,
  systemTag,
  t,
  tx,
} from "./i18n";
import { bestLanguage, languages } from "./i18n/rules";
import { fromServer, rowTitle } from "./i18n/server";

test("English is the text in the code", () => {
  expect(t("Play {title}", { title: "One {n}" })).toBe("Play One {n}");
  expect(tx("a verb", "Open")).toBe("Open");
  expect(said(later("Open", "a verb"))).toBe("Open");
  expect(plural(1, "{n} song", "{n} songs")).toBe("1 song");
  expect(plural(1234, "{n} song in {place}", "{n} songs in {place}", { place: "A" }))
    .toBe("1,234 songs in A");
  expect(parts("Read {link} first.", { link: () => 7 })).toEqual(["Read ", 7, " first."]);
});

test("each language counts in its own way", () => {
  const forms = (code: keyof typeof languages) =>
    [0, 1, 2, 5, 11, 21, 22, 1.5].map((n) => languages[code].plural(n)).join(" ");
  expect(forms("de")).toBe("other one other other other other other other");
  expect(forms("fr")).toBe("one one other other other other other one");
  expect(forms("pl")).toBe("many one few many many many few other");
  expect(forms("ru")).toBe("many one few many many one few other");
  expect(forms("cs")).toBe("other one few other other other other many");
  expect(forms("ja")).toBe("other other other other other other other other");
});

test("the system's languages lead to the nearest one", () => {
  expect(bestLanguage(["de-CH", "en-US"])).toBe("de");
  expect(bestLanguage(["is-IS", "no-NO"])).toBe("nb");
  expect(bestLanguage(["zh-Hant-TW"])).toBe("zh-Hant");
  expect(bestLanguage(["zh-TW"])).toBe("zh-Hant");
  expect(bestLanguage(["zh-Hans-CN"])).toBe("zh-Hans");
  expect(bestLanguage(["en-DK", "da-DK"])).toBe("en");
  expect(bestLanguage(["fil-PH"])).toBe("en");
});

test("numbers and capitals follow the language, and a missing text is English", async () => {
  expect(number(1234567.5)).toBe("1,234,567.5");
  await showLanguage("de");
  expect(number(1234567.5)).toBe("1.234.567,5");
  expect(t("No such text in any file")).toBe("No such text in any file");
  await showLanguage("es");
  expect([number(1234), number(12345)]).toEqual(["1234", "12.345"]);
  await showLanguage("tr");
  expect(capitals("sinema")).toBe("SİNEMA");
  await showLanguage("pseudo");
  expect(t("Play {title}", { title: "X" })).toBe("[!!! Pláý X ~~~~~ !!!]");
  await showLanguage("en");
  expect(number(1234)).toBe("1,234");
});

test("fixed labels of the server are translated, and names stay as they are", async () => {
  expect(fromServer("Top rated")).toBe("Top rated");
  expect(rowTitle({
    title: "Most played in May",
    title_say: { code: "most_played_in_month", values: { month: 5, year: 2025 } },
  })).toBe("Most played in May");
  await showLanguage("pseudo");
  expect(fromServer("Top rated")).toBe("[!!! Töp ráťéd ~~~~ !!!]");
  expect(fromServer("Season 12")?.includes("12")).toBe(true);
  expect(fromServer("The year is 1999, not 2001.")?.startsWith("[!!!")).toBe(true);
  expect(fromServer("Season of the Witch")).toBe("Season of the Witch");
  expect(
    rowTitle({ title: "Road trip", title_say: { code: "name", values: { name: "Road trip" } } }),
  )
    .toBe("Road trip");
  await showLanguage("en");
});

test("countries have the names of the language, and the device keeps its region", async () => {
  const home = systemTag();
  expect(country("DE", "Germany")).toBe("Germany");
  await showLanguage("da");
  expect([country("DE", "Germany"), country("XX", "Nowhere")]).toEqual(["Tyskland", "Nowhere"]);
  expect(systemTag()).toBe(home);
  await showLanguage("ja");
  expect(systemTag()).toBe(home);
  await showLanguage("en", true);
  expect(country("DE", "Germany")).toBe("Germany");
  await showLanguage("ja");
  // The device speaks English, although Japanese was on the screen a moment ago.
  await showLanguage();
  expect(country("DE", "Germany")).toBe("Germany");
  await new Promise((done) => setTimeout(done, 50));
  expect(systemTag()).toBe(home);
});
