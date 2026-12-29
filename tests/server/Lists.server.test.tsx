// Named lists on a real Heya server: every edit is a profile operation, the
// server names, orders, counts and refuses, and the change feed carries
// edits between sessions.
import { expect } from "nsh/test";
import { opId } from "../../api/profile";
import { choose, isOn } from "../support/menu";
import {
  seededItem,
  serverApp,
  serverRequest,
  serverTarget,
  serverTest,
  setFaults,
} from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
type ListState = {
  revision: string;
  entries: Record<string, { name: string; items: string[]; count: number }>;
};
type Op = Record<string, unknown> & { op_id: string; op: string };

const slow = { timeout: 15000 };
const shows = (app: App, text: string) => app.texts().some((line) => line.includes(text));
const api = <T,>(app: App, method: string, path: string, body?: unknown) =>
  serverRequest<T>(method, path, app.storage()["heya.token"], body);
const lists = async (app: App) =>
  (await api<ListState>(app, "GET", "/v1/profile/lists?format=operations&limit=50")).data;
const named = async (app: App, name: string) =>
  Object.entries((await lists(app)).entries).find(([, list]) => list.name === name);
/** An edit from another device: the same account, straight to the server. */
const elsewhere = (app: App, body: Record<string, unknown>) =>
  api<{ id: string | null }>(app, "POST", "/v1/profile/lists/ops", { op_id: opId(), ...body });
const sent = (app: App) =>
  app
    .requests()
    .filter((r) => r.method === "POST" && new URL(r.url).pathname === "/v1/profile/lists/ops")
    .map((r) => JSON.parse(r.body ?? "{}") as Op);
/** Waits for a check against the server. */
async function eventually(check: () => Promise<boolean>, timeout = 15000) {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("The server never reached the expected state");
    await new Promise((done) => setTimeout(done, 250));
  }
}
const uuidv7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function overview(app: App) {
  await app.waitFor("id:profile", slow);
  await app.press("id:profile");
  await app.press("id:all-lists");
  await app.waitFor("id:new-list", slow);
}
async function createInDialog(app: App, name: string) {
  await app.press("id:new-list");
  await app.clear("id:list-name-input");
  await app.type("id:list-name-input", name);
  await app.press("id:list-form-save");
}
async function addFromCard(app: App, title: string, list: string) {
  await app.rightClick("id:result-" + title);
  // A platform host opens a submenu by its row; the headless engine by hovering it.
  await (serverTarget()
    ? app.press("id:action-Add to list…")
    : app.hover("id:action-Add to list…"));
  await app.waitFor("id:action-" + list);
  await app.press("id:action-" + list);
}

