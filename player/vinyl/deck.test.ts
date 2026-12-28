import { expect, test } from "nsh/test";
import type { Rgb } from "../scenes/music";
import { Deck, needle, papers } from "./deck";
import { breaks } from "../../tests/support/breaks";

const colors: Rgb[] = [[1, 0.5, 0.4], [0.4, 0.4, 1], [1, 0.7, 0.3]];
const heard = (at: number) => ({ at, length: 200, bass: 0.5, mid: 0.4, high: 0.3 });

test("the needle goes in with the song, and is lifted to get to another place", async () => {
  const rest = breaks();
  const it = new Deck({ seed: 5, month: 6, colors, calm: false });
  const go = async (from: number, seconds: number) => {
    let highest = 0;
    for (let s = 0; s < seconds; s += 1 / 60) {
      await rest();
      const before = it.radius;
      it.step(1 / 60, colors, heard(from + s));
      highest = Math.max(highest, it.height);
      expect(Math.abs(it.radius - before)).toBeLessThan(0.0075);
    }
    return highest;
  };
  await go(0, 10);
  const start = it.radius;
  expect(it.height).toBeLessThan(0.01);
  expect(await go(10, 80)).toBeLessThan(0.02);
  expect(it.radius).toBeLessThan(start - 0.15);
  // Another song begins at the edge.
  expect(await go(0, 8)).toBeGreaterThan(0.08);
  expect(Math.abs(it.radius - 0.94)).toBeLessThan(0.02);
  expect(it.height).toBeLessThan(0.01);
});

test("the arm keeps its length, and the papers lie inside the box", () => {
  for (const r of [0.43, 0.7, 0.955, 1.13]) {
    const [x, y] = needle(r);
    expect(Math.abs(Math.hypot(x, y) - r)).toBeLessThan(0.001);
    expect(Math.abs(Math.hypot(x - 1.08, y - 0.7) - 1.2)).toBeLessThan(0.001);
  }
  for (const aspect of [0.5, 1, 1.6, 2.4]) {
    for (const part of papers(aspect)) {
      expect(part.x + part.width).toBeLessThan(1.0001);
      expect(part.y + part.height).toBeLessThan(1.0001);
      expect(part.width).toBeGreaterThan(0.08);
    }
  }
});
