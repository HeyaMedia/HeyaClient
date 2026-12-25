// Menus and dialogs let the page show through, unless someone turns that off.
import { expect, test } from "nsh/test";
import { pane, popupGlass, reduceTransparency } from "./theme";

test("Reduce transparency makes every pane solid", () => {
  reduceTransparency.set(true);
  for (const kind of ["menu", "panel", "dialog", "bar"] as const) {
    expect(pane(kind).backgroundColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(pane(kind).backdropFilter).toBe("none");
  }
  expect(popupGlass()).toBe(undefined);
  reduceTransparency.set(false);
  // A see-through pane always blurs: without it, text on it is hard to read.
  for (const kind of ["menu", "panel", "dialog", "bar"] as const) {
    const { backgroundColor, backdropFilter } = pane(kind);
    expect(String(backgroundColor).length === 9).toBe(backdropFilter !== "none");
  }
});