serverTest(
  "the server names lists, refuses bad names, and applies each edit and its Undo",
  async () => {
    const app = await serverApp();
    await overview(app);

    await createInDialog(app, "  Weekend ");
    await app.waitUntil(() => shows(app, "Created list “Weekend”"), slow);
    const [id] = (await named(app, "Weekend"))!;
    expect(id).toMatch(/^list-/);
    await app.waitFor("id:list-card-" + id, slow);
    const create = sent(app)[0];
    expect([create.op, create.name, create.items]).toEqual(["create", "  Weekend ", []]);
    expect(create.op_id).toMatch(uuidv7);

    // The server checks names; the dialog stays open with its answer.
    await createInDialog(app, "my list");
    await app.waitFor("id:list-form-error", slow);
    expect(shows(app, "The server refused this name.")).toBe(true);
    // The refusal is announced and read with its field.
    expect(app.accessibility("id:list-form-error")?.role).toBe("alert");
    await app.clear("id:list-name-input");
    await app.type("id:list-name-input", "WEEKEND");
    await app.press("id:list-form-save");
    await app.waitUntil(() => shows(app, "A list named “WEEKEND” already exists."), slow);
    expect(Object.keys((await lists(app)).entries)).toEqual([id]);
    await app.press("id:list-form-cancel");

    // Card menus add titles; the list page shows the server's rows and count.
    const first = seededItem("blade-runner");
    const second = seededItem("blade-runner-2049");
    await app.press("id:tab-Movies");
    await app.press("id:side-Library");
    await app.waitFor("id:result-" + second, slow);
    // The rules of a smart list decide what it holds, so the menu leaves it out.
    await elsewhere(app, { op: "create", name: "By rule", rules: { media: "movies", rules: [] } });
    await app.waitUntil(() => shows(app, "By rule"), slow);
    await app.rightClick("id:result-" + first);
    await (serverTarget()
      ? app.press("id:action-Add to list…")
      : app.hover("id:action-Add to list…"));
    await app.waitFor("id:action-Weekend");
    expect(app.shows("id:action-By rule")).toBe(false);
    await app.keyboard.press("escape");
    await app.keyboard.press("escape");
    await addFromCard(app, first, "Weekend");
    await app.waitUntil(() => shows(app, "to Weekend"), slow);
    await addFromCard(app, second, "Weekend");
    await eventually(async () => (await named(app, "Weekend"))?.[1].count === 2);
    await app.waitUntil(() => sent(app).filter((o) => o.op === "add").length === 2, slow);
    expect(sent(app).filter((o) => o.op === "add").map((o) => o.items)).toEqual([[first], [
      second,
    ]]);
    await app.press("id:profile");
    // The server can confirm both edits before the profile menu refreshes its count.
    await app.waitUntil(
      () => app.accessibility("id:profile-list-" + id)?.name === "Weekend, 2 titles",
      slow,
    );
    await app.press("id:profile-list-" + id);
    await app.waitFor("id:result-" + second, slow);
    expect(app.shows("id:result-" + first)).toBe(true);
    expect(shows(app, "2 TITLES")).toBe(true);

    // Undo puts a removed title back before the one that followed it.
    await app.press("id:remove-item-" + first);
    await app.waitFor("id:result-" + first, { ...slow, state: "gone" });
    await app.waitUntil(() => shows(app, "Removed Blade Runner from Weekend"), slow);
    await app.press("label:Undo");
    await app.waitUntil(() => sent(app).some((o) => o.op === "add" && o.before === second), slow);
    await app.waitFor("id:result-" + first, slow);
    await eventually(async () =>
      (await named(app, "Weekend"))![1].items.join() === [first, second].join()
    );

    await app.press("id:rename-list");
    await app.clear("id:list-name-input");
    await app.type("id:list-name-input", "Long weekend");
    await app.press("id:list-form-save");
    await app.waitUntil(() => shows(app, "Renamed list to “Long weekend”"), slow);
    expect((await lists(app)).entries[id].name).toBe("Long weekend");

    // Delete names the revision it saw. Undo makes a new list with the same titles.
    await app.press("id:delete-list");
    await app.press("id:confirm-action");
    await app.waitUntil(() => shows(app, "Deleted list “Long weekend”"), slow);
    const removal = sent(app).find((o) => o.op === "delete")!;
    expect(removal.expected_revision).toMatch(/^\d+$/);
    expect((await lists(app)).entries[id]).toBeUndefined();
    await app.press("label:Undo");
    await eventually(async () => !!(await named(app, "Long weekend")));
    const [restored, list] = (await named(app, "Long weekend"))!;
    expect(restored).not.toBe(id);
    expect(list.items).toEqual([first, second]);
  },
  90000,
);

serverTest("two sessions see each other's list edits through the change feed", async () => {
  const one = await serverApp();
  const two = await serverApp();
  await overview(one);
  await overview(two);
  await createInDialog(one, "Shared picks");
  await one.waitUntil(() => shows(one, "Created list “Shared picks”"), slow);
  const [id] = (await named(one, "Shared picks"))!;
  await two.waitFor("id:list-card-" + id, slow);

  await two.rightClick("id:list-card-" + id);
  await two.press("id:action-Rename…");
  await two.clear("id:list-name-input");
  await two.type("id:list-name-input", "Shared favorites");
  await two.press("id:list-form-save");
  await one.waitUntil(
    () => one.accessibility("id:list-card-" + id)?.name?.startsWith("Shared favorites") ?? false,
    slow,
  );
  // Each session follows the account's cursor, not a section poll.
  const feed = one.requests().map((r) => new URL(r.url)).filter((u) =>
    u.pathname === "/v1/profile/changes"
  );
  expect(feed[0].searchParams.has("since")).toBe(false);
  expect(feed.at(-1)!.searchParams.get("since")).toMatch(/^[0-9a-f-]{36}$/);
  expect(one.requests().some((r) => r.method === "PATCH")).toBe(false);

  await elsewhere(one, { op: "add", id, items: [seededItem("zebra")] });
  await two.waitUntil(
    () => two.accessibility("id:list-card-" + id)?.name === "Shared favorites, 1 title",
    slow,
  );
}, 60000);

