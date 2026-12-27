import { expect } from "nsh/test";
import type { User } from "../../api/types";
import type { ReadingObservation, ServerDetail, ServerItem } from "../../api/library";
import { seededItem, serverApp, serverRequest, serverTest } from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
const tokenOf = (app: App) => app.storage()["heya.token"];
const place = (app: App) => app.accessibility("id:reader-place")?.name ?? "";
const bookPath = (name: string) => "/v1/items/" + seededItem(name);
const thirdChapter = "OEBPS/text/chapter03.xhtml";

async function openDetail(app: App, name: string) {
  await app.waitFor("id:tab-Books");
  await app.press("id:tab-Books");
  await app.waitFor("id:side-Library");
  await app.press("id:side-Library");
  await app.waitFor("id:result-" + seededItem(name));
  await app.press("id:result-" + seededItem(name));
  await app.waitFor("id:read");
}

async function detail(path: string, app: App) {
  const result = await serverRequest<ServerDetail>("GET", path, tokenOf(app));
  expect(result.status).toBe(200);
  return result.data.item;
}

function observations(app: App, path: string): ReadingObservation[] {
  return app.requests()
    .filter((r) => r.method === "PUT" && new URL(r.url).pathname === path + "/progress")
    .map((r) => JSON.parse(r.body!));
}

serverTest("The EPUB reader saves its chapter resource and reopens at the same place", async () => {
  const app = await serverApp();
  const path = bookPath("reader-epub");
  const initial = await detail(path, app);
  expect(initial.reader?.format).toBe("epub");
  await openDetail(app, "reader-epub");
  await app.press("id:read");
  await app.waitUntil(() => place(app).includes("Chapter 1"));
  expect(
    app.requests().some((r) =>
      new URL(r.url).pathname === `/v1/files/${initial.reader!.file_id}/content`
    ),
  ).toBe(true);
  await app.press("id:reader-panel");
  await app.press("id:toc-2");
  await app.press("id:close-panel");
  await app.waitUntil(() => place(app).includes("Chapter 3") && place(app).includes("page 1 of"));
  await app.press("id:turn-next");
  await app.waitUntil(() => place(app).includes("page 2 of"));
  const at = place(app);
  await app.press("id:close-book");
  await app.waitUntil(() =>
    observations(app, path).some((o) =>
      o.locator?.href === thirdChapter && o.locator.progression > 0
    )
  );
  const observation = observations(app, path).at(-1)!;
  expect(observation).toMatchObject({
    unit: "chapter",
    position: 2,
    file_id: initial.reader!.file_id,
    locator: { href: thirdChapter },
  });
  expect(observation.locator!.progression).toBeGreaterThan(0);
  expect(observation.locator!.progression).toBeLessThan(1);
  expect(Number.isFinite(Date.parse(observation.observed_at))).toBe(true);
  expect("finished" in observation).toBe(false);
  // The app's request may still be on its way.
  let saved = await detail(path, app);
  for (let i = 0; i < 40 && saved.position !== 2; i++) {
    await app.wait(100);
    saved = await detail(path, app);
  }
  expect(saved).toMatchObject({
    position: 2,
    unit: "chapter",
    locator: { href: thirdChapter },
    finished: false,
  });
  expect(Math.abs(saved.locator!.progression - observation.locator!.progression)).toBeLessThan(
    1e-8,
  );
  expect(saved.progress_fraction!).toBeGreaterThan(0);
  expect(saved.progress_fraction!).toBeLessThan(1);

  await app.waitFor("id:read");
  await app.waitFor("text:CHAPTER 3");
  // The place shows at once. The button follows with the server's next answer.
  await app.waitUntil(() => !!app.accessibility("id:read")?.name?.includes("Continue reading"));
  await app.press("id:read");
  await app.waitUntil(() => place(app) === at);
  expect(app.shows("text:" + Math.round(saved.progress_fraction! * 100) + "%")).toBe(true);
  await app.press("id:close-book");
}, 45000);

serverTest(
  "PDF progress uses one-based pages and preserves the server's unfinished state at the last page",
  async () => {
    const app = await serverApp();
    const path = bookPath("reader-pdf");
    const book = await detail(path, app);
    expect(book.reader?.format).toBe("pdf");
    expect(book.pages).toBe(5);
    await openDetail(app, "reader-pdf");
    await app.press("id:read");
    await app.waitUntil(() => app.shows("id:reader-notice") || place(app).includes("Page 1 of 5"));
    if (app.shows("id:reader-notice")) {
      expect(app.texts()).toContain("PDF pages show in the macOS app.");
      const saved = await serverRequest<ServerItem>(
        "PUT",
        path + "/progress?return_item=true",
        tokenOf(app),
        {
          unit: "page",
          position: 5,
          file_id: book.reader!.file_id,
          observed_at: new Date().toISOString(),
        },
      );
      expect(saved.status).toBe(200);
      expect(saved.data).toMatchObject({
        unit: "page",
        position: 5,
        progress_fraction: 1,
        finished: false,
      });
      return;
    }
    for (let page = 2; page <= 5; page++) {
      await app.press("id:turn-next");
      await app.waitUntil(() => place(app) === `Page ${page} of 5`);
    }
    await app.press("id:close-book");
    await app.waitUntil(() => observations(app, path).some((o) => o.position === 5));
    const sent = observations(app, path).at(-1)!;
    expect(sent).toMatchObject({ unit: "page", position: 5, file_id: book.reader!.file_id });
    expect("finished" in sent).toBe(false);
    expect(await detail(path, app)).toMatchObject({
      unit: "page",
      position: 5,
      progress_fraction: 1,
      finished: false,
    });
    await app.waitFor("id:read");
    await app.press("id:read");
    await app.waitUntil(() => place(app) === "Page 5 of 5");
    await app.press("id:close-book");
  },
  45000,
);

