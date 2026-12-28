import { expect, test } from "nsh/test";
import type { Rgb } from "../scenes/music";
import { Concert, screens } from "./concert";
import { breaks } from "../../tests/support/breaks";

const colors: Rgb[] = [[1, 0.3, 0.5], [0.4, 0.4, 1], [1, 0.7, 0.3]];

test("phones light up in a quiet song, and no lamp jumps", async () => {
  const rest = breaks();
  const it = new Concert({ seed: 5, month: 6, colors, calm: false });
  it.follow({ bar: 0, beat: 0.5 });
  const most = { quiet: 0, loud: 0 };
  let before = it.beams.map((b) => b.at);
  for (let s = 0; s < 240; s += 1 / 60) {
    await rest();
    const loud = s > 120;
    const much = loud ? 1 : 0.08;
    const bass = much * Math.exp(-(s % 0.5) * 9);
    it.step(1 / 60, colors, { at: s, length: 300, bass, mid: 0.5 * much, high: 0.4 * much });
    if (s > 60 && s < 120) most.quiet = Math.max(most.quiet, it.phones);
    if (s > 150) most.loud = Math.max(most.loud, it.phones);
    it.beams.forEach((b, i) => expect(Math.abs(b.at - before[i])).toBeLessThan(0.061));
    before = it.beams.map((b) => b.at);
  }
  expect(most.quiet).toBeGreaterThan(0.9);
  expect(most.loud).toBeLessThan(0.1);
});

test("the screens keep their shape in each box", () => {
  for (const aspect of [0.5, 1, 1.6, 2.4]) {
    const [middle] = screens(aspect);
    expect(Math.abs(middle.width * aspect - middle.height)).toBeLessThan(0.001);
    expect(Math.abs(middle.x + middle.width / 2 - 0.5)).toBeLessThan(0.001);
  }
});
