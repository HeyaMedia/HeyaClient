import { expect, open, test } from "nsh/test";

test("the sample library offers its own letters in title order", async () => {
  const app = await open("./App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: { "heya.mode": "fixtures" },
  });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.waitFor("id:letter-rail");
  const letters = (node: { label?: string | null; children?: unknown[] }): string[] =>
    node.label?.startsWith("Jump to ")
      ? [node.label.slice(8)]
      : ((node.children ?? []) as { label?: string }[]).flatMap((c) => letters(c));
  const shown = letters(app.accessibility("id:letter-rail")!);
  expect(shown.length).toBeGreaterThan(1);
  expect([...shown].sort()).toEqual(shown);
  // The last letter jumps to a title that starts with it.
  const last = shown.at(-1)!;
  await app.press("label:Jump to " + last);
  expect(app.texts().some((t) => t.startsWith(last))).toBe(true);
});
