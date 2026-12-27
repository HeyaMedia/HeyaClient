// The lyrics view with invented lyrics, moved by the player's clock.
import { expect, open, test } from "nsh/test";
import { japaneseSheet, lineSheet, plainSheet, wordSheet } from "../fixtures/lyrics";
import { origin, signedInStorage } from "../fixtures/server";
import { read } from "./lyrics/model";

const song = origin + "/v1/items/song/lyrics";
/** The sheet under every address that the switches and the chooser ask for. */
const serve = (sheet: object) =>
  Object.fromEntries(
    ["", "?others=true", "?romanize=true", "?translate=en", "?romanize=true&translate=en"].map(
      (query) => ["GET " + song + "/sheet" + query, () => ({ body: sheet })],
    ),
  );

async function view(
  sheet: object | (() => object),
  width = 900,
  modules = {},
  network = {},
  stored = {},
) {
  const app = await open("../tests/support/LyricsApp.tsx", {
    width,
    height: 700,
    platform: "macos",
    storage: { ...signedInStorage, ...stored },
    modules,
    network: { ...serve(sheet), ...network },
  });
  await app.waitFor("id:at-0");
  return app;
}
const selected = (app: Awaited<ReturnType<typeof view>>, line: number) =>
  app.accessibility("id:lyric-" + line)?.selected === true;

test("the line that is sung is marked, and a second singer's words stay whole", async () => {
  const app = await view(wordSheet);
  await app.waitFor("id:lyric-0");
  await app.press("id:at-2");
  expect(selected(app, 0)).toBe(true);
  await app.press("id:at-5");
  expect(selected(app, 1)).toBe(true);
  expect(selected(app, 0)).toBe(false);
  expect(app.texts()).toContain("(for you)");
  // The sung words have a second layer that fills them.
  expect(app.texts().filter((t) => t === "fold").length).toBe(2);
  expect(app.texts()).toContain("♪");
});

test("scrolling stops the following until Follow", async () => {
  const app = await view(wordSheet);
  await app.press("id:at-12");
  expect(app.shows("id:lyrics-follow")).toBe(false);
  // Only the headless harness turns a wheel.
  if (await app.wheel("id:lyric-3", { y: 200 }).then(() => false, () => true)) return;
  await app.waitFor("id:lyrics-follow");
  await app.press("id:lyrics-follow");
  expect(app.shows("id:lyrics-follow")).toBe(false);
});

/** Takes the choices and notes them. */
function choices(sheet: object) {
  const sent: unknown[] = [];
  return {
    sent,
    network: {
      ["PUT " + song + "/choice"]: (request: { body?: string | null }) => {
        sent.push(JSON.parse(request.body!));
        return { body: sheet };
      },
    },
  };
}

test("the offset moves in tenths, shifts which line is sung and is kept on the server", async () => {
  const kept = choices(lineSheet);
  const app = await view(lineSheet, 900, {}, kept.network);
  await app.press("id:at-2");
  expect(selected(app, 0)).toBe(true);
  // Line timing has no second layer: nothing pretends to be timed by words.
  expect(app.texts().filter((t) => t === "Paper boats on a kitchen floor").length).toBe(1);
  await app.press("id:lyrics-later");
  await app.press("id:lyrics-later");
  expect(app.texts()).toContain("+0.2 s");
  await app.wait(900);
  // One write for the row of presses.
  expect(kept.sent).toEqual([{ shift_ms: 200 }]);
  await app.press("text:Reset");
  expect(app.texts()).toContain("IN SYNC");
  await app.wait(900);
  expect(kept.sent[1]).toEqual({ shift_ms: 0 });
});

test("Romaji and translation are off until chosen in the lyrics menu", async () => {
  const app = await view(japaneseSheet);
  await app.press("id:at-2");
  expect(app.texts()).not.toContain("kami no");
  expect(app.texts()).not.toContain("Setting a paper boat afloat");
  await app.press("id:lyrics-options");
  await app.press("text:Romaji");
  // Romaji is the line that fills, with the original above it.
  expect(app.texts().filter((t) => t === "kami no").length).toBe(2);
  expect(app.texts()).toContain("紙の舟を浮かべて");
  await app.press("id:lyrics-options");
  await app.press("text:Translation");
  expect(app.texts()).toContain("Setting a paper boat afloat");
  expect(app.texts()).toContain("Translated by Sample translator");
});

test("a song in another script gets no Romaji and no translation without a language", async () => {
  const app = await view(wordSheet);
  await app.waitFor("id:lyric-0");
  await app.press("id:lyrics-options");
  expect(app.shows("text:Romaji")).toBe(false);
  expect(app.shows("text:Translation")).toBe(false);
  expect(app.shows("text:Other lyrics…")).toBe(true);
});

/** Japanese lyrics that came without a translation. */
const untranslated = {
  ...japaneseSheet,
  translators: [],
  translation: undefined,
  lines: japaneseSheet.lines.map(({ translation: _, ...line }) => line),
};

