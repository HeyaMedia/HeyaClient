// What Music says when it opens.
import { expect, test } from "nsh/test";
import { greet, greetings, periodOf } from "../pages/music/greetings";

const at = (day: number, hour: number) => new Date(2026, 1, day, hour);

test("greetings fit the hour and the day", () => {
  expect([2, 8, 14, 20, 23].map((hour) => periodOf(at(2, hour))))
    .toEqual(["night", "morning", "afternoon", "evening", "night"]);
  const titles = (now: Date) => greetings(now).map(([title]) => title);
  expect(titles(at(2, 8))).toContain("Good morning");
  expect(titles(at(2, 20)).includes("Good morning")).toBe(false);
  // 7 February 2026 is a Saturday.
  expect(titles(at(7, 9)).includes("Saturday night fever")).toBe(false);
  expect(titles(at(7, 21))).toContain("Saturday night fever");
});

test("no greeting comes twice in a row", () => {
  const first = greet(at(2, 8), () => 0);
  expect(greet(at(2, 8), () => 0).title === first.title).toBe(false);
  expect(first.when).toBe("Monday morning");
});
