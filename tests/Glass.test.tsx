// Menus and dialogs let the page show through, unless someone turns that off.
import { expect, test } from "nsh/test";
import {
  ink,
  pane,
  paneGlass,
  popupGlass,
  reduceTransparency,
  surface,
  systemSolid,
  transparency,
} from "../theme";

test("the solid end of the slider makes every pane solid", () => {
  transparency.set(0);
  for (const kind of ["menu", "panel", "dialog", "bar"] as const) {
    expect(pane(kind).backgroundColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(pane(kind).backdropFilter).toBe("none");
  }
  expect(popupGlass()).toBe(undefined);
  transparency.set(50);
  // A see-through pane always blurs: without it, text on it is hard to read.
  for (const kind of ["menu", "panel", "dialog", "bar"] as const) {
    const { backgroundColor, backdropFilter } = pane(kind);
    expect(String(backgroundColor).length === 9).toBe(backdropFilter !== "none");
  }
});

test("the system's reduced transparency wins over the slider", () => {
  transparency.set(100);
  systemSolid.set(true);
  expect(reduceTransparency()).toBe(true);
  systemSolid.set(false);
  expect(reduceTransparency()).toBe(false);
  transparency.set(50);
});

const linear = (c: number) => c <= 10 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4;
const light = (rgb: number[]) =>
  rgb.map(linear).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const channels = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));

test("quiet text keeps 4.5:1 up to the default and 3:1 beyond it, over a white page and over a black one", () => {
  for (const tone of ["dark", "midnight", "dim", "light"] as const) {
    surface.set(tone);
    const paper = tone === "light";
    for (let step = 5; step <= 100; step += 5) {
      transparency.set(step);
      for (const kind of ["menu", "panel", "bar"] as const) {
        const glass = paneGlass()[kind];
        const color = String(pane(kind).backgroundColor);
        const tint = parseInt(glass.tint, 16) / 255;
        const [contrast, brightness] = [/contrast\(([\d.]+)\)/, /brightness\(([\d.]+)\)/]
          .map((part) => Number(part.exec(glass.filter)![1]));
        const behind = 255 *
          Math.min(1, brightness * (contrast * ((paper ? 0 : 1) - 0.5) + 0.5));
        const ground = channels(color).map((c) => c * tint + behind * (1 - tint));
        const [a, b] = [light(ground), light(channels(ink.muted))];
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 4.45 - 1.5 * Math.max(0, step - 50) / 50) {
          throw new Error(`${tone} ${kind} at ${step}: ${ratio.toFixed(2)}`);
        }
      }
    }
  }
  surface.set("dark");
  transparency.set(50);
});
