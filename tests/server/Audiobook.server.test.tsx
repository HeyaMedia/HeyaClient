import { eventually } from "../support/progress";
import { expect } from "nsh/test";
import type { BrowsePage } from "../../api/catalog";
import type { ChapterPage, ChapterRecord, ServerDetail, ServerItem } from "../../api/library";
import { opId, type ProfileEntries, type QueueEntry } from "../../api/profile";
import { seededItem, serverApp, serverRequest, serverTarget, serverTest } from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
const tokenOf = (app: App) => app.storage()["heya.token"];
const bookPath = (name: string) => `/v1/items/${seededItem(name)}`;

async function chapters(path: string, token: string, offset = 0, limit = 30) {
  const result = await serverRequest<ChapterPage>(
    "GET",
    `${path}/chapters?offset=${offset}&limit=${limit}`,
    token,
  );
  expect(result.status).toBe(200);
  return result.data;
}

async function progress(
  path: string,
  token: string,
  chapter: ChapterRecord,
  position: number,
  finished = false,
) {
  const result = await serverRequest<ServerItem>(
    "PUT",
    path + "/progress?return_item=true",
    token,
    {
      chapter_id: chapter.id,
      unit: "ms",
      position,
      finished,
      observed_at: new Date().toISOString(),
    },
  );
  expect(result.status).toBe(200);
  return result.data;
}

async function detail(path: string, token: string) {
  const result = await serverRequest<ServerDetail>("GET", path, token);
  expect(result.status).toBe(200);
  return result.data.item;
}

async function openBook(app: App, name: string) {
  await app.waitFor("id:tab-Books");
  await app.press("id:tab-Books");
  await app.waitFor("id:side-Audiobooks");
  await app.press("id:side-Audiobooks");
  await app.waitFor("id:audiobook-" + seededItem(name));
  await app.press("id:audiobook-" + seededItem(name));
  await app.waitFor("id:audiobook-play");
}

const matching = (app: App, method: string, path: string) =>
  app.requests().filter((r) => r.method === method && new URL(r.url).pathname === path);

serverTest(
  "Audiobook progress resumes the server's chapter after reopening in a new client",
  async () => {
    const name = "the-hobbit-audio";
    const path = bookPath(name);
    const first = await serverApp("./tests/support/MutedApp.tsx", { account: "admin" });
    const token = tokenOf(first);
    const page = await chapters(path, token, 1, 1);
    expect(page.total).toBe(3);
    expect(page.next_offset).toBe(2);
    const [chapter] = page.items;
    expect(chapter.number).toBe(2);
    const saved = await progress(path, token, chapter, 31000);
    expect(saved.next).toMatchObject({
      id: chapter.id,
      file_id: chapter.file_id,
      number: 2,
      position: 31000,
      unit: "ms",
    });
    first.dispose();

    const reopened = await serverApp("./tests/support/MutedApp.tsx", { account: "admin" });
    await openBook(reopened, name);
    expect(reopened.accessibility("id:audiobook-play")?.name).toContain("Resume chapter 2");
    await reopened.waitFor("text:AT 0:31");
    expect(reopened.shows("text:" + chapter.title)).toBe(true);
    await reopened.press("id:audiobook-play");
    await reopened.waitUntil(() => matching(reopened, "POST", "/v1/play/audio").length > 0);
    const start = matching(reopened, "POST", "/v1/play/audio")[0];
    expect(JSON.parse(start.body!)).toMatchObject({
      item: seededItem(name),
      intent: "resume",
      member: chapter.id,
    });
    await reopened.waitFor("text:CHAPTER 2 OF 3", { timeout: 10000 });
    if (serverTarget() === "macos") {
      await reopened.waitFor("id:audio-opening", { state: "gone" });
      if (reopened.shows("text:Audio playback needs a desktop audio output.")) {
        console.log(
          "Audio output unavailable on this macOS host. The mocked transport test covers the client progress body.",
        );
      } else {
        await reopened.press("id:skip-forward");
        await reopened.press("id:play-pause");
        await reopened.waitUntil(() =>
          matching(reopened, "PUT", path + "/progress").some((r) =>
            JSON.parse(r.body!).position >= 60000
          )
        );
        const write = matching(reopened, "PUT", path + "/progress").at(-1)!;
        expect(new URL(write.url).search).toBe("?return_item=true");
        expect(JSON.parse(write.body!)).toMatchObject({
          chapter_id: chapter.id,
          unit: "ms",
          finished: false,
        });
      }
    }
    await reopened.press("id:stop");
  },
  45000,
);

