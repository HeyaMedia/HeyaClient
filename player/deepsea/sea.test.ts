import { expect, test } from "nsh/test";
import type { Rgb } from "../scenes/music";
import { Sea } from "./sea";
import { breaks } from "../../tests/support/breaks";

const colors: Rgb[] = [[1, 0.4, 0.6], [0.3, 0.6, 1]];
const sea = () => new Sea({ seed: 7, month: 11, colors, calm: false });
const heard = (at: number) => ({ at, length: 200, bass: 0.7, mid: 0.4, high: 0.3 });

test(
  "in half an hour a large jellyfish is mostly in sight, nothing jumps, and it gets deeper",
  async () => {
    const rest = breaks();
    const it = sea();
    const first = it.depth;
    let [whales, was, steps, large] = [0, -1, 0, 0];
    const places = () => it.jellies.flatMap((j) => j.line.map(({ x, y }) => [x, y]));
    let before = places();
    for (let s = 0; s < 1800; s += 0.05) {
      await rest();
      it.step(0.05, colors, s % 400 < 200 ? heard(s % 200) : undefined);
      if (it.whale.at >= 0 && was < 0) whales++;
      was = it.whale.at;
      steps++;
      if (
        it.jellies.some((j) => j.size > 0.1 && Math.abs(j.x) < 0.8 && Math.abs(j.y) < 0.5)
      ) large++;
      const now = places();
      for (let i = 0; i < now.length; i++) {
        const way = Math.hypot(now[i][0] - before[i][0], now[i][1] - before[i][1]);
        if (!(way < 0.05)) throw new Error(`a point went ${way} in one step at ${s} s`);
      }
      before = now;
    }
    expect(large / steps).toBeGreaterThan(0.6);
    expect(it.depth).toBeGreaterThan(first + 0.5);
    expect(whales).toBeGreaterThan(1);
    expect(it.uniforms().jellies).toHaveLength(84);
  },
  90_000,
);

test("a push closes the bell, drives it on, and it opens wider than at rest", () => {
  const it = sea().jellies[0];
  const still = () => ({ x: 0, y: 0 });
  it.rest = 99;
  it.push(1);
  let [most, least] = [0, 0];
  for (let s = 0; s < 4; s += 1 / 60) {
    it.step(1 / 60, still, [], 0.5, false);
    most = Math.max(most, it.top.at);
    least = Math.min(least, it.top.at);
    if (s < 0.1) expect(it.left.at).toBeLessThan(it.top.at + 0.02);
  }
  expect(most).toBeGreaterThan(0.7);
  expect(least).toBeLessThan(-0.1);
});

test("another song changes nothing in the water", () => {
  const it = sea();
  for (let s = 0; s < 20; s += 0.05) it.step(0.05, colors, heard(s));
  const before = JSON.stringify(it.uniforms());
  it.song();
  expect(JSON.stringify(it.uniforms())).toBe(before);
});
