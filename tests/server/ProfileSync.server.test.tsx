// Profile sync on a real Heya server: one change feed per account keeps each
// session current, recovers from failures and stale cursors, stops at
// sign-out, and never crosses accounts.
import { expect } from "nsh/test";
import { type Feed, opId } from "../../api/profile";
import {
  accounts,
  seededItem,
  serverApp,
  serverRequest,
  serverTarget,
  serverTest,
  serverUrl,
  setFaults,
} from "../support/server";
import { choose } from "../support/menu";

type App = Awaited<ReturnType<typeof serverApp>>;
type Page = { revision: string; entries: { [key: string]: unknown } };

const slow = { timeout: 15000 };
const shows = (app: App, text: string) => app.texts().some((line) => line.includes(text));
const tokenOf = (app: App) => app.storage()["heya.token"];
const api = <T,>(app: App, method: string, path: string, body?: unknown) =>
  serverRequest<T>(method, path, tokenOf(app), body);
const feed = (app: App) =>
  app
    .requests()
    .map((r) => new URL(r.url))
    .filter((u) => u.pathname === "/v1/profile/changes");
const cursor = (app: App) => feed(app).at(-1)?.searchParams.get("since") ?? "";
async function eventually(check: () => Promise<boolean>, timeout = 15000) {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("The server never reached the expected state");
    await new Promise((done) => setTimeout(done, 250));
  }
}
/** A preference saved by another device. */
async function setPreference(app: App, key: string, value: unknown) {
  const page = (await api<Page>(app, "GET", "/v1/profile/preferences")).data;
  const answer = await api(app, "PATCH", "/v1/profile/preferences", {
    revision: page.revision,
    set: { [key]: value },
  });
  expect(answer.status).toBe(200);
}
async function appearance(app: App) {
  await app.waitFor("id:settings", slow);
  await app.press("id:settings");
  await app.press("id:side-Appearance");
  await app.waitFor("id:Compact grid", slow);
}
const selected = (app: App, id: string) => app.accessibility("id:" + id)?.selected;

serverTest(
  "saved titles and preferences follow the account, and running sessions take changes from the feed",
  async () => {
    const one = await serverApp();
    await one.waitFor("id:add-to-list", slow);
    await one.press("id:add-to-list");
    await choose(one, "My list");
    await eventually(async () =>
      Object.keys((await api<Page>(one, "GET", "/v1/profile/saved")).data.entries).length === 1
    );
    await appearance(one);
    await one.press("id:Background picture");
    await eventually(
      async () =>
        (await api<Page>(one, "GET", "/v1/profile/preferences")).data.entries.ambient === false,
    );

    const two = await serverApp();
    await two.waitFor("id:add-to-list", slow);
    await two.waitUntil(
      () => !!two.accessibility("id:add-to-list")?.name.endsWith("is in My list"),
      slow,
    );
    await appearance(two);
    expect(selected(two, "Background picture")).toBe(false);

    // Another device changes a setting: both sessions follow the feed.
    await setPreference(one, "compactGrid", true);
    await one.waitUntil(() => selected(one, "Compact grid") === true, slow);
    await two.waitUntil(() => selected(two, "Compact grid") === true, slow);
    // No timer reads preferences: the feed checks, and reads only what changed.
    const reads = () =>
      one.requests().filter((r) =>
        r.method === "GET" && new URL(r.url).pathname === "/v1/profile/preferences"
      ).length;
    const before = reads();
    const checks = feed(one).length;
    await new Promise((done) => setTimeout(done, 6000));
    expect(reads()).toBe(before);
    expect(feed(one).length).toBeGreaterThan(checks);
    expect(two.requests().some((r) => r.method === "PATCH")).toBe(false);
  },
  60000,
);

serverTest(
  "the feed rests in the background and checks at once on return and on wake",
  async () => {
    const app = await serverApp();
    await appearance(app);
    await app.waitUntil(() => feed(app).length > 0, slow);
    try {
      await app.setLifecycle("background");
    } catch (error) {
      // Platform hosts report their own lifecycle; the timer covers them.
      if ((error as { code?: string }).code !== "ERR_NSH_TEST_UNSUPPORTED") throw error;
      const grid = selected(app, "Compact grid") === true;
      await setPreference(app, "compactGrid", !grid);
      await app.waitUntil(() => selected(app, "Compact grid") === !grid, slow);
      return;
    }
    const grid = selected(app, "Compact grid") === true;
    const asked = feed(app).length;
    await setPreference(app, "compactGrid", !grid);
    await new Promise((done) => setTimeout(done, 6000));
    expect(feed(app).length).toBe(asked);
    expect(selected(app, "Compact grid")).toBe(grid);
    await app.setLifecycle("active");
    await app.waitUntil(() => selected(app, "Compact grid") === !grid, { timeout: 3000 });

    const ambient = selected(app, "Background picture") === true;
    const now = feed(app).length;
    await setPreference(app, "ambient", !ambient);
    await app.wake();
    await app.waitUntil(() => selected(app, "Background picture") === !ambient, { timeout: 3000 });
    expect(feed(app).length).toBeGreaterThan(now);
  },
  60000,
);