test("this Mac translates lyrics that came without it, once the switch is on", async () => {
  const asked: string[][] = [];
  const app = await view(untranslated, 900, {
    "heya-native": {
      // As on a Mac in Denmark: British English is there, and plain "en" means another one.
      "Translator.status": (_from: string, to: string) =>
        to === "en-GB" ? "installed" : "supported",
      "Translator.translate": (from: string, to: string, lines: string[]) => {
        expect([from, to]).toEqual(["ja", "en-GB"]);
        asked.push(lines);
        // Slow, so that the sheet is read again while this still works.
        return new Promise((answer) =>
          setTimeout(() => answer(lines.map((_, i) => "Meaning " + (i + 1))), 500)
        );
      },
      "Translator.cancel": () => {},
    },
  });
  await app.press("id:at-2");
  expect(asked.length).toBe(0);
  await app.press("id:lyrics-options");
  await app.press("text:Translation");
  await app.waitFor("text:Meaning 1");
  expect(asked[0].length).toBe(4);
  expect(app.texts()).toContain("Translated on this Mac");
  // Off and on again asks nothing new.
  await app.press("id:lyrics-options");
  await app.press("text:Translation");
  expect(app.texts()).not.toContain("Meaning 1");
  await app.press("id:lyrics-options");
  await app.press("text:Translation");
  await app.waitFor("text:Meaning 1");
  expect(asked.length).toBe(1);
});

test("a language to download is offered, and the switch appears once it is there", async () => {
  let state = "supported";
  let asked = 0;
  const app = await view(untranslated, 900, {
    "heya-native": {
      "Translator.status": () => {
        asked++;
        return state;
      },
    },
  });
  const before = asked;
  await app.press("id:lyrics-options");
  // Opening the menu asks again.
  expect(asked).toBeGreaterThan(before);
  expect(app.shows("text:Translation")).toBe(false);
  await app.press("text:Download Japanese for translation…");
  expect(app.openedUrls()).toEqual([
    "x-apple.systempreferences:com.apple.Localization-Settings.extension",
  ]);
  await app.waitFor("text:Choose Translation Languages, then download Japanese.");
  // The download ends; nobody presses anything, and it is looked for again by itself.
  state = "installed";
  const then = asked;
  await app.wait(11000);
  expect(asked).toBe(then + 1);
  await app.press("id:lyrics-options");
  expect(app.shows("text:Translation")).toBe(true);
});

const chosen = {
  ...lineSheet,
  source: { key: "unison:1", name: "Unison" },
  others: [
    { key: "lrclib:2", name: "LRCLIB", timing: "line", title: "Paper boats", duration_ms: 201000 },
  ],
  credit: [
    { text: "Lyrics from Unison", url: "https://example.org/song" },
    { text: "submitted by nobody", url: "https://example.org/nobody" },
  ],
};

test("other lyrics can be chosen and wrong ones hidden", async () => {
  const kept = choices(chosen);
  const app = await view(chosen, 900, {}, kept.network);
  await app.waitFor("id:lyric-0");
  expect(app.texts()).toContain("Lyrics from Unison");
  expect(app.texts()).toContain("submitted by nobody");
  await app.press("id:lyrics-options");
  await app.press("text:Other lyrics…");
  await app.waitFor("id:lyrics-other-lrclib:2");
  expect(app.texts()).toContain("Paper boats · 3:21 · Line by line");
  await app.press("id:lyrics-other-lrclib:2");
  await app.waitFor("id:lyric-0");
  await app.press("id:lyrics-options");
  await app.press("text:Wrong lyrics");
  await app.wait(300);
  expect(kept.sent).toEqual([{ show: "lrclib:2" }, { hide: "unison:1" }]);
});

test("a song whose lyrics were all hidden can have them back", async () => {
  const empty = { timing: "missing", lines: [], hidden: 1 };
  const kept = choices(empty);
  const app = await view(empty, 900, {}, kept.network);
  await app.waitFor("text:No lyrics are available for this song.");
  await app.press("id:lyrics-options");
  await app.press("text:Show hidden lyrics again");
  await app.wait(300);
  expect(kept.sent).toEqual([{ reset: true }]);
});

test("a correction that this device kept goes to the server once", async () => {
  const kept = choices(lineSheet);
  const app = await view(lineSheet, 900, {}, kept.network, {
    "heya.lyrics-offsets": '{"song":-300}',
  });
  await app.waitFor("text:−0.3 s");
  await app.wait(300);
  expect(kept.sent).toEqual([{ shift_ms: -300 }]);
});

test("a sheet that the server still looks for is asked again", async () => {
  let asked = 0;
  const app = await view({}, 900, {}, {
    ["GET " + song + "/sheet"]: () => ({
      body: asked++ ? lineSheet : { timing: "missing", lines: [], pending: true },
    }),
  });
  await app.waitFor("text:Looking for lyrics…");
  await app.waitFor("id:lyric-0", { timeout: 8000 });
  expect(asked).toBe(2);
});

test("a Romaji word that carries several signs fills as long as they are sung", () => {
  const word = (at_ms: number, text: string) => ({ at_ms, end_ms: at_ms + 100, text });
  const [line] = read({
    lines: [{
      at_ms: 0,
      text: "この部屋",
      words: [word(0, "この"), word(100, "部"), word(200, "屋")],
      romanized: { text: "kono heya", words: [word(0, "kono "), word(100, "heya"), word(200, "")] },
    }],
  }).lines;
  expect(line.romanized!.words.map((w) => [w.text, w.end_ms])).toEqual([["kono ", 100], [
    "heya",
    300,
  ]]);
});

test("plain text has no timing controls", async () => {
  const app = await view(plainSheet, 600);
  await app.waitFor("text:Goodnight, little harbor");
  expect(app.shows("id:lyrics-earlier")).toBe(false);
  expect(app.shows("id:lyric-0")).toBe(false);
});
