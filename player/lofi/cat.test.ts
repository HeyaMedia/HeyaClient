import { expect, test } from "nsh/test";
import { Cat, type Doing } from "./cat";
import { breaks } from "../../tests/support/breaks";

/** An hour with the cat: what it does, and whether it ever jumps. */
async function hour(energy: number) {
  const rest = breaks();
  const cat = new Cat(11);
  const did = new Map<Doing, number>();
  let before = { ...cat.held };
  let tail = cat.tail[10];
  for (let i = 0; i < 3600 * 30; i++) {
    await rest();
    if (i % 20 === 0) cat.beat(0.45 + 0.55 * energy);
    if (i % 9000 === 0) cat.wake();
    cat.step(1 / 30, energy, true, false);
    did.set(cat.doing, (did.get(cat.doing) ?? 0) + 1 / 30);
    for (const k of ["rumpY", "chestX", "headX", "headY", "farX"] as const) {
      expect(Math.abs(cat.held[k] - before[k])).toBeLessThan(9);
    }
    expect(Math.abs(cat.tail[10] - tail)).toBeLessThan(0.35);
    before = { ...cat.held };
    tail = cat.tail[10];
  }
  return did;
}

test("calm music puts the cat to sleep, loud music does not, and it never jumps", async () => {
  const calm = await hour(0.15);
  const loud = await hour(0.95);
  expect(calm.get("sleep") ?? 0).toBeGreaterThan(900);
  expect(calm.get("stretch") ?? 0).toBeGreaterThan(8);
  expect(calm.get("wash") ?? 0).toBeGreaterThan(20);
  expect(loud.get("sleep") ?? 0).toBeLessThan(60);
}, 90_000);