serverTest("a guarded delete is reviewed after another device changed the lists", async () => {
  const app = await serverApp();
  const first = seededItem("blade-runner");
  await elsewhere(app, { op: "create", name: "Guarded", items: [first] });
  const [id] = (await named(app, "Guarded"))!;
  await overview(app);
  await app.waitFor("id:list-card-" + id, slow);
  await app.press("id:list-card-" + id);
  await app.waitFor("id:result-" + first, slow);

  // This session misses the feed while another device adds a title.
  await setFaults({ path: "/v1/profile/changes", status: 503 });
  try {
    await elsewhere(app, { op: "add", id, items: [seededItem("zebra")] });
    await app.press("id:delete-list");
    await app.press("id:confirm-action");
    await app.waitUntil(() => shows(app, "This list changed on another device."), slow);
    expect((await lists(app)).entries[id].count).toBe(2);
    // The question names the list as it is now, and the refusal is announced.
    await app.waitUntil(() => shows(app, "Delete the list “Guarded” (2 titles)?"), slow);
    expect(app.accessibility("id:confirm-error")?.role).toBe("alert");
    // The conflict's state shows: the list now has two titles.
    await app.press("id:confirm-cancel").catch(() => {});
    await app.waitUntil(() => shows(app, "2 TITLES"), slow);
    expect(sent(app).filter((o) => o.op === "delete").length).toBe(1);

    // A change to another list leaves this one as seen: the delete goes ahead.
    await elsewhere(app, { op: "create", name: "Unrelated" });
    await app.press("id:delete-list");
    await app.press("id:confirm-action");
    await app.waitUntil(() => shows(app, "Deleted list “Guarded”"), slow);
  } finally {
    await setFaults();
  }
  const deletes = sent(app).filter((o) => o.op === "delete");
  expect(deletes.length).toBe(3);
  expect(deletes[2].op_id).not.toBe(deletes[1].op_id);
  expect((await lists(app)).entries[id]).toBeUndefined();
}, 60000);

serverTest("a lost answer is sent again with the same op_id and applied once", async () => {
  const app = await serverApp();
  await overview(app);
  await setFaults({ method: "POST", path: "/v1/profile/lists/ops", lose: true, times: 1 });
  try {
    await createInDialog(app, "Replayed");
    await app.waitUntil(() => shows(app, "Created list “Replayed”"), slow);
  } finally {
    await setFaults();
  }
  const creates = sent(app).filter((o) => o.name === "Replayed");
  expect(creates.length).toBe(2);
  expect(creates[1]).toEqual(creates[0]);
  const all = Object.values((await lists(app)).entries).filter((l) => l.name === "Replayed");
  expect(all.length).toBe(1);
}, 60000);

serverTest("the server keeps a list to 500 titles and the refusal shows", async () => {
  const app = await serverApp(undefined, { account: "admin" });
  // The admin's movies in the library's own order: the first page shows.
  const ids: string[] = [];
  for (let offset = 0; ids.length < 560; offset += 100) {
    const page = (await api<{ shelves: { results: string[] } }>(
      app,
      "GET",
      "/v1/browse?view=library&group=movies&sort=title&order=asc&limit=100&offset=" + offset,
    )).data.shelves.results;
    if (!page.length) break;
    ids.push(...page);
  }
  expect(ids.length).toBeGreaterThanOrEqual(560);
  const made = await elsewhere(app, { op: "create", name: "Full", items: ids.slice(60, 560) });
  expect(made.status).toBe(200);
  const id = made.data.id!;

  await app.waitFor("id:tab-Movies", slow);
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.waitFor("id:result-" + ids[0], slow);
  await addFromCard(app, ids[0], "Full");
  await app.waitUntil(() => shows(app, "A list holds up to 500 titles."), slow);
  expect(sent(app).filter((o) => o.op === "add").length).toBe(1);
  expect((await lists(app)).entries[id].count).toBe(500);
  await app.press("id:profile");
  await app.waitFor("id:profile-list-" + id, slow);
  expect(app.accessibility("id:profile-list-" + id)?.name).toBe("Full, 500 titles");
}, 60000);