serverTest(
  "the feed resumes from its cursor after failures and reads everything after a stale cursor",
  async () => {
    const app = await serverApp();
    await app.waitFor("id:profile", slow);
    await app.press("id:profile");
    await app.waitUntil(() => cursor(app) !== "", slow);
    const before = cursor(app);

    await setFaults({ path: "/v1/profile/changes", status: 503 });
    try {
      await api(app, "POST", "/v1/profile/lists/ops", {
        op_id: opId(),
        op: "create",
        name: "While offline",
      });
      await new Promise((done) => setTimeout(done, 6000));
      expect(shows(app, "While offline")).toBe(false);
    } finally {
      await setFaults();
    }
    // The next check resumes from the same cursor and brings the change.
    await app.waitUntil(() => shows(app, "While offline"), { timeout: 30000 });
    const resumed = feed(app).filter((u) => u.searchParams.get("since") === before);
    expect(resumed.length).toBeGreaterThan(1);

    // A stale cursor: the client drops it and reads every section again.
    const count = feed(app).length;
    await setFaults({ path: "/v1/profile/changes", status: 410, times: 1 });
    try {
      await app.waitUntil(() => feed(app).slice(count).some((u) => !u.searchParams.has("since")), {
        timeout: 30000,
      });
    } finally {
      await setFaults();
    }
    await api(app, "POST", "/v1/profile/lists/ops", {
      op_id: opId(),
      op: "create",
      name: "After a fresh read",
    });
    await app.waitUntil(() => shows(app, "After a fresh read"), slow);
  },
  90000,
);

serverTest("a revoked session gets 401, keeps nothing on screen, and cannot edit", async () => {
  const app = await serverApp();
  const token = tokenOf(app);
  await api(app, "POST", "/v1/profile/lists/ops", {
    op_id: opId(),
    op: "create",
    name: "Private picks",
  });
  await app.waitFor("id:profile", slow);
  await app.press("id:profile");
  await app.waitUntil(() => shows(app, "Private picks"), slow);

  const sessions = (await api<{ id: string; current: boolean }[]>(app, "GET", "/v1/sessions")).data;
  const own = sessions.find((s) => s.current)!;
  expect((await api(app, "DELETE", "/v1/sessions/" + own.id)).status).toBe(204);
  await app.waitUntil(() => !tokenOf(app), slow);
  expect(shows(app, "Private picks")).toBe(false);

  // The old token reads and writes nothing.
  const read = await serverRequest("GET", "/v1/profile/changes", token);
  expect(read.status).toBe(401);
  const write = await serverRequest("POST", "/v1/profile/lists/ops", token, {
    op_id: opId(),
    op: "create",
    name: "Late",
  });
  expect(write.status).toBe(401);
  const fresh = await serverApp();
  const lists = (await api<Page>(fresh, "GET", "/v1/profile/lists?format=operations")).data.entries;
  const names = Object.values(lists).map((l) => (l as { name: string }).name);
  expect([names.includes("Private picks"), names.includes("Late")]).toEqual([true, false]);
}, 60000);

