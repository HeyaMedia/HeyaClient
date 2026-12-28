import { expect, test } from "nsh/test";
import type { Rgb } from "../scenes/music";
import { Sea } from "./sea";

const colors: Rgb[] = [[1, 0.4, 0.6], [0.3, 0.6, 1]];
const sea = () => new Sea({ seed: 7, month: 11, colors, calm: false });
const heard = (at: number) => ({ at, length: 200, bass: 0.7, mid: 0.4, high: 0.3 });

test("jellyfish stay in the picture for a whole evening, and it gets deeper", () => {
  const it = sea();
  const first = it.depth;
  let whales = 0;
  for (let s = 0, was = -1; s < 3600; s += 0.05) {
    it.step(0.05, colors, s % 400 < 200 ? heard(s % 200) : undefined);
    if (it.whale.at >= 0 && was < 0) whales++;
    was = it.whale.at;
    if (s < 30) continue;
    const big = it.jellies[it.jellies.length - 1];
    expect(Math.abs(big.x)).toBeLessThan(0.8);
    expect(Math.abs(big.y)).toBeLessThan(0.45);
  }
  expect(it.depth).toBeGreaterThan(first + 0.5);
  expect(whales).toBeGreaterThan(3);
  expect(it.uniforms().jellies).toHaveLength(21);
});

test("another song changes nothing in the water", () => {
  const it = sea();
  for (let s = 0; s < 20; s += 0.05) it.step(0.05, colors, heard(s));
  const before = JSON.stringify(it.uniforms());
  it.song();
  expect(JSON.stringify(it.uniforms())).toBe(before);
});
