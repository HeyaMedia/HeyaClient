import { expect, test } from "nsh/test";
import type { Rgb } from "../scenes/music";
import { DAY, Journey, lightAt } from "./journey";

const RED: Rgb[] = [[0.9, 0.1, 0.1]];
const start = { seed: 7, month: 11, colors: RED, calm: false };
const heard = (at: number) => ({
  at,
  length: 0,
  bass: 0.2 + 0.7 * Math.exp(-((at * 2) % 1) * 8),
  mid: 0.4,
  high: 0.3,
});

test("a day goes round in 20 to 30 minutes, and the light never jumps", () => {
  expect(DAY).toBeGreaterThan(20 * 60 - 1);
  expect(DAY).toBeLessThan(30 * 60 + 1);
  let before = Object.values(lightAt(0)).flat();
  for (let hour = 0; hour <= 24; hour += 0.01) {
    const now = Object.values(lightAt(hour % 24)).flat();
    now.forEach((v, i) => expect(Math.abs(v - before[i])).toBeLessThan(0.02));
    before = now;
  }
});

test("two hours of the journey go by without a jump, with tunnels and stations apart", () => {
  const journey = new Journey(start);
  let { hour, land, speed, rain, mist, snow } = { ...journey, land: { ...journey.land } };
  let slow = 0;
  let dark = 0;
  for (let at = 0; at < 7200; at += 0.1) {
    journey.step(0.1, RED);
    const passed = (journey.hour - hour + 24) % 24;
    expect(passed).toBeLessThan(0.01);
    for (const key of ["sea", "wood", "town", "hills"] as const) {
      expect(Math.abs(journey.land[key] - land[key])).toBeLessThan(0.01);
    }
    expect(Math.abs(journey.speed - speed)).toBeLessThan(1);
    expect(
      Math.abs(journey.rain - rain) + Math.abs(journey.mist - mist) + Math.abs(journey.snow - snow),
    ).toBeLessThan(0.02);
    const inStation = journey.station[0] < 0 && journey.station[1] > 0;
    const inTunnel = journey.tunnel[0] < 0 && journey.tunnel[1] > 0;
    expect(inStation && inTunnel).toBe(false);
    if (inStation) slow = Math.max(slow, journey.speed);
    if (inTunnel) dark += 0.1;
    ({ hour, speed, rain, mist, snow } = journey);
    land = { ...journey.land };
  }
  expect(slow).toBeGreaterThan(5);
  expect(slow).toBeLessThan(14);
  expect(dark).toBeGreaterThan(20);
  // It starts its count of meters again, in the dark.
  expect(journey.way).toBeLessThan(40_000);
});

test("stars fall on strong beats at night, and none by day", () => {
  for (const [hour, some] of [[23, true], [12, false]] as const) {
    const journey = new Journey(start);
    journey.follow({ bar: 0, beat: 0.5 });
    let seen = 0;
    for (let at = 0; at < 40; at += 1 / 60) {
      journey.hour = hour;
      const count = journey.stars.length;
      journey.step(1 / 60, RED, heard(at));
      if (journey.stars.length > count) seen++;
    }
    expect(seen > 3).toBe(some);
    expect(seen).toBeLessThan(20);
  }
});

test("a new song changes nothing outside", () => {
  const journey = new Journey(start);
  for (let at = 0; at < 30; at += 1 / 60) journey.step(1 / 60, RED, heard(at));
  const before = journey.uniforms();
  journey.song();
  expect(journey.uniforms()).toEqual(before);
});
