import { expect, open, test } from "./fixtures/launch";

type App = Awaited<ReturnType<typeof open>>;

async function read(app: App, id: string) {
  await app.press("id:tab-Books");
  await app.press("id:side-Public domain");
  await app.press("id:result-" + id);
  await app.press("id:read");
  await app.waitFor("id:reader-place", { timeout: 15000 });
}
const place = (app: App) => app.accessibility("id:reader-place")?.name ?? "";
async function until(app: App, text: string) {
  await app.waitUntil(() => place(app).includes(text), { timeout: 5000 });
}

test("an EPUB opens at its contents, turns pages, keeps a bookmark and resumes", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await read(app, "book-alice-in-wonderland");
  expect(place(app)).toContain("Cover");
  await app.press("id:reader-panel");
  await app.press("id:toc-3");
  await app.waitUntil(() =>
    app.texts().some((t) => t.startsWith("Alice was beginning to get very tired"))
  );
  await until(app, "CHAPTER I. Down the Rabbit-Hole  ·  page 1 of");
  await app.keyboard.press("space");
  await until(app, "page 2 of");
  await app.keyboard.press("shift+space");
  await until(app, "page 1 of");

  await app.press("id:reader-bookmark");
  expect(app.accessibility("id:reader-bookmark")?.name).toBe("Remove bookmark");
  await app.press("id:panel-bookmarks");
  expect(app.texts().some((t) => t.startsWith("CHAPTER I. Down the Rabbit-Hole ·"))).toBe(true);

  await app.press("id:panel-display");
  await app.press("id:theme-sepia");
  expect(app.accessibility("id:theme-sepia")?.selected).toBe(true);
  await app.press("id:text-larger");
  expect(app.texts()).toContain("TEXT SIZE  ·  20 PT");
  await app.press("id:layout-scroll");
  await until(app, "chapter 3 of 15");
  await app.keyboard.press("right");
  await until(app, "CHAPTER II. The Pool of Tears");

  await app.press("id:close-book");
  await app.press("id:tab-Books");
  await app.waitFor("id:reading-book-alice-in-wonderland");
  const resume = app.accessibility("id:reading-book-alice-in-wonderland")?.name ?? "";
  expect(resume).toMatch(/^Resume Alice's Adventures in Wonderland, \d+% · Chapter 4 of 15$/);
  await app.press("id:reading-book-alice-in-wonderland");
  await until(app, "CHAPTER II. The Pool of Tears");
  expect(app.requests()).toEqual([]);
});

test("a comic turns single pages and spreads, left to right and right to left", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await read(app, "book-little-nemo-1905");
  expect(place(app)).toBe("Page 1 of 8");
  await app.press("id:zone-right");
  await until(app, "Page 2 of 8");
  await app.keyboard.press("left");
  await until(app, "Page 1 of 8");
  await app.keyboard.press("right");
  await until(app, "Page 2 of 8");
  await app.press("id:spread-double");
  await until(app, "Pages 2–3 of 8");
  await app.keyboard.press("space");
  await until(app, "Pages 4–5 of 8");
  await app.press("id:direction-toggle");
  expect(app.accessibility("id:direction-toggle")?.selected).toBe(true);
  await app.keyboard.press("right");
  await until(app, "Pages 2–3 of 8");
  await app.keyboard.press("left");
  await until(app, "Pages 4–5 of 8");
  await app.keyboard.press("end");
  await until(app, "Page 8 of 8");
  await app.keyboard.press("home");
  await until(app, "Page 1 of 8");
  await app.press("id:spread-single");
  await app.press("id:strip-6");
  await until(app, "Page 7 of 8");
  await app.press("id:fit-width");
  expect(app.accessibility("id:fit-width")?.selected).toBe(true);
});

test("a PDF draws its pages where PDFKit runs, and shows the excerpt elsewhere", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Books");
  await app.press("id:side-Public domain");
  await app.press("id:result-book-gift-of-the-magi");
  await app.press("id:read");
  await app.waitUntil(() => app.shows("id:reader-place") || app.shows("id:reader-notice"), {
    timeout: 15000,
  });
  if (app.shows("id:reader-notice")) {
    expect(app.texts()).toContain(
      "PDF pages show in the macOS app. The excerpt shows here instead.",
    );
    return;
  }
  expect(place(app)).toBe("Page 1 of 9");
  await app.keyboard.press("pagedown");
  await until(app, "Page 2 of 9");
  await app.clear("id:page-jump");
  await app.type("id:page-jump", "7");
  await app.submit("id:page-jump");
  await until(app, "Page 7 of 9");
  await app.press("id:zoom-in");
  expect(app.texts()).toContain("125%");
  await app.press("id:reader-panel");
  await app.press("id:thumb-2");
  await until(app, "Page 3 of 9");
  await app.press("id:reader-bookmark");
  await app.press("id:panel-bookmarks");
  expect(app.texts()).toContain("Page 3");
});

test("a book without a file shows its excerpt", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  await app.press("id:tab-Books");
  await app.press("id:reading-book-weather-archive");
  expect(app.texts()).toContain("EXCERPT");
  expect(app.texts().some((t) => t.startsWith("The jar for Tuesday was warm."))).toBe(true);
});
