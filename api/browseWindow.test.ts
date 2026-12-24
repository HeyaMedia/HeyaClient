import { expect, test } from "nsh/test";
import { endKeys, Window } from "./browseWindow";

const page = (from: number, count = 3) => Array.from({ length: count }, (_, i) => from + i);

test("the rows around a place stop at a page that is not loaded", () => {
  // Pages 0, 2 and 3 of three rows each; page 1 is a hole, and page 4 is the short last one.
  const rows = new Window<number>(
    14,
    new Map([[3, page(9)], [0, page(0)], [2, page(6)], [4, page(12, 2)]]),
    3,
  );
  expect(rows.loaded()).toEqual([0, 1, 2, 6, 7, 8, 9, 10, 11, 12, 13]);
  expect(rows.around(1)).toEqual({ start: 0, rows: [0, 1, 2] });
  expect(rows.around(10)).toEqual({ start: 6, rows: [6, 7, 8, 9, 10, 11, 12, 13] });
  expect(rows.around(4)).toEqual({ start: 4, rows: [] });
});

test("Home and End lead to the first and the last row, and an empty list stays", () => {
  let length = 0;
  const went: number[] = [];
  const press = endKeys(() => length, (index) => went.push(index));
  press({ key: "End" });
  length = 367_712;
  for (const key of ["End", "a", "Home"]) press({ key });
  expect(went).toEqual([367_711, 0]);
});
