import { expect, test } from "nsh/test";
import { open } from "./fixtures/launch";

test("a menu opens at the chosen row and follows the keyboard", async () => {
  const app = await open("./testing/MenuApp.tsx", { width: 900, height: 700 });
  const chosen = () => app.texts()[0];
  await app.press("id:sound");
  await app.waitFor("id:choice-Danish");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  await app.waitUntil(() => chosen() === "Sound da, episode 17");
  expect(app.shows("id:choice-Danish")).toBe(false);

  await app.press("id:episodes");
  await app.waitFor("id:choice-Chapter 17");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  await app.waitUntil(() => chosen() === "Sound da, episode 18");

  await app.press("id:episodes");
  await app.waitFor("id:choice-Chapter 18");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:choice-Chapter 18"));
  expect(chosen()).toBe("Sound da, episode 18");
});

test("a long menu is searched, and Return takes what was found", async () => {
  const app = await open("./testing/MenuApp.tsx", { width: 900, height: 700 });
  await app.press("id:sound");
  await app.waitFor("id:choice-Danish");
  expect(app.shows("id:menu-search")).toBe(false);
  await app.keyboard.press("escape");

  await app.press("id:episodes");
  await app.press("id:menu-search");
  await app.waitFor("id:menu-query");
  await app.type("id:menu-query", "e09");
  await app.waitUntil(() => !app.shows("id:choice-Chapter 17"));
  expect(app.shows("id:choice-Chapter 9")).toBe(true);
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.texts()[0] === "Sound en, episode 9");
  // The next time it starts with the whole list.
  await app.press("id:episodes");
  await app.waitFor("id:menu-search");
  expect(app.shows("id:choice-Chapter 9")).toBe(true);
});
