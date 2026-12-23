import { expect, test } from "nsh/test";
import { alike, sameCard } from "./alike";

test("a card stays the same while only its artist's other albums change", () => {
  const album = { id: "al1", title: "Zanmu", play: { count: 2 } };
  const artist = { id: "a1", title: "Ado", albums: [album] };
  const more = { ...artist, albums: [album, { ...album, id: "al2" }] };
  expect(alike({ artist, album }, { artist: more, album })).toBe(false);
  expect(sameCard({ artist, album }, { artist: more, album: { ...album } })).toBe(true);
  expect(sameCard({ artist, album }, { artist, album: { ...album, title: "Zanmu 2" } })).toBe(
    false,
  );
  expect(sameCard({ artist, album }, { artist: { ...artist, title: "ADO" }, album })).toBe(false);
});