serverTest(
  "Finishing one audiobook chapter keeps the book unfinished and its row can be marked both ways",
  async () => {
    const name = "the-martian-audio";
    const app = await serverApp("./tests/support/MutedApp.tsx", { account: "admin" });
    const token = tokenOf(app);
    const path = bookPath(name);
    const [first, second] = (await chapters(path, token)).items;
    const book = await progress(path, token, first, first.duration_ms!, true);
    expect(book).toMatchObject({
      finished: false,
      watched_count: 1,
      total_count: 2,
      next: { id: second.id },
    });
    await openBook(app, name);
    await app.waitFor("label:Chapters: 2, 1 played");
    await app.scroll("id:page", 450);
    await app.waitFor("id:played-" + first.id);
    expect(app.accessibility("id:played-" + first.id)?.selected).toBe(true);
    await app.press("id:played-" + first.id);
    await app.waitUntil(() => app.accessibility("id:played-" + first.id)?.selected === false);
    expect((await detail(path, token)).watched_count).toBe(0);
    await app.press("id:played-" + first.id);
    await app.waitUntil(() => app.accessibility("id:played-" + first.id)?.selected === true);
    expect((await detail(path, token)).finished).toBe(false);
    expect(matching(app, "PUT", path + "/watched").map((r) => JSON.parse(r.body!))).toEqual([
      { chapter_id: first.id, finished: false },
      { chapter_id: first.id, finished: true },
    ]);
  },
  45000,
);

serverTest("Mark book played and Play from start each offer server Undo", async () => {
  const name = "the-martian-audio";
  const path = bookPath(name);
  const app = await serverApp("./tests/support/MutedApp.tsx", { account: "admin" });
  const token = tokenOf(app);
  const [first, second] = (await chapters(path, token)).items;
  await progress(path, token, second, 17000);
  await openBook(app, name);
  await app.press("id:audiobook-mark-played");
  await app.waitFor("text:Marked audiobook played.");
  expect(app.shows("label:Chapters: 2, 2 played")).toBe(true);
  expect((await detail(path, token)).next).toMatchObject({ id: first.id, position: 0 });
  await app.press("label:Undo");
  await app.waitFor("text:AT 0:17");
  expect((await chapters(path, token)).items[1].resume_position).toBe(17000);

  // Without a sound output, the notice about that takes the place of the next message.
  if (serverTarget() !== "macos") return;
  await app.press("id:audiobook-restart");
  await app.waitFor("text:Reset audiobook progress.");
  await app.press("label:Undo");
  await app.waitUntil(() => matching(app, "POST", path + "/watched/undo").length === 2);
  await app.waitUntil(() => matching(app, "GET", path).length > 1);
  expect((await chapters(path, token)).items[1].resume_position).toBe(17000);
  expect(matching(app, "PUT", path + "/watched").map((r) => JSON.parse(r.body!))).toEqual([
    { finished: true },
    { finished: false },
  ]);
  expect(
    matching(app, "POST", path + "/watched/undo").every((r) =>
      /^[\da-f-]{36}$/.test(JSON.parse(r.body!).undo)
    ),
  ).toBe(true);
  await app.press("id:stop");
}, 45000);

serverTest(
  "An account without the audiobook grant cannot read chapters or write progress",
  async () => {
    const app = await serverApp();
    const path = bookPath("the-hobbit-audio");
    const token = tokenOf(app);
    expect((await serverRequest("GET", path + "/chapters?offset=0&limit=1", token)).status).toBe(
      404,
    );
    expect(
      (await serverRequest("PUT", path + "/progress?return_item=true", token, {
        chapter_id: seededItem("the-hobbit-audio"),
        position: 1000,
        unit: "ms",
        observed_at: new Date().toISOString(),
      })).status,
    ).toBe(404);
    expect(
      (await serverRequest("PUT", path + "/watched?return_item=true", token, { finished: true }))
        .status,
    ).toBe(404);
    await app.waitFor("id:tab-Books");
    await app.press("id:tab-Books");
    expect(app.shows("id:audiobook-" + seededItem("the-hobbit-audio"))).toBe(false);
  },
);