serverTest("accounts keep their own lists, cursors and operation IDs", async () => {
  const viewer = await serverApp();
  const id = opId();
  const made = await api(viewer, "POST", "/v1/profile/lists/ops", {
    op_id: id,
    op: "create",
    name: "Viewer only",
    items: [seededItem("blade-runner")],
  });
  expect(made.status).toBe(200);
  await viewer.waitUntil(() => cursor(viewer) !== "", slow);

  const admin = await serverApp(undefined, { account: "admin" });
  await admin.waitFor("id:profile", slow);
  await admin.press("id:profile");
  await admin.press("id:all-lists");
  await admin.waitFor("id:new-list", slow);
  expect(shows(admin, "Viewer only")).toBe(false);
  expect(shows(admin, "1 LIST")).toBe(true);

  // Another account's cursor means nothing here: the answer holds this account's own sections.
  const foreign = await api<Feed>(admin, "GET", "/v1/profile/changes?since=" + cursor(viewer));
  expect(foreign.status).toBe(200);
  expect(Object.keys(foreign.data.sections)).toContain("lists");
  expect(JSON.stringify(foreign.data)).not.toContain("Viewer only");
  // A list takes its ID from the operation, so another account's list cannot be taken over.
  const create = (op_id: string) =>
    api(admin, "POST", "/v1/profile/lists/ops", { op_id, op: "create", name: "Admin only" });
  expect((await create(id)).status).toBe(404);
  expect((await create(opId())).status).toBe(200);
  const again = await api(viewer, "POST", "/v1/profile/lists/ops", {
    op_id: id,
    op: "create",
    name: "Other",
  });
  // The same ID finds the first list again and makes no other.
  expect(again.status).toBe(200);
  expect(JSON.stringify(again.data)).toContain("Viewer only");
  expect(JSON.stringify(again.data)).not.toContain("Other");
  await admin.waitUntil(() => shows(admin, "Admin only"), slow);
  await viewer.press("id:profile");
  await viewer.waitUntil(() => shows(viewer, "Viewer only"), slow);
  expect(shows(viewer, "Admin only")).toBe(false);
}, 60000);

// UUIDv7 milliseconds.
const stamp = (id: string) => parseInt(id.replace(/-/g, "").slice(0, 12), 16);
const listOps = (app: App) =>
  app
    .requests()
    .filter((r) => r.method === "POST" && new URL(r.url).pathname === "/v1/profile/lists/ops")
    .map((r) => JSON.parse(r.body ?? "{}") as { op_id: string; name?: string });

serverTest(
  "a device clock days behind gets one fresh operation ID from the server's time",
  async () => {
    const skew = 10 * 24 * 60 * 60 * 1000;
    // Without the feed, no answer has told the client the server's time yet.
    await setFaults({ path: "/v1/profile/changes", status: 503 });
    try {
      // Platform hosts run on the system clock.
      const app = await serverApp(undefined, { clock: { time: Date.now() - skew } }).catch(
        (error) => {
          if ((error as { code?: string }).code !== "ERR_NSH_TEST_UNSUPPORTED") throw error;
        },
      );
      if (!app?.clock) return;
      await app.waitFor("id:profile", slow);
      await app.press("id:profile");
      await app.press("id:all-lists");
      await app.press("id:new-list");
      await app.type("id:list-name-input", "Clock check");
      await app.press("id:list-form-save");
      await app.waitUntil(() => listOps(app).length === 2, slow);
      await app.waitUntil(() => shows(app, "Created list “Clock check”"), slow);
      const [first, second] = listOps(app);
      expect(second.op_id).not.toBe(first.op_id);
      expect(Date.now() - stamp(first.op_id)).toBeGreaterThan(skew - 60_000);
      expect(Math.abs(Date.now() - stamp(second.op_id))).toBeLessThan(60_000);

      // A retry keeps its ID even when the server finds it expired; the client
      // shows the section instead of sending it again.
      const late = await serverApp(undefined, { clock: { time: Date.now() - skew } });
      await late.waitFor("id:profile", slow);
      await late.press("id:profile");
      await late.press("id:all-lists");
      await setFaults(
        { path: "/v1/profile/changes", status: 503 },
        { method: "POST", path: "/v1/profile/lists/ops", lose: true, times: 1 },
      );
      await late.press("id:new-list");
      await late.type("id:list-name-input", "Never confirmed");
      await late.press("id:list-form-save");
      for (let n = 0; n < 20 && listOps(late).length < 2; n++) await late.clock!.runFor(1000);
      await late.waitUntil(() => shows(late, "The server could not confirm this edit."), slow);
      const [sent, again] = listOps(late);
      expect(again.op_id).toBe(sent.op_id);
      expect(listOps(late).length).toBe(2);
    } finally {
      await setFaults();
    }
    if (serverTarget()) return;
    const check = await serverApp();
    const names = Object.values(
      (await api<Page>(check, "GET", "/v1/profile/lists?format=operations")).data.entries,
    ).map(
      (l) => (l as { name: string }).name,
    );
    expect([names.includes("Clock check"), names.includes("Never confirmed")]).toEqual([
      true,
      false,
    ]);
  },
  90000,
);

type Entries = { [id: string]: { name?: string } };
const title = async (app: App, id: string) =>
  (await api<{ items: { id: string; title: string }[] }>(app, "POST", "/v1/browse/resolve", {
    ids: [id],
  })).data.items.find(
    (i) => i.id === id,
  )!.title;
