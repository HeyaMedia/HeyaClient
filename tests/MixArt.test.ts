import { expect, test } from "nsh/test";
import { mixLooks } from "../components/MixArt";

test("neighbors in a row of mixes differ in style and color, and a mix keeps its look", () => {
  const ids = Array.from({ length: 60 }, (_, i) => "mix " + i);
  const looks = [...mixLooks(ids).values()];
  for (let i = 1; i < looks.length; i++) {
    expect(looks[i].style === looks[i - 1].style).toBe(false);
    expect(looks[i].palette === looks[i - 1].palette).toBe(false);
  }
  expect(new Set(looks.map((l) => l.style)).size).toBe(4);
  expect(mixLooks(ids).get("mix 7")).toEqual(looks[7]);
});
