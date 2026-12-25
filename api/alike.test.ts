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

test("an empty field equals a missing one, and fields a card does not show do not count", () => {
  expect(alike({ id: "a", trailer: null }, { id: "a" })).toBe(true);
  expect(alike({ id: "a" }, { id: "a", trailer: { id: "t" } })).toBe(false);
  expect(alike([1, 2], [1, 2, undefined])).toBe(false);
  const plain = { kind: "title", title: { id: "a", server: { title: "Harbor" } } };
  const more = {
    kind: "title",
    title: { id: "a", server: { title: "Harbor", trailer: { id: "t" } } },
  };
  expect(sameCard(plain, more)).toBe(false);
  expect(sameCard(plain, more, ["trailer"])).toBe(true);
  expect(sameCard(more, plain, ["trailer"])).toBe(true);
});