const names = async (app: App) =>
  Object.values(
    (await api<{ entries: Entries }>(app, "GET", "/v1/profile/lists?format=operations")).data
      .entries,
  ).map(
    (l) => l.name,
  );

serverTest(
  "signing out mid-edit and in as another account in one app shows and writes nothing of the first",
  async () => {
    const app = await serverApp();
    const song = (await api<{ shelves: { results: string[] } }>(
      app,
      "GET",
      "/v1/browse?view=library&group=songs&limit=5",
    ))
      .data.shelves.results[0];
    await api(app, "POST", "/v1/profile/lists/ops", {
      op_id: opId(),
      op: "create",
      name: "Viewer picks",
    });
    await api(app, "POST", "/v1/profile/playlists/ops", {
      op_id: opId(),
      op: "create",
      name: "Viewer mix",
      items: [song],
    });
    await api(app, "POST", "/v1/profile/loved/ops", { op_id: opId(), op: "add", items: [song] });
    await api(app, "POST", "/v1/profile/queue/ops", {
      op_id: opId(),
      op: "replace",
      items: [song],
      index: 0,
      expected_revision: "0",
    });
    await app.waitFor("id:profile", slow);
    await app.press("id:profile");
    await app.press("id:all-lists");
    await app.waitUntil(() => shows(app, "Viewer picks"), slow);

    // An edit is on its way while the viewer signs out and the admin signs in.
    const [viewerSong] =
      (await api<{ shelves: { results: string[] }; items: { id: string; parent_id?: string }[] }>(
        app,
        "GET",
        "/v1/browse?view=library&group=songs&limit=60",
      )).data.shelves.results.slice(1);
    const admin = (await accounts()).admin;
    await setFaults({ method: "POST", path: "/v1/profile/loved/ops", delay: 4000, times: 1 });
    try {
      await app.press("id:tab-Music");
      await app.press("id:side-Songs");
      await app.waitFor("label:Love " + (await title(app, viewerSong)), slow);
      await app.press("label:Love " + (await title(app, viewerSong)));
      await app.press("id:settings");
      await app.press("id:side-Server");
      await app.press("id:sign-out");
      await app.waitFor("id:server-username", slow);
      await app.clear("id:server-address");
      await app.type("id:server-address", serverUrl());
      await app.clear("id:server-username");
      await app.type("id:server-username", admin.username);
      await app.clear("id:server-password");
      await app.type("id:server-password", admin.password);
      await app.press("id:sign-in");
      await app.waitUntil(() => app.storage()["heya.username"] === admin.username, slow);
      // The delayed edit ends after the switch.
      await new Promise((done) => setTimeout(done, 5000));
    } finally {
      await setFaults();
    }
    expect(app.storage()["heya.username"]).toBe(admin.username);
    await app.press("id:profile");
    await app.press("id:all-lists");
    await app.waitFor("id:new-list", slow);
    await new Promise((done) => setTimeout(done, 1500));
    expect(shows(app, "Viewer picks")).toBe(false);
    await app.press("id:tab-Music");
    await app.waitFor("id:side-Songs", slow);
    // The admin's own Loved songs: none, whatever the viewer's heart did.
    await app.waitUntil(() => app.texts().includes("0 songs"), slow);
    for (const text of ["Viewer mix", "Resume queue"]) expect(shows(app, text)).toBe(false);
    // Nothing of the viewer reached the admin's profile.
    expect((await names(app)).includes("Viewer picks")).toBe(false);
    const queue = (await api<{ entries: { active?: { items: string[] } } }>(
      app,
      "GET",
      "/v1/profile/queue?format=operations",
    ))
      .data.entries.active;
    expect(queue?.items ?? []).toEqual([]);
    expect(
      Object.keys(
        (await api<{ entries: Entries }>(app, "GET", "/v1/profile/loved?format=operations")).data
          .entries,
      ),
    ).toEqual([]);
  },
  90000,
);

