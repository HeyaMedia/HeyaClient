import { expect, test } from "nsh/test";
import { plainText } from "../api/catalog";

test("a text loses the markup of its source and keeps its words", () => {
  expect(plainText("Played as '''[http://records.test/a.html|On a Tuesday]''' until 1991.")).toBe(
    "Played as On a Tuesday until 1991.",
  );
  expect(plainText("Mira sings. <a href=http://x.test>More</a>")).toBe("Mira sings.");
  expect(plainText("Rock 'n' Roll, ''live'' [Deluxe] in '92")).toBe(
    "Rock 'n' Roll, live [Deluxe] in '92",
  );
});
