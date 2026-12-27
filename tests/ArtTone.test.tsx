// What the buttons of a page take from its picture, and that their text stays readable.
import { expect, test } from "nsh/test";
import { accentColors, channels, vividOf } from "../theme";

const light = (color: string) => {
  const [r, g, b] = channels(color).map((c) => {
    const part = c / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

test("the real colors of a picture count, and grey or black ones do not", () => {
  expect(vividOf(["#808284", "#0a0000", "#8a4b2c", "#2040ff"])).toEqual(["#8a4b2c", "#2040ff"]);
  expect(vividOf(["#808080", "#111111", "#ffffff"])).toEqual([]);
  expect(vividOf([])).toEqual([]);
});

test("text on a main button stays readable in every color, pale or strong", () => {
  const poor: string[] = [];
  for (let hue = 0; hue < 360; hue += 10) {
    const [r, g, b] = [0, 8, 4].map((n) => {
      const k = (n + hue / 30) % 12;
      const part = 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(part * 255).toString(16).padStart(2, "0");
    });
    for (const strength of [0.5, 1]) {
      const { dark, paper } = accentColors(`#${r}${g}${b}`, strength);
      if (contrast(dark.accent, dark.onPrimary) < 4.5) poor.push(`dark ${hue} ${strength}`);
      if (contrast(paper.accent, "#ffffff") < 4.5) poor.push(`light ${hue} ${strength}`);
      // The sign on the play button is a shape, which needs less than text.
      if (contrast(dark.primary, dark.onPrimary) < 3) poor.push(`dark sign ${hue} ${strength}`);
      if (contrast(paper.primary, "#ffffff") < 3) poor.push(`light sign ${hue} ${strength}`);
    }
  }
  expect(poor).toEqual([]);
});
