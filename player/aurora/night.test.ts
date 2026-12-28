import { expect, test } from "nsh/test";
import type { Rgb } from "../scenes/music";
import { Night } from "./night";
import { breaks } from "../../tests/support/breaks";

const colors: Rgb[] = [[0.3, 0.6, 1], [1, 0.4, 0.6]];
const heard = (at: number, much: number) => {
  const bass = much * Math.exp(-(at % 0.5) * 9);
  return { at, length: 300, bass, mid: 0.5 * much, high: 0.4 * much };
};

test("the light is never gone, never sudden, and quicker when more goes on", async () => {
  const rest = breaks();
  const it = new Night({ seed: 7, month: 11, colors, calm: false });
  it.follow({ bar: 0, beat: 0.5 });
  const pace = { calm: 0, loud: 0 };
  let [foxes, elks] = [0, 0];
  let before = it.strength;
  for (let s = 0; s < 1800; s += 0.05) {
    await rest();
    if (s % 300 < 0.05) it.song({ bar: 0, beat: 0.5 });
    const loud = s % 600 > 300;
    const [flow, fox, elk] = [it.flow, it.fox.at, it.elk.at];
    it.step(0.05, colors, heard(s % 300, loud ? 1 : 0.08));
    pace[loud ? "loud" : "calm"] += it.flow - flow;
    if (fox < 0 && it.fox.at >= 0) foxes++;
    if (elk < 0 && it.elk.at >= 0) elks++;
    expect(it.strength).toBeGreaterThan(0.3);
    expect(Math.abs(it.strength - before)).toBeLessThan(0.12);
    before = it.strength;
  }
  expect(pace.loud).toBeGreaterThan(pace.calm * 1.6);
  expect(foxes + elks).toBeGreaterThan(3);
});
