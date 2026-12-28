import { expect, test } from "nsh/test";
import { type Heard, plan } from "../scenes/music";
import { RISE, Show } from "./show";

const BEAT = 60 / 124;
const LENGTH = 100;
const FIRST = 0.21;

/** An invented song: quiet, a build, a drop at 31 seconds, a break and a second drop at 74. */
const level = (at: number) =>
  at < 14
    ? 0.16
    : at < 30
    ? 0.3 + 0.02 * (at - 14)
    : at < 31
    ? 0.2
    : at < 62
    ? 1
    : at < 74
    ? 0.18
    : 0.9;

function heard(at: number): Heard {
  const loud = level(at);
  const beat = (at - FIRST) / BEAT;
  const since = beat - Math.floor(beat);
  const snare = Math.abs(Math.floor(beat)) % 2 ? Math.exp(-since * 11) : 0;
  return {
    at,
    length: LENGTH,
    bass: loud * (0.18 + 0.75 * Math.exp(-since * 9)),
    mid: loud * (0.3 + 0.55 * snare),
    high: loud * (0.2 + 0.3 * snare),
  };
}

function run(calm = false, grid?: { bar: number; beat: number }) {
  const show = new Show(7, () => [[1, 0.2, 0.4]], grid, calm);
  show.know(Array.from({ length: 800 }, (_, i) => level(i * LENGTH / 800)), LENGTH);
  const opened: { at: number; kind: number; light: number; size: number }[] = [];
  const seen = new Set<object>();
  for (let at = 0; at < LENGTH; at += 1 / 60) {
    show.step(1 / 60, heard(at));
    for (const shell of show.shells) {
      if (shell.age < 0 || seen.has(shell)) continue;
      seen.add(shell);
      opened.push({ at, kind: shell.kind, light: shell.light, size: shell.size });
    }
  }
  return opened;
}

test("the waveform tells where the drops are", () => {
  const { drops } = plan(Array.from({ length: 800 }, (_, i) => level(i * LENGTH / 800)), LENGTH);
  expect(drops).toHaveLength(2);
  expect(Math.abs(drops[0] - 31)).toBeLessThan(0.6);
  expect(Math.abs(drops[1] - 74)).toBeLessThan(0.6);
});

test("rockets open on the beat, with and without the server's beats", () => {
  for (const grid of [undefined, { bar: FIRST, beat: BEAT }]) {
    const big = run(false, grid).filter((shell) =>
      shell.kind !== 3 && shell.at > 34 && shell.at < 60
    );
    expect(big.length).toBeGreaterThan(12);
    const near = big.filter(({ at }) => {
      const beat = (at - FIRST) / BEAT;
      return Math.abs(beat - Math.round(beat)) * BEAT < 0.06;
    });
    expect(near.length / big.length).toBeGreaterThan(0.85);
  }
});

test("a drop fills the sky, a quiet part leaves it nearly empty, and flashes stay rare", () => {
  const opened = run();
  const count = (from: number, to: number) =>
    opened.filter((shell) => shell.at >= from && shell.at < to).length;
  expect(count(30.8, 32.6)).toBeGreaterThan(5);
  expect(count(63, 70)).toBeLessThan(4);
  // The last one opens before the song ends.
  expect(opened.some((shell) => shell.at > LENGTH - 4.6 && shell.size === 1)).toBe(true);
  // Shells that open together are one flash. No second has more than three.
  const flashes: number[] = [];
  for (const shell of opened) {
    if (shell.light < shell.size) continue;
    if (!flashes.length || shell.at - flashes[flashes.length - 1] > 0.05) flashes.push(shell.at);
  }
  for (let i = 3; i < flashes.length; i++) {
    expect(flashes[i] - flashes[i - 3]).toBeGreaterThan(0.95);
  }
});

test("less motion means few, soft shells", () => {
  const calm = run(true);
  expect(calm.length).toBeLessThan(run().length / 3);
  expect(calm.every((shell) => shell.light <= 0.7)).toBe(true);
  expect(RISE).toBeGreaterThan(1);
});
