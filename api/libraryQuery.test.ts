import { expect, test } from "nsh/test";
import { foldLetters } from "./libraryQuery";

const letters = (all: string) => [...all].map((letter, i) => ({ letter, offset: i * 10 }));

test("the letters of a small library stay as they are", () => {
  const few = letters("#012ABCÆØ");
  expect(foldLetters(few)).toEqual(few);
});

test("hundreds of first characters fold into A to Z and one mark for each script", () => {
  const many = letters("!$&0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ¥ÆØΛΣАГНבن한々あいアウ「漢字");
  const folded = foldLetters(many);
  expect(folded.map((l) => l.letter).join("")).toBe("#ABCDEFGHIJKLMNOPQRSTUVWXYZÆΩЯאع한あ漢");
  // Each mark leads to the first title of its part.
  expect(folded[0].offset).toBe(0);
  expect(folded.find((l) => l.letter === "A")!.offset).toBe(130);
  expect(folded.find((l) => l.letter === "あ")!.offset).toBe(
    many.find((l) => l.letter === "あ")!.offset,
  );
  expect(folded.at(-1)!.offset).toBe(many.find((l) => l.letter === "漢")!.offset);
});
