// Invented lyrics in the shape of the server's answer. No real song.

/** A line whose words, or syllables, follow each other evenly. */
function sung(at_ms: number, end_ms: number, parts: string[], more: object = {}) {
  const each = (end_ms - at_ms) / parts.length;
  const words = parts.map((text, i) => ({
    at_ms: Math.round(at_ms + i * each),
    end_ms: Math.round(at_ms + (i + 1) * each),
    text,
  }));
  return { at_ms, end_ms, text: parts.join("").trim(), words, ...more };
}

export const wordSheet = {
  source: { key: "sample:1", name: "Sample" },
  timing: "word",
  shift_ms: 0,
  lines: [
    sung(1000, 4000, ["Pa", "per ", "boats ", "on ", "a ", "kit", "chen ", "floor"], {
      singer: 1,
    }),
    sung(4000, 7000, ["I ", "fold ", "one ", "more ", "for ", "you"], {
      singer: 2,
      background: {
        text: "(for you)",
        words: [{ at_ms: 5500, end_ms: 7000, text: "(for you)" }],
      },
    }),
    { at_ms: 7000, text: "" },
    sung(9000, 15000, [
      "And ",
      "the ",
      "long ",
      "slow ",
      "af",
      "ter",
      "noon ",
      "goes ",
      "drift",
      "ing ",
      "past ",
      "the ",
      "win",
      "dow ",
      "where ",
      "the ",
      "lan",
      "terns ",
      "used ",
      "to ",
      "hang",
    ], { singer: 1 }),
    sung(15000, 18000, ["שיר ", "קטן ", "על ", "הים"]),
    sung(18000, 21000, ["小", "さ", "な", "灯", "り", "を", "と", "も", "し", "て"]),
    sung(21000, 24000, ["Good", "night, ", "lit", "tle ", "har", "bor"]),
  ],
  credit: [
    { text: "Sample lyrics", url: "https://example.org/lyrics" },
    { text: "submitted by nobody", url: "" },
  ],
};

/** A Japanese line: what is written, how it reads and what it means, timed part by part. */
function japanese(
  at_ms: number,
  end_ms: number,
  parts: [string, string][],
  translation: string,
) {
  const written = sung(at_ms, end_ms, parts.map(([text]) => text));
  const read = sung(at_ms, end_ms, parts.map(([, text]) => text));
  return { ...written, romanized: { text: read.text, words: read.words }, translation };
}

export const japaneseSheet = {
  ...wordSheet,
  language: "ja",
  translators: ["sample"],
  translation: { language: "en", maker: "sample", name: "Sample translator" },
  lines: [
    japanese(
      1000,
      4000,
      [["紙の", "kami no "], ["舟を", "fune o "], ["浮かべて", "ukabete"]],
      "Setting a paper boat afloat",
    ),
    japanese(4000, 9000, [["窓の", "mado no "], ["外は", "soto wa "], ["静かな", "shizuka na "], [
      "雨",
      "ame",
    ]], "Outside the window, a quiet rain"),
    japanese(9000, 18000, [
      ["長い", "nagai "],
      ["午後が", "gogo ga "],
      ["ゆっくりと", "yukkuri to "],
      ["台所の", "daidokoro no "],
      ["床を", "yuka o "],
      ["流れて", "nagarete "],
      ["いくのを", "iku no o "],
      ["眺めてた", "nagameteta"],
    ], "I watched the long afternoon drift slowly across the kitchen floor until it was gone"),
    japanese(18000, 24000, [["また", "mata "], ["明日ね", "ashita ne, "], [
      "小さな港",
      "chiisana minato",
    ]], "See you tomorrow, little harbor"),
  ],
};

export const lineSheet = {
  ...wordSheet,
  timing: "line",
  lines: wordSheet.lines.map(({ at_ms, text }) => ({ at_ms, text })),
};

export const plainSheet = {
  ...wordSheet,
  timing: "plain",
  lines: wordSheet.lines.map(({ text }) => ({ at_ms: null, text })),
  credit: [],
};
