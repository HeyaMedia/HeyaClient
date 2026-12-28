import { expect, test } from "nsh/test";
import type { Rgb } from "../scenes/music";
import { Drive } from "./drive";
import { breaks } from "../../tests/support/breaks";

const colors: Rgb[] = [[1, 0.3, 0.6], [0.3, 0.5, 1], [1, 0.6, 0.3]];

test("the tunnel ends on the bridge at the drop, and the road never jumps", async () => {
  const rest = breaks();
  for (const seed of [3, 77, 512]) {
    const it = new Drive({ seed, month: 6, colors, calm: false });
    const length = 240;
    const much = (s: number) => s < 60 ? 0.7 : s < 100 ? 0.25 : 1;
    it.follow({ bar: 0, beat: 0.5 });
    it.know(Array.from({ length: 960 }, (_, i) => much(i / 4)), length);
    let [tunnel, before] = [false, it.uniforms()!.road as number[][]];
    for (let s = 0; s < 180; s += 1 / 60) {
      await rest();
      const m = much(s);
      const bass = m * Math.exp(-(s % 0.5) * 9);
      it.step(1 / 60, colors, { at: s, length, bass, mid: m * 0.6, high: m * 0.4 });
      const row = it.distance / 5;
      const road = it.uniforms()!.road as number[][];
      road.flat().forEach((x, i) => {
        expect(Math.abs(x - before[i >> 2][i & 3])).toBeLessThan(0.02 + i * 0.03);
      });
      before = road;
      if (s > 95 && s < 99 && row > it.tunnel && row < it.bridge) tunnel = true;
      // The drop is heard at 100 seconds.
      if (Math.abs(s - 100) < 0.01) expect(Math.abs(row - it.bridge)).toBeLessThan(1.6);
      if (Math.abs(s - 106) < 0.01) expect(it.open).toBeGreaterThan(0.8);
    }
    expect(tunnel).toBe(true);
    expect(Math.abs(it.heading)).toBeLessThan(0.7);
  }
}, 90_000);
