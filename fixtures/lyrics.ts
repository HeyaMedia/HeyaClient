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