serverTest("a grant change keeps Loved songs and playlists on screen", async () => {
  const app = await serverApp();
  const session = tokenOf(app);
  const admin = await serverApp(undefined, { account: "admin" });
  const song = (await api<{ shelves: { results: string[] } }>(
    app,
    "GET",
    "/v1/browse?view=library&group=songs&limit=5",
  ))
    .data.shelves.results[0];
  const songTitle = await title(app, song);
  const mix = await api<{ id: string }>(app, "POST", "/v1/profile/playlists/ops", {
    op_id: opId(),
    op: "create",
    name: "Grant mix",
    items: [song],
  });
  expect(mix.status).toBe(200);
  expect(
    (await api(app, "POST", "/v1/profile/loved/ops", { op_id: opId(), op: "add", items: [song] }))
      .status,
  ).toBe(200);
  const users = (await api<{ id: string; username: string; library_ids: string[] }[]>(
    admin,
    "GET",
    "/v1/admin/users",
  )).data;
  const viewer = users.find((u) => u.username === app.storage()["heya.username"])!;
  const libraries =
    (await api<{ id: string; name: string }[]>(admin, "GET", "/v1/admin/libraries")).data;
  const shelf = libraries.find((l) => l.name === "Shelf")!.id;
  expect(viewer.library_ids).toContain(shelf);

  await app.waitFor("id:tab-Music", slow);
  await app.press("id:tab-Music");
  await app.waitUntil(() => shows(app, "Grant mix") && shows(app, "1 song"), slow);
  await app.waitUntil(() => !!cursor(app), slow);
  const oldCursor = cursor(app);
  const polls = feed(app).length;
  const homes = () =>
    app.requests().filter((r) => new URL(r.url).searchParams.get("view") === "home").length;
  const before = homes();
  try {
    const grant = await api(admin, "PATCH", "/v1/admin/users/" + viewer.id, {
      library_ids: viewer.library_ids.filter((id) => id !== shelf),
    });
    expect(grant.status).toBe(204);
    // The old cursor brings every section again.
    const again = await api<Feed>(app, "GET", "/v1/profile/changes?since=" + oldCursor);
    expect(again.status).toBe(200);
    expect(Object.keys(again.data.sections)).toContain("playlists");
    // The catalog check (every 30 seconds) clears the profile and reloads Home.
    await app.waitUntil(() => homes() > before, { timeout: 45000 });
    await app.waitUntil(
      () => feed(app).slice(polls).some((u) => !u.searchParams.has("since")),
      slow,
    );
    expect(tokenOf(app) === session).toBe(true);
    await app.waitFor("id:tab-Music", slow);
    await app.press("id:tab-Music");
    await app.waitFor("id:playlist/" + mix.data.id, slow);
    await app.waitFor("text:1 song", slow);
    await app.press("id:side-Loved songs");
    await app.waitFor("text:" + songTitle, slow);
    await app.press("id:playlist/" + mix.data.id);
    await app.waitFor("text:" + songTitle, slow);
  } finally {
    await api(admin, "PATCH", "/v1/admin/users/" + viewer.id, { library_ids: viewer.library_ids });
  }
}, 120000);

serverTest("failed feed checks back off with jitter, and focus changes add no checks", async () => {
  await setFaults({ path: "/v1/profile/changes", status: 503 });
  try {
    // A headless clock the test moves; platform hosts run on the system clock.
    const app = await serverApp(undefined, { clock: {} }).catch((error) => {
      if ((error as { code?: string }).code !== "ERR_NSH_TEST_UNSUPPORTED") throw error;
    });
    if (!app?.clock) return;
    await app.waitUntil(() => feed(app).length === 1, slow);
    const at: number[] = [0];
    for (let second = 0.5; second <= 200 && at.length < 5; second += 0.5) {
      await app.clock.runFor(500);
      // Let a check's answer arrive before the clock moves on.
      await new Promise((done) => setTimeout(done, 60));
      while (feed(app).length > at.length) at.push(second);
    }
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    // 5 s doubled per failure, each between 75% and 125%, at most 75 s.
    const bounds = [10, 20, 40, 60];
    gaps.forEach((gap, i) => {
      expect(gap).toBeGreaterThanOrEqual(bounds[i] * 0.75 - 0.5);
      expect(gap).toBeLessThanOrEqual(bounds[i] * 1.25 + 0.5);
    });
    expect(gaps.length).toBe(4);

    // Focus moving between windows adds no checks; a wake checks once.
    // Platform hosts report their own lifecycle.
    if (serverTarget()) return;
    await app.clock.runFor(3000);
    const count = feed(app).length;
    for (const state of ["inactive", "active", "inactive", "active"] as const) {
      await app.setLifecycle(state);
    }
    await new Promise((done) => setTimeout(done, 300));
    expect(feed(app).length).toBe(count);
    await app.wake();
    await app.wake();
    await new Promise((done) => setTimeout(done, 300));
    expect(feed(app).length).toBe(count + 1);
  } finally {
    await setFaults();
  }
}, 120000);