serverTest("Audiobook Play next and saved bookmarks identify the individual chapter", async () => {
  const name = "the-hobbit-audio";
  const app = await serverApp("./tests/support/MutedApp.tsx", { account: "admin" });
  const token = tokenOf(app);
  const path = bookPath(name);
  const [first, , last] = (await chapters(path, token)).items;
  await progress(path, token, first, 23000);
  await openBook(app, name);
  await app.waitFor("text:AT 0:23");
  await app.press("id:audiobook-play");
  await app.waitFor("id:audiobook-bookmark");
  await app.press("id:audiobook-bookmark");
  await app.scroll("id:page", 450);
  await app.waitFor("id:next-" + last.id);
  await app.press("id:next-" + last.id);
  await app.press("id:open-queue");
  await app.waitFor("id:queue-row-0");
  expect(app.accessibility("id:queue-remove-0")?.name).toContain(last.title);
  await app.waitUntil(() =>
    matching(app, "POST", "/v1/profile/queue/ops").some((r) => {
      const operation = JSON.parse(r.body!);
      return operation.op === "insert_next" && operation.items[0] === last.id;
    })
  );
  await app.press("id:close-queue");
  await app.press("id:stop");

  const bookmarkPath = "/v1/profile/audio_bookmarks";
  // The app may still be saving: ask the server until it has the bookmark.
  let mark: [string, ProfileEntries<"audio_bookmarks">[string]] | undefined;
  await eventually(async () => {
    const bookmarks = await serverRequest<{ entries: ProfileEntries<"audio_bookmarks"> }>(
      "GET",
      bookmarkPath,
      token,
    );
    mark = Object.entries(bookmarks.data.entries).find(([, value]) => value.item === first.id);
    return !!mark;
  });
  const [key, bookmark] = mark!;
  const reopened = await serverApp("./tests/support/MutedApp.tsx", { account: "admin" });
  expect(bookmark).toMatchObject({ item: first.id, parent: seededItem(name), title: first.title });
  expect(Number.isInteger(bookmark.at)).toBe(true);
  expect(bookmark.at).toBeGreaterThanOrEqual(23);
  await openBook(reopened, name);
  await reopened.scroll("id:page", 1100);
  await reopened.waitFor("id:bookmark-" + key);
  expect(reopened.accessibility("id:bookmark-" + key)?.name).toContain(first.title);
}, 60000);

serverTest(
  "Two sessions resolve audiobook chapters and resume the selected chapter at its saved position",
  async () => {
    const first = await serverApp("./tests/support/MutedApp.tsx", { account: "admin" });
    const token = tokenOf(first);
    const hobbit = bookPath("the-hobbit-audio");
    const martian = bookPath("the-martian-audio");
    const [picked, middle, later] = (await chapters(hobbit, token)).items;
    const [, next] = (await chapters(martian, token)).items;
    await progress(hobbit, token, picked, 37000);
    const ids = [picked.id, next.id, next.id, later.id];
    const resolved = await serverRequest<BrowsePage>("POST", "/v1/browse/resolve", token, { ids });
    expect(resolved.status).toBe(200);
    expect(resolved.data.shelves.results).toEqual(ids);
    expect(resolved.data.chapters?.length).toBe(3);

    const path = "/v1/profile/queue";
    type StoredQueue = { revision: string; entries: { active?: QueueEntry } };
    const savedQueue = (app: App) =>
      serverRequest<StoredQueue>("GET", path + "?format=operations", tokenOf(app));
    await openBook(first, "the-hobbit-audio");
    await first.waitFor("text:AT 0:37");
    await first.press("id:audiobook-play");
    await first.waitUntil(() =>
      matching(first, "POST", path + "/ops").some((r) => JSON.parse(r.body!).op === "replace")
    );
    const deadline = Date.now() + 10000;
    let before = await savedQueue(first);
    while (before.data.entries.active?.items[1] !== middle.id) {
      if (Date.now() > deadline) {
        throw new Error("The first session did not share its audiobook queue");
      }
      await first.wait(220);
      before = await savedQueue(first);
    }
    expect(
      (await serverRequest("POST", path + "/ops", token, {
        op_id: opId(),
        op: "replace",
        items: ids,
        index: 0,
        expected_revision: before.data.revision,
      })).status,
    ).toBe(200);
    async function checkQueue(app: App) {
      await app.press("id:open-queue");
      await app.waitUntil(
        () => app.shows("id:track-" + next.id) && app.shows("text:The Martian  ·  Andy Weir"),
        { timeout: 15000 },
      );
      expect(app.accessibility("id:queue-remove-0")?.name).toContain(next.title);
      expect(app.accessibility("id:queue-remove-1")?.name).toContain(later.title);
      expect(app.shows("id:queue-row-2")).toBe(false);
      expect(app.shows("text:The Hobbit  ·  J.R.R. Tolkien")).toBe(true);
      await app.press("id:stop");
    }
    await checkQueue(first);
    first.dispose();
    await progress(hobbit, token, picked, 37000);

    const second = await serverApp("./tests/support/MutedApp.tsx", { account: "admin" });
    const saved = await savedQueue(second);
    expect(saved.data.entries.active).toMatchObject({
      items: [picked.id, next.id, later.id],
      index: 0,
    });
    await second.waitFor("id:tab-Music");
    await second.press("id:tab-Music");
    await second.waitFor("id:play-pause", { timeout: 15000 });
    await second.press("id:play-pause");
    await second.waitUntil(() => matching(second, "POST", "/v1/play/audio").length > 0);
    expect(JSON.parse(matching(second, "POST", "/v1/play/audio")[0].body!)).toMatchObject({
      item: seededItem("the-hobbit-audio"),
      intent: "resume",
      member: picked.id,
    });
    expect(second.shows("text:0:37")).toBe(true);
    expect(second.shows("text:CHAPTER 1 OF 3")).toBe(true);
    await checkQueue(second);
  },
  60000,
);
