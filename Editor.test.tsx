import { expect, open, test } from "nsh/test";
import { editorNetwork, episodeId, film, firstSeason, show } from "./fixtures/editor";
import { signedInStorage } from "./fixtures/server";

const start = async (id: string, size = { width: 1360, height: 890 }) => {
  const app = await open("./testing/EditorApp.tsx", {
    ...size,
    network: editorNetwork(),
    storage: signedInStorage,
  });
  await app.waitFor("id:open-" + id);
  await app.press("id:open-" + id);
  await app.waitFor("id:edit-title");
  return app;
};
type App = Awaited<ReturnType<typeof start>>;
const patches = (app: App) =>
  app.requests().filter((r) => r.method === "PATCH").map((r) => JSON.parse(r.body!).fields);
const chosen = (app: App, id: string) => app.accessibility("id:tree-" + id)?.selected === true;

test("an episode opens in the tree of its show, and Save and next goes on", async () => {
  const app = await start(episodeId(1, 2));
  expect(chosen(app, episodeId(1, 2))).toBe(true);
  expect(app.shows("id:tree-" + episodeId(1, 4))).toBe(true);
  // The second season is closed until someone opens it.
  expect(app.shows("id:tree-" + episodeId(2, 1))).toBe(false);

  await app.press("id:reset-overview");
  await app.type("id:edit-title", " (new)");
  await app.press("id:save-next");
  await app.waitUntil(() => chosen(app, episodeId(1, 3)));
  expect(patches(app)).toEqual([
    { title: "It Didn't Have to Be Magic... (new)", overview: null },
  ]);
  // The tree shows the new name.
  await app.waitUntil(() => app.texts().includes("2. It Didn't Have to Be Magic... (new)"));
  // Next also goes over the end of a season.
  await app.press("id:save-next");
  await app.waitUntil(() => chosen(app, episodeId(1, 4)));
  await app.press("id:save-next");
  await app.waitUntil(() => chosen(app, episodeId(2, 1)));
});

test("a change stays while other rows are open, and closing asks", async () => {
  const app = await start(show);
  await app.type("id:edit-title", "!");
  await app.press("id:tree-" + firstSeason);
  await app.waitUntil(() => app.texts().includes("Season  ·  Frieren: Beyond Journey's End"));
  expect(patches(app)).toEqual([]);
  await app.press("id:tree-" + show);
  await app.waitFor("text:1 change not saved");
  await app.press("id:close-edit");
  await app.waitFor("id:discard-changes");
  await app.press("id:discard-keep");
  await app.press("id:edit-undo");
  await app.waitUntil(() => !app.shows("id:edit-undo"));
  await app.press("id:close-edit");
  await app.waitUntil(() => !app.shows("id:edit-title"));
});

test("artwork is one kind at a time, and more shows on request", async () => {
  const app = await start(film);
  // A movie has no tree.
  expect(app.shows("id:editor-tree")).toBe(false);
  await app.press("id:edit-tab-artwork");
  await app.waitFor("id:picture-poster-0");
  expect(app.shows("id:picture-poster-8")).toBe(false);
  expect(app.shows("id:picture-backdrop-0")).toBe(false);
  await app.press("id:artwork-slot-backdrop");
  await app.waitFor("id:picture-backdrop-3");
  await app.press("id:picture-backdrop-3");
  await app.waitFor("id:automatic-backdrop");
  await app.press("id:artwork-more");
  await app.waitFor("id:picture-backdrop-8");
});

test("a narrow window shows the item first and the tree on request", async () => {
  const app = await start(episodeId(1, 2), { width: 640, height: 700 });
  expect(app.shows("id:editor-tree")).toBe(false);
  await app.press("id:edit-list");
  await app.press("id:tree-" + episodeId(1, 1));
  await app.waitUntil(() => !app.shows("id:editor-tree") && app.shows("id:edit-title"));
  expect(app.texts()).toContain("1. The Journey's End");
});
