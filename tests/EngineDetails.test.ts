// Song information, for nerds: what is known is shown, and what is not known is left out.
import { expect, test } from "nsh/test";
import { engineGroups } from "../player/EngineDetails";

test("only what is measured gets a row, and a change says why it is not a closer one", () => {
  expect(engineGroups({})).toEqual([]);
  const groups = engineGroups({
    facts: {
      gainDb: -6.24,
      buffer: { ms: 1840, dropouts: 0 },
      ends: { soundStartMs: 340, soundEndMs: 241_960 },
      next: {
        way: "mixramp",
        overlapMs: 4200,
        reason: { code: "tempos_apart", song: 111.2, next: 80.9 },
      },
    },
  });
  expect(groups.map((g) => g.id)).toEqual(["next", "loudness", "source", "ends"]);
  expect(groups[0]!.note).toBe("The tempos are too far apart: 111 and 81 BPM.");
  expect(groups[0]!.rows).toEqual([["Way", "MixRamp"], ["Overlap", "4.2 s"]]);
  expect(groups[1]!.rows).toEqual([["Gain", "−6.2 dB"]]);
  expect(groups[2]!.rows).toEqual([["Buffer", "1,840 ms"], ["Dropouts", "None"]]);
  expect(groups[3]!.rows).toEqual([["Sound begins", "0:00.3"], ["Sound ends", "4:02.0"]]);
});

test("a DJ mix shows both tempos and how far the next song is stretched", () => {
  const [mix, next] = engineGroups({
    facts: {
      mixing: { speed: 1.021, beat: 9, beats: 32 },
      next: { way: "dj", dj: { song: 128, next: 125.4, speed: 1.0207, beats: 32 } },
    },
  });
  expect(mix!.rows).toEqual([["Speed", "+2.1 %"], ["Beat", "9 of 32"]]);
  expect(next!.rows).toContainEqual(["Tempos", "128.0 → 125.4 BPM"]);
  expect(next!.rows).toContainEqual(["Stretch", "+2.1 %"]);
});
