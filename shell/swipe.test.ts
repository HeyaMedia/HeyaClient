import { expect, test } from "nsh/test";
import { swipeHistory, swipePause } from "./swipe";

test("only deliberate precise gestures navigate, once per swipe", () => {
  let t = 1000;
  const moves: string[] = [];
  const onWheel = swipeHistory(
    () => moves.push("back"),
    () => moves.push("forward"),
    () => t,
  );
  const move = (x: number, y = 0, rail = false) => {
    t += 10;
    onWheel({ deltaMode: "points", delta: { x, y } }, rail);
  };
  for (let n = 0; n < 28; n++) move(-15);
  expect(moves).toEqual(["back"]);
  t += swipePause + 1;
  move(150, 90);
  t += swipePause + 1;
  move(-60, 0, true);
  move(-200);
  t += swipePause + 1;
  onWheel({ deltaMode: "lines", delta: { x: 200, y: 0 } });
  expect(moves).toEqual(["back"]);
  move(125);
  expect(moves).toEqual(["back", "forward"]);
});
