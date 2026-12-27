# Translations

This guide explains how to write a text in the client, and how to improve or add a language.

The English text stays in the code. It is the key in `i18n/texts/<language>.json`.
A text without a translation shows in English.

## Write a text

Import from `i18n`. Wrap each text that a person can see or hear, also `accessibilityLabel`.

| Case | Code |
| --- | --- |
| A text | `t("Play")` |
| With a value | `t("Play {title}", { title })` |
| With a number | `plural(n, "{n} song", "{n} songs")` |
| A word with two meanings | `tx("a verb", "Open")` |
| Another element inside | `<Text>{parts("Read {link} first.", { link: () => <Link /> })}</Text>` |
| A table that is read once at start | `later("Matched")` in the table, `said(table[key])` where it shows |
| A number alone | `number(1234.5)` |
| A heading in capitals | `capitals(t("Devices"))` |
| A name in the middle of a sentence | `inside(title)` in place of `title.toLowerCase()` |

- Write the whole sentence. Do not join pieces with `+`. Other languages have another word order.
- Do not wrap names: Heya, Plex, Jellyfin, Trickplay, NFO, codecs, titles, people. Do not wrap log lines.
- Keep routes, stored values and test IDs in English.
- Read a text while the page draws. A constant at the top of a module keeps the first language.
- A text outside the pages, such as the menu bar, reads `shownLanguage()` to follow a switch.
- Help the translator with a comment on the line above: `// Translators: {what} names a page.`

`scripts/texts check` names texts without `t()`, and translations with wrong places or plural forms.
GitHub runs it on each push to `main`. If a string is a name or a key, run `scripts/texts accept FILE`.
`i18n/untranslated.json` holds these strings, and the files that are not wrapped yet.

To see forgotten texts and narrow places, set `heya.language` to `pseudo` in the storage of a test.

## Improve a language

All translations were made by a machine. The line `"$made": "machine"` says so. Corrections are welcome.

1. Open `i18n/texts/<language>.json`. The English text stands on the left.
2. Read `i18n/texts/<language>.md`. It holds the tone and the fixed words.
3. Change the text on the right. Keep the names in braces, such as `{title}`.
4. Run `scripts/texts check <language>`. It needs Deno.
5. Open a pull request with this one file.

## Rules for a translation

- Write like a friendly person: short, clear and informal. Use the words that Plex, Jellyfin, Netflix or Spotify use.
- Keep buttons and menu items as short as the English text. They have little room.
- Keep the names in braces, and their number. Their order can change.
- The part after ` @ ` is a hint. Do not translate it.
- A plural text is an object with the forms of the sheet: `{ "one": "…", "other": "…" }`.
- Keep `{n}` in the form `one` when that form also counts other numbers, as in Russian (21) or French (0).
- A word in braces can be a name or another translated text. Write the sentence so that the word stands alone.
  For example, German says `Konnte nicht geladen werden: {what}`, not `{what} konnte nicht geladen werden`.
- Keep spaces and line breaks at the ends. Keep names of products, codecs, services and keys.
- A text with the hint `other words people search for` lists words that somebody types in the search.
  Give the words of the language, not a word for word translation.
- Use the quotation marks, dashes and spaces of the language.

## Add a language

1. Add its name, plural rule and number marks to `i18n/rules.ts`.
2. Add its file to the list in `i18n/index.ts`.
3. Create `i18n/texts/<language>.json` with `{}`, and `<language>.md` with the tone and the fixed words.
4. Run `scripts/texts sheet <language> --count=400`. It prints texts with their place, hint and plural forms.
5. Write the translations as JSON into a small file. Run `scripts/texts add <language> FILE`.
6. Repeat both steps until no text is missing. Run `scripts/texts tidy <language>`.
7. Let a second person, or a second model, read all texts: `scripts/texts sheet <language> --all`.

## Names of countries

Keys such as `DE @ country` hold the names of countries. They come from
[Unicode CLDR](https://cldr.unicode.org) 49, under the Unicode License v3.
Unpack the npm package `cldr-localenames-full`, then run `scripts/texts countries FOLDER <language>`.

## When an English text changes

`scripts/texts check` calls a slightly changed text `changed` and shows its old translation.
`scripts/texts tidy` moves the old translation to the new text. Check that it still fits.
