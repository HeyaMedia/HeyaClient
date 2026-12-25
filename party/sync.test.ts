import { expect, test } from "nsh/test";
import type { RoomState } from "./state";
import { afterNext, correct, targetPlace, wanted } from "./sync";

const state = (more: Partial<RoomState> = {}): RoomState => ({
  entry: "a",
  item: { title: "Harbor", about: "", duration_ms: 60_000 },
  locked: null,
  edition: null,
  playing: true,
  place_ms: 10_000,
  at: 1_000_000,
  waiting: null,
  ...more,
});

test("a small difference is left alone, a larger one changes the speed, a big one jumps", () => {
  expect(correct("music", 30)).toEqual({ do: "nothing" });
  const late = correct("music", -100);
  expect(late.do === "speed" && late.speed > 1.002 && late.speed < 1.005).toBe(true);
  const early = correct("music", 100);
  expect(early.do === "speed" && early.speed < 0.998 && early.speed > 0.995).toBe(true);
  expect(correct("music", -400)).toEqual({ do: "jump" });
  // A film may take longer to catch up, since its pitch is kept.
  const film = correct("video", -400);
  expect(film.do === "speed" && film.speed > 1.005 && film.speed <= 1.03).toBe(true);
  expect(correct("video", 2500)).toEqual({ do: "jump" });
});

test("a correction ends close to the party, and jumps keep their distance", () => {
  expect(correct("music", 20, { correcting: true }).do).toBe("speed");
  expect(correct("music", 8, { correcting: true }).do).toBe("nothing");
  expect(correct("music", -900, { sinceJump: 3000 })).toEqual({ do: "speed", speed: 1.005 });
  expect(correct("music", -900, { sinceJump: 10_000 })).toEqual({ do: "jump" });
});

test("a corrected player reaches the party and stays there", () => {
  // A second at a time, as the player is asked, from 140 ms behind.
  let off = -140;
  let correcting = false;
  let seconds = 0;
  for (; seconds < 120; seconds++) {
    const step = correct("music", off, { correcting });
    if (step.do === "nothing") break;
    correcting = true;
    expect(step.do).toBe("speed");
    if (step.do === "speed") off += (step.speed - 1) * 1000;
  }
  expect(Math.abs(off) <= 10).toBe(true);
  expect(seconds < 60).toBe(true);
  expect(correct("music", off).do).toBe("nothing");
});

test("the party's state says when to start, where to be and when to wait", () => {
  expect(wanted(state(), 999_500)).toEqual({ do: "start", place: 10_000, in: 500 });
  expect(wanted(state(), 1_004_000)).toEqual({ do: "run", place: 14_000 });
  expect(wanted(state({ playing: false }), 1_004_000)).toEqual({ do: "hold", place: 10_000 });
  const waits = state({ waiting: { for: ["b"], until: 1_010_000 } });
  expect(wanted(waits, 1_004_000)).toEqual({ do: "hold", place: 10_000 });
  expect(targetPlace(waits, 1_004_000)).toBe(10_000);
  expect(wanted(state(), 1_090_000)).toEqual({ do: "hold", place: 60_000 });
  expect(wanted(state({ locked: "rights", item: null }), 1_004_000)).toEqual({ do: "none" });
});

test("the next title begins on time without a word from the server", () => {
  const next = { entry: "b", item: null, locked: null, file_id: "f", at: 1_050_000 };
  expect(afterNext(state({ next }), 1_049_000)).toBeUndefined();
  expect(afterNext(state({ next }), 1_051_000)).toMatchObject({
    entry: "b",
    file_id: "f",
    place_ms: 0,
    at: 1_050_000,
  });
  // A pause holds it, and a film waits for the server.
  expect(afterNext(state({ next, playing: false }), 1_051_000)).toBeUndefined();
  expect(afterNext(state({ next: { ...next, at: null } }), 1_051_000)).toBeUndefined();
});
