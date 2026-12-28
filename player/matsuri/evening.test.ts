import { expect, test } from "nsh/test";
import { Colors } from "../scenes/colors";
import type { Rgb } from "../scenes/music";
import { Evening, STREET } from "./evening";
import type { Shell } from "./show";
import { uniformsOf } from "./uniforms";

const RED: Rgb[] = [[0.9, 0.1, 0.1], [0.9, 0.6, 0.2]];
const BLUE: Rgb[] = [[0.1, 0.2, 0.9], [0.2, 0.9, 0.8], [0.8, 0.8, 0.9]];
const FRAME = 1 / 60;

const heard = (at: number, length = 200) => {
  const beat = (at * 2) % 1;
  return { at, length, bass: 0.2 + 0.7 * Math.exp(-beat * 8), mid: 0.5, high: 0.4 };
};
const flat = (evening: Evening) =>
  Object.values(uniformsOf(evening, 0)).flat(2).map((v) => Number(v));
const clear = (evening: Evening) => {
  evening.weather = 0;
  return evening;
};

test("a new song changes nothing in the picture, and the clock and the rockets go on", () => {
  const evening = new Evening({ seed: 7, month: 6, colors: RED, calm: false });
  // Skipped by hand in the middle, with rockets in the air and on their way.
  for (let at = 0; at < 60 || evening.show.shells.length < 3; at += FRAME) {
    evening.step(FRAME, RED, heard(at));
  }
  const before = flat(evening);
  const [time, smoke] = [evening.time, evening.show.smoke];
  const rockets = [...evening.show.shells];
  evening.song();
  expect(flat(evening)).toEqual(before);
  evening.step(FRAME, BLUE, heard(0));
  expect(Math.abs(evening.time - time - FRAME)).toBeLessThan(1e-6);
  expect(Math.abs(evening.show.smoke - smoke)).toBeLessThan(0.01);
  for (const rocket of rockets) {
    if (rocket.age <= rocket.life) expect(evening.show.shells).toContain(rocket);
  }
});

test("the colors go over to the next cover within seconds, and burning rockets keep theirs", () => {
  const colors = new Colors(RED);
  let most = 0;
  for (let at = 0; at < 6; at += FRAME) {
    const was = colors.now;
    // For a moment there are the standard colors, until the cover is read.
    colors.step(FRAME, at < 0.2 ? [[0, 1, 0]] : BLUE);
    most = Math.max(most, ...colors.now.map((c, i) => Math.abs(c[0] - (was[i] ?? was[i % 2])[0])));
  }
  expect(most).toBeLessThan(0.02);
  expect(colors.now).toHaveLength(3);
  expect(Math.abs(colors.now[0][2] - 0.9)).toBeLessThan(1e-4);
});

test("a song that is mixed into the next gives its last big one, and the next answers", () => {
  const evening = new Evening({ seed: 7, month: 6, colors: RED, calm: false });
  for (let at = 150; at < 190; at += FRAME) evening.step(FRAME, RED, heard(at));
  evening.song();
  const big = evening.show.shells.find((s) => s.size === 1 && s.x === 0);
  expect(big).toBeDefined();
  const seen = new Set(evening.show.shells);
  let next: Shell | undefined;
  for (let at = 0; at < 6 && !next; at += FRAME) {
    evening.step(FRAME, RED, heard(at));
    next = evening.show.shells.find((s) => !seen.has(s) && s.kind !== 3);
  }
  expect(next?.x).toBe(0);
});

test("after a quarter of an hour the next song leads on, and the walk has no jump", () => {
  const evening = clear(new Evening({ seed: 7, month: 6, colors: RED, calm: false }));
  evening.walk();
  let last = evening.way;
  let most = 0;
  for (let at = 0; at < 60; at += FRAME) {
    evening.step(FRAME, RED);
    most = Math.max(most, evening.way - last);
    expect(evening.way).toBeGreaterThanOrEqual(last);
    last = evening.way;
  }
  expect(Math.abs(evening.way - STREET)).toBeLessThan(1e-6);
  // Slower than a stroll.
  expect(most / FRAME).toBeLessThan(1.4);

  const evenings = [1, 2, 3, 4, 5, 6].map((seed) =>
    new Evening({ seed: seed, month: 6, colors: RED, calm: false })
  );
  for (const one of evenings) {
    const { way, weather } = one;
    for (let at = 0; at < 14 * 60; at += 0.5) one.step(0.5, RED);
    one.song();
    for (let at = 0; at < 70; at += 0.5) one.step(0.5, RED);
    expect([one.way, one.weather]).toEqual([way, weather]);
    one.song();
    for (let at = 0; at < 70; at += 0.5) one.step(0.5, RED);
    expect(one.way !== way || one.weather !== weather).toBe(true);
  }
});
