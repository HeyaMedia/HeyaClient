import { expect, test } from "nsh/test";
import { meet } from "./mixramp";

const flat = (level: number, points: number) => Array<number>(points).fill((level + 70) * 2);
const slope = (from: number, to: number, points: number) =>
  Array.from(
    { length: points },
    (_, i) => Math.trunc((from + (to - from) * i / (points - 1) + 70) * 2),
  );
const song = (opening: number[], ending: number[]) => ({
  opening: [...opening, ...flat(-10, 600 - opening.length)],
  ending: [...flat(-10, 600 - ending.length), ...ending],
  endingStartMs: 180_000,
});

test("songs with hard ends follow without a gap", () => {
  const meeting = meet(song([], flat(-70, 25)), song(flat(-70, 10), []));
  expect(meeting).toEqual({ at: 237.5, from: 1, overlap: 0 });
});

test("a song fades under the next one, and a long quiet ending is heard out", () => {
  const fade = song([], slope(-10, -40, 80));
  const under = meet(fade, song([], []))!;
  expect(under.overlap).toBeGreaterThan(5.4);
  expect(under.overlap).toBeLessThan(6.6);
  const rising = meet(fade, song(slope(-40, -10, 80), []))!;
  expect(rising.overlap).toBeGreaterThan(under.overlap + 3);
  expect(meet(song([], flat(-20, 300)), song([], []))!.overlap).toBe(0);
});

test("silence has no place to meet, and the server's times count", () => {
  const silent = { opening: flat(-70, 9), ending: flat(-70, 9), endingStartMs: 0 };
  expect(meet(silent, silent)).toBe(null);
  const loud = {
    opening: flat(-10, 30),
    ending: flat(-10, 30),
    endingStartMs: 0,
    soundStartMs: 40,
    soundEndMs: 2960,
  };
  expect(meet(loud, loud)).toEqual({ at: 2.96, from: 0.04, overlap: 0 });
});