serverTest(
  "Revoking the Shelf grant after opening details prevents the reader from getting the file",
  async () => {
    const app = await serverApp();
    const admin = await serverApp("./App.tsx", { account: "admin" });
    const adminToken = tokenOf(admin);
    admin.dispose();
    const path = bookPath("reader-epub");
    const book = await detail(path, app);
    await openDetail(app, "reader-epub");
    const users = await serverRequest<User[]>("GET", "/v1/admin/users", adminToken);
    const viewer = users.data.find((u) => u.username === app.storage()["heya.username"])!;
    expect(viewer.library_ids).toContain(book.library_id);
    const userPath = "/v1/admin/users/" + viewer.id;
    const revoked = await serverRequest("PATCH", userPath, adminToken, {
      library_ids: viewer.library_ids.filter((id) => id !== book.library_id),
    });
    expect(revoked.status).toBe(204);
    try {
      await app.press("id:read");
      await app.waitFor("id:reader-notice");
      expect(app.texts().some((text) => text.includes("HTTP 404"))).toBe(true);
      expect(app.requests().some((r) => new URL(r.url).pathname.endsWith("/content"))).toBe(false);
      expect(observations(app, path)).toEqual([]);
    } finally {
      expect(
        (await serverRequest("PATCH", userPath, adminToken, { library_ids: viewer.library_ids }))
          .status,
      ).toBe(204);
    }
  },
  45000,
);

async function opened(app: App, name: string) {
  await openDetail(app, name);
  await app.press("id:read");
  await app.waitFor("id:reader-place", { timeout: 15000 });
}
const until = (app: App, text: string) =>
  app.waitUntil(() => place(app).includes(text), { timeout: 10000 });

serverTest("A comic turns single pages and spreads, left to right and right to left", async () => {
  const app = await serverApp();
  await opened(app, "reader-comic");
  await until(app, "Page 1 of 8");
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

serverTest(
  "The EPUB reader keeps a bookmark, and its text follows the display choices",
  async () => {
    const app = await serverApp();
    await opened(app, "reader-epub");
    await app.press("id:reader-panel");
    await app.press("id:toc-2");
    await until(app, "Chapter 3  ·  page 1 of");
    await app.keyboard.press("space");
    await until(app, "page 2 of");
    await app.keyboard.press("shift+space");
    await until(app, "page 1 of");

    await app.press("id:reader-bookmark");
    expect(app.accessibility("id:reader-bookmark")?.name).toBe("Remove bookmark");
    await app.press("id:panel-bookmarks");
    expect(app.texts().some((text) => text.startsWith("Chapter 3 ·"))).toBe(true);

    await app.press("id:panel-display");
    await app.press("id:theme-sepia");
    expect(app.accessibility("id:theme-sepia")?.selected).toBe(true);
    const size = () =>
      Number(app.texts().find((t) => t.startsWith("TEXT SIZE"))?.match(/\d+/)?.[0]);
    const before = size();
    await app.press("id:text-larger");
    expect(size()).toBeGreaterThan(before);
    await app.press("id:layout-scroll");
    await until(app, "chapter 3 of 3");
    await app.keyboard.press("left");
    await until(app, "Chapter 2");
  },
);

serverTest("A PDF jumps to a page, zooms and keeps a bookmark where PDFKit runs", async () => {
  const app = await serverApp();
  await openDetail(app, "reader-pdf");
  await app.press("id:read");
  await app.waitUntil(() => app.shows("id:reader-place") || app.shows("id:reader-notice"), {
    timeout: 15000,
  });
  if (app.shows("id:reader-notice")) return;
  // Another test may have read to the end.
  await app.keyboard.press("home");
  await until(app, "Page 1 of 5");
  await app.keyboard.press("pagedown");
  await until(app, "Page 2 of 5");
  await app.clear("id:page-jump");
  await app.type("id:page-jump", "4");
  await app.submit("id:page-jump");
  await until(app, "Page 4 of 5");
  await app.press("id:zoom-in");
  expect(app.texts()).toContain("125%");
  await app.press("id:reader-panel");
  await app.press("id:thumb-2");
  await until(app, "Page 3 of 5");
  await app.press("id:reader-bookmark");
  await app.press("id:panel-bookmarks");
  expect(app.texts()).toContain("Page 3");
});
