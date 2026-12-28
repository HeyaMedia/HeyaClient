import { expect, test } from "nsh/test";
import { type Moment, Music } from "./music";

const BEAT = 0.5;
const LENGTH = 100;
const LEAD = 1.2;
/** Quiet, a way up, and a drop at 40 seconds. */
const level = (at: number) => at < 40 ? 0.25 : 1;
const heard = (at: number) => {
  const beat = Math.exp(-((at / BEAT) % 1) * 9);
  return { at, length: LENGTH, bass: level(at) * (0.2 + 0.8 * beat), mid: 0.3, high: 0.2 };
};
const peaks = Array.from({ length: 800 }, (_, i) => level(i * LENGTH / 800));

test("a scene knows of beats, the drop and the end before they sound, each once", () => {
  const music = new Music(LEAD);
  music.follow({ bar: 0, beat: BEAT });
  music.know(peaks, LENGTH);
  const told: (Moment & { at: number })[] = [];
  let build = 0;
  for (let at = 0; at < LENGTH; at += 1 / 60) {
    for (const one of music.step(1 / 60, heard(at))) told.push({ ...one, at: at + one.wait });
    if (at > 38 && at < 39) build = Math.max(build, music.build);
  }
  const drops = told.filter((one) => one.kind === "drop");
  expect(drops).toHaveLength(1);
  expect(Math.abs(drops[0].at - 40)).toBeLessThan(0.7);
  expect(build).toBeGreaterThan(0.6);
  expect(told.filter((one) => one.kind === "end")).toHaveLength(1);
  const beats = told.filter((one) => one.kind === "beat" && one.at > 5);
  expect(beats.length).toBeGreaterThan(150);
  expect(beats.every((one) => one.wait > 0 && one.wait <= LEAD)).toBe(true);
  const near = beats.filter(({ at }) => Math.abs(at / BEAT - Math.round(at / BEAT)) < 0.12);
  expect(near.length / beats.length).toBeGreaterThan(0.9);
});

test("a new song keeps the levels, and one that is mixed into it has its end", () => {
  const music = new Music(LEAD);
  for (let at = 60; at < 90; at += 1 / 60) music.step(1 / 60, heard(at));
  const { bass, mid, high, energy } = music;
  music.song();
  expect([music.bass, music.mid, music.high, music.energy]).toEqual([bass, mid, high, energy]);
  expect(music.step(1 / 60, heard(0)).map((one) => one.kind)).toEqual(["end"]);
});

test("no second has more than three bright flashes", () => {
  const music = new Music();
  const bright: number[] = [];
  for (let at = 0; at < 20; at += 0.1) {
    music.rest(0.1);
    if (music.flash()) bright.push(at);
  }
  for (let i = 3; i < bright.length; i++) expect(bright[i] - bright[i - 3]).toBeGreaterThan(1);
});