serverTest(
  "the dialog guards its text, and an empty list and a title lead to the next step",
  async () => {
    const app = await serverApp();
    await overview(app);
    // A press beside the dialog keeps it, and Escape asks before it drops the text.
    await app.press("id:new-list");
    await app.waitFor("id:list-name-input", slow);
    await app.press("id:close-list-form-backdrop", { position: { x: 8, y: 8 } });
    expect(app.shows("id:list-name-input")).toBe(true);
    await app.press("id:list-form-save");
    expect(shows(app, "Enter a list name.")).toBe(true);
    await app.type("id:list-name-input", "x".repeat(81));
    await app.press("id:list-form-save");
    expect(shows(app, "Use 80 characters or fewer.")).toBe(true);
    await app.keyboard.press("escape");
    expect(app.shows("id:discard-changes")).toBe(true);
    await app.press("id:discard-confirm");
    expect(app.shows("id:list-name-input")).toBe(false);

    await createInDialog(app, "Rainy day");
    await app.waitUntil(() => shows(app, "Created list “Rainy day”"), slow);
    const [id] = (await named(app, "Rainy day"))!;
    await app.waitFor("id:list-card-" + id, slow);
    await app.press("id:list-card-" + id);
    await app.waitFor("text:This list is empty", slow);
    await app.press("text:Browse movies");
    expect(app.accessibility("id:tab-Movies")?.selected).toBe(true);

    // A title's page adds it to a list, and makes a new list for it.
    const title = seededItem("blade-runner");
    await app.waitFor("id:side-Library", slow);
    await app.press("id:side-Library");
    await app.waitFor("id:result-" + title, slow);
    await app.press("id:result-" + title);
    await app.waitFor("id:add-to-list", slow);
    await app.press("id:add-to-list");
    await app.waitFor("id:choice-Rainy day", slow);
    expect(isOn(app, "Rainy day")).toBe(false);
    await choose(app, "Rainy day");
    await app.waitUntil(() => shows(app, "Added Blade Runner to Rainy day"), slow);
    await app.waitFor("id:title-list-" + id, slow);
    await app.press("id:add-to-list");
    await app.waitFor("id:choice-Rainy day", slow);
    expect(isOn(app, "Rainy day")).toBe(true);
    await choose(app, "New list…");
    await app.waitFor("id:card-list-name", slow);
    await app.type("id:card-list-name", "Neon");
    await app.press("id:card-list-save");
    await eventually(async () => (await named(app, "Neon"))?.[1].items[0] === title);

    // A card's menu makes a list too.
    await app.press("id:back");
    await app.waitFor("id:result-" + title, slow);
    await addFromCard(app, title, "New list…");
    await app.waitFor("id:card-list-name", slow);
    await app.type("id:card-list-name", "Card picks");
    await app.press("id:card-list-save");
    await app.waitUntil(() => shows(app, "Created “Card picks” and added Blade Runner"), slow);
  },
  90000,
);

serverTest(
  "the list menu and the new list dialog stay while a movie's page is still loading",
  async () => {
    const app = await serverApp();
    const title = seededItem("blade-runner");
    await app.waitFor("id:tab-Movies", slow);
    await app.press("id:tab-Movies");
    await app.waitFor("id:side-Library", slow);
    await app.press("id:side-Library");
    await app.waitFor("id:result-" + title, slow);
    await setFaults({ path: "/v1/browse", query: { view: "detail" }, delay: 2000 });
    try {
      await app.press("id:result-" + title);
      await app.waitFor("id:opening", slow);
      await app.wait(300);
      await app.press("id:add-to-list");
      await app.waitFor("id:choice-New list…", slow);
      await app.wait(2500);
      expect(app.shows("id:opening")).toBe(true);
      await choose(app, "New list…");
      await app.waitFor("id:card-list-name", slow);
      await app.type("id:card-list-name", "Patient");
      await app.press("id:card-list-save");
      await app.waitUntil(() => !app.shows("id:opening"), slow);
      await eventually(async () => (await named(app, "Patient"))?.[1].items[0] === title);
    } finally {
      await setFaults();
    }
  },
);
