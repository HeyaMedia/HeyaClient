import { expect, test } from "nsh/test";
import type { Rgb } from "../scenes/music";
import { Tank } from "./tank";
import { breaks } from "../../tests/support/breaks";

const colors: Rgb[] = [[0.3, 0.6, 1], [1, 0.4, 0.6]];
const tank = () => new Tank({ seed: 7, month: 11, colors, calm: false });
const heard = (at: number, much: number) => {
  const bass = much * Math.exp(-(at % 0.5) * 9);
  return { at, length: 300, bass, mid: 0.5 * much, high: 0.4 * much };
};

test("the shy one comes out when it is quiet and hides when it gets loud", () => {
  const it = tank();
  it.follow({ bar: 0, beat: 0.5 });
  let s = 0;
  for (; s < 40; s += 0.05) it.step(0.05, colors, heard(s, 1));
  expect(it.shy).toBeLessThan(0.05);
  for (; s < 80; s += 0.05) it.step(0.05, colors, heard(s, 0.05));
  expect(it.shy).toBeGreaterThan(0.6);
  for (; s < 95; s += 0.05) it.step(0.05, colors, heard(s, 1));
  expect(it.shy).toBeLessThan(0.1);
});

test("fish stay in the tank for half an hour, and no song moves one", async () => {
  const rest = breaks();
  const it = tank();
  for (let s = 0; s < 1800; s += 0.05) {
    await rest();
    if (s % 300 < 0.05) {
      const before = JSON.stringify(it.uniforms());
      it.song({ bar: 0, beat: 0.5 });
      expect(JSON.stringify(it.uniforms())).toBe(before);
    }
    it.step(0.05, colors, s % 900 < 700 ? heard(s % 300, 0.8) : undefined);
    for (const f of it.fish) {
      if (Math.abs(f.x) > 1 || Math.abs(f.y) > 0.5) throw new Error(`${f.kind} at ${f.x} ${f.y}`);
    }
  }
  expect(it.uniforms().fish).toHaveLength(90);
}, 90_000);
