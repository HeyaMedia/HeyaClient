// The music queue on a real Heya server: one queue for the account. Playing
// songs replaces it, each queue edit is a profile operation guarded where the
// server asks, and another session resumes it at its current song.
import { expect } from "nsh/test";
import { opId } from "../../api/profile";
import {
  musicOutput,
  openSockets,
  serverApp,
  serverRequest,
  serverTest,
  setFaults,
} from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
type Item = { id: string; kind: string; title: string; parent_id?: string };
type Song = { id: string; title: string; row: string };
type Queue = {
  revision: string;
  entries: { active?: { items: string[]; index: number; count: number } };
};
type Op = { [key: string]: unknown; op_id: string; op: string };

const slow = { timeout: 15000 };
const shows = (app: App, text: string) => app.texts().some((line) => line.includes(text));
const api = <T,>(app: App, method: string, path: string, body?: unknown) =>
  serverRequest<T>(method, path, app.storage()["heya.token"], body);
const elsewhere = (app: App, body: { [key: string]: unknown }) =>
  api<unknown>(app, "POST", "/v1/profile/queue/ops", { op_id: opId(), ...body });
const queue = async (app: App) =>
  (await api<Queue>(app, "GET", "/v1/profile/queue?format=operations")).data.entries.active ??
    { items: [], index: 0, count: 0 };
const sent = (app: App) =>
  app
    .requests()
    .filter((r) => r.method === "POST" && new URL(r.url).pathname === "/v1/profile/queue/ops")
    .map((r) => JSON.parse(r.body ?? "{}") as Op);
const ops = (app: App, op: string) => sent(app).filter((o) => o.op === op);
async function eventually(check: () => Promise<boolean>, timeout = 15000) {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("The server never reached the expected state");
    await new Promise((done) => setTimeout(done, 250));
  }
}
const upcoming = async (app: App) => {
  const q = await queue(app);
  return q.items.slice(q.index + 1);
};

/** The first page of All songs, as the client shows it. */
async function songs(app: App): Promise<Song[]> {
  const page = (await api<{ shelves: { results: string[] }; items: Item[] }>(
    app,
    "GET",
    "/v1/browse?view=library&group=songs&limit=60",
  )).data;
  const byId = new Map(page.items.map((r) => [r.id, r]));
  return page.shelves.results.map((id) => {
    const album = byId.get(byId.get(id)!.parent_id!)!;
    return { id, title: byId.get(id)!.title, row: [album.parent_id, album.id, id].join("/") };
  });
}
async function playAll(app: App, list: Song[]) {
  await app.waitFor("id:tab-Music", slow);
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs", slow);
  await app.press("id:side-Songs");
  await app.waitFor("id:track-" + list[0].row, slow);
  await app.press("id:songs-play");
  // A Play before the first read of the queue is refused once and sent again.
  await app.waitUntil(() => ops(app, "replace").length > 0, slow);
  await eventually(async () => (await queue(app)).count === list.length);
  // The server can finish the replace before the app opens its first track.
  await app.waitFor("label:Pause", slow);
  await app.waitFor("id:open-queue", slow);
}

serverTest(
  "playing replaces the account's queue, and queue edits and Undo are operations",
  async () => {
    const app = await serverApp("./App.tsx", musicOutput());
    const list = await songs(app);
    const [a, b, c, d, e] = list;
    await playAll(app, list);
    expect(ops(app, "replace")[0]).toMatchObject({
      items: list.map((s) => s.id),
      index: 0,
      expected_revision: "0",
    });
    await app.press("id:open-queue");
    await app.waitFor("id:queue-row-0", slow);

    // Remove, then Undo: add again and move it back before the song that followed.
    await app.press("id:queue-remove-0");
    await eventually(async () => (await upcoming(app))[0] === c.id);
    expect(ops(app, "remove")[0]).toMatchObject({ item: b.id });
    await app.waitUntil(() => shows(app, "Removed " + b.title + " from the queue"), slow);
    await app.waitFor("label:Undo", slow);
    await app.press("label:Undo");
    await eventually(async () => (await upcoming(app))[0] === b.id);
    expect(ops(app, "append").at(-1)).toMatchObject({ items: [b.id] });
    expect(ops(app, "move").at(-1)).toMatchObject({ item: b.id, before: c.id });

    // Play next is guarded by the song playing now.
    await app.press("id:queue-next-2");
    await eventually(async () => (await upcoming(app))[0] === d.id);
    expect(ops(app, "insert_next")[0]).toMatchObject({ items: [d.id], expected_current: a.id });

    // A move names the song that follows the new place.
    await app.rightClick("id:queue-row-1");
    await app.press("id:action-Move down");
    await eventually(async () =>
      (await upcoming(app)).slice(0, 3).join() === [d.id, c.id, b.id].join()
    );
    expect(ops(app, "move").at(-1)).toMatchObject({ item: b.id, before: e.id });

    // Next makes the following song current on the server.
    await app.press("id:next-item");
    await eventually(async () => {
      const q = await queue(app);
      return q.items[q.index] === d.id;
    });
    expect(ops(app, "select").at(-1)).toMatchObject({ item: d.id });
    // The server can accept the selection while the previous song is still
    // in the player. Shuffle must apply to the newly opened track.
    await app.waitFor("id:bar-title >> text:" + d.title, slow);
    await app.waitFor("label:Pause", slow);

    // The server shuffles what follows; turning shuffle off restores the order.
    const before = await upcoming(app);
    await app.press("id:shuffle");
    await app.waitUntil(() => ops(app, "shuffle_upcoming").length === 1, slow);
    expect(ops(app, "shuffle_upcoming")[0]).toMatchObject({ expected_current: d.id });
    await eventually(async () => (await upcoming(app)).length === before.length);
    await app.waitUntil(() => app.accessibility("id:shuffle")?.selected === true, slow);
    await app.press("id:shuffle");
    await eventually(async () => (await upcoming(app)).join() === before.join());
    await app.waitUntil(() => app.accessibility("id:shuffle")?.selected === false, slow);

    // Clear upcoming, then Undo.
    await app.press("id:clear-upcoming");
    await eventually(async () => (await upcoming(app)).length === 0);
    expect(ops(app, "clear_upcoming")[0]).toMatchObject({ expected_current: d.id });
    await app.waitUntil(() => shows(app, "Removed " + before.length + " items from Up next"), slow);
    await app.waitFor("label:Undo", slow);
    await app.press("label:Undo");
    await eventually(async () => (await upcoming(app)).join() === before.join());
    await app.waitFor("id:queue-row-0", slow);
  },
  120000,
);

serverTest("Save queue as playlist asks for a name and shows the server's refusal", async () => {
  const app = await serverApp("./App.tsx", musicOutput());
  const list = await songs(app);
  await api(app, "POST", "/v1/profile/playlists/ops", {
    op_id: opId(),
    op: "create",
    name: "Evening",
  });
  await playAll(app, list);
  await app.press("id:open-queue");
  await app.press("id:save-queue");
  await app.waitFor("id:playlist-name", slow);
  await app.type("id:playlist-name", "evening");
  await app.press("id:playlist-name-save");
  await app.waitUntil(() => shows(app, "You already have a playlist named evening."), slow);
  expect(app.shows("id:playlist-name")).toBe(true);
  await app.clear("id:playlist-name");
  await app.type("id:playlist-name", "Evening queue");
  await app.press("id:playlist-name-save");
  await app.waitUntil(() => shows(app, "Saved " + list.length + " songs to Evening queue"), slow);
  const saved = (await api<{ entries: { [id: string]: { name: string; tracks: string[] } } }>(
    app,
    "GET",
    "/v1/profile/playlists?format=operations",
  )).data.entries;
  expect(Object.values(saved).find((p) => p.name === "Evening queue")?.tracks).toEqual(
    list.map((s) => s.id),
  );
}, 60000);

serverTest(
  "a guarded queue edit after another session moved on is reviewed, and a new session resumes",
  async () => {
    const app = await serverApp("./App.tsx", musicOutput());
    const list = await songs(app);
    const [a, , c] = list;
    await playAll(app, list);
    await app.press("id:open-queue");
    await app.waitFor("id:queue-row-0", slow);

    // Another device makes a later song current while this one misses the feed.
    await setFaults({ path: "/v1/profile/changes", status: 503 });
    try {
      await elsewhere(app, { op: "select", item: c.id });
      await app.press("id:clear-upcoming");
      await app.waitUntil(() => shows(app, "The queue changed on another device."), slow);
    } finally {
      await setFaults();
    }
    expect(ops(app, "clear_upcoming").length).toBe(1);
    expect(ops(app, "clear_upcoming")[0]).toMatchObject({ expected_current: a.id });
    const q = await queue(app);
    expect([q.count, q.items[q.index]]).toEqual([list.length, c.id]);
    // This device keeps playing its song; the server's queue shows again.
    await app.waitFor("id:queue-row-0", slow);

    const other = await serverApp("./App.tsx", musicOutput());
    await other.waitFor("id:tab-Music", slow);
    await other.press("id:tab-Music");
    await other.waitFor("id:play-pause", slow);
    await other.press("id:play-pause");
    await other.waitFor("id:open-queue", slow);
    await other.press("id:open-queue");
    await other.waitUntil(() => shows(other, "UP NEXT · " + (list.length - 3)), slow);
    expect(ops(other, "replace").length).toBe(0);
  },
  90000,
);

serverTest(
  "shuffle off after a track change restores the server's order and keeps another device's song",
  async () => {
    const app = await serverApp("./App.tsx", musicOutput());
    const list = await songs(app);
    const [a, b, c, d] = list;
    await playAll(app, list);
    await app.press("id:shuffle");
    await app.waitUntil(() => app.accessibility("id:shuffle")?.selected === true, slow);
    // The track changes (a `select`), then another device adds a song.
    await app.press("id:next-item");
    await eventually(async () => {
      const q = await queue(app);
      return q.items[q.index] !== a.id;
    });
    const now = await queue(app);
    const current = now.items[now.index];
    const extra = (await api<{ shelves: { results: string[] } }>(
      app,
      "GET",
      "/v1/browse?view=library&group=songs&limit=60&offset=60",
    ))
      .data.shelves.results[0];
    await elsewhere(app, { op: "append", items: [extra] });
    await app.press("id:shuffle");
    await app.waitUntil(() => ops(app, "unshuffle_upcoming").length === 1, slow);
    expect(ops(app, "unshuffle_upcoming")[0]).toMatchObject({ expected_current: current });
    expect(ops(app, "replace").length).toBe(1);
    // The original order follows the current song, with the added song last.
    const after = await queue(app);
    const rest = list.map((s) => s.id).filter((id) =>
      id !== current && after.items.indexOf(id) > after.index
    );
    expect(after.items.slice(after.index + 1)).toEqual([...rest, extra]);
    expect([b.id, c.id, d.id].filter((id) => rest.includes(id))).toEqual(
      rest.filter((id) => [b.id, c.id, d.id].includes(id)),
    );
    await app.waitUntil(() => app.accessibility("id:shuffle")?.selected === false, slow);
  },
  90000,
);

serverTest(
  "queue edits are announced once applied; a refused edit is rolled back and announced",
  async () => {
    const app = await serverApp("./App.tsx", musicOutput());
    const list = await songs(app);
    const [, b, c] = list;
    await playAll(app, list);
    await app.press("id:open-queue");
    await app.waitFor("id:queue-row-0", slow);
    await setFaults({ method: "POST", path: "/v1/profile/queue/ops", delay: 2000, times: 1 });
    try {
      await app.press("id:queue-remove-0");
      // The row leaves at once; the toast waits for the server.
      expect(app.accessibility("id:queue-remove-0")?.label).toBe(
        "Remove " + c.title + " from the queue",
      );
      expect(shows(app, "Removed " + b.title + " from the queue")).toBe(false);
      await app.waitUntil(() => shows(app, "Removed " + b.title + " from the queue"), slow);
      expect(app.accessibility("id:toast")?.role).toBe("status");
      await setFaults({ method: "POST", path: "/v1/profile/queue/ops", status: 400, times: 1 });
      await app.press("id:queue-next-2");
      await app.waitUntil(() => shows(app, "The server did not accept this input"), slow);
    } finally {
      await setFaults();
    }
    // The refused Play next is undone: the server's order shows again.
    await app.waitUntil(
      () =>
        app.accessibility("id:queue-remove-0")?.label === "Remove " + c.title + " from the queue",
      slow,
    );
    expect((await upcoming(app))[0]).toBe(c.id);
  },
  60000,
);

serverTest(
  "after a conflict, Play next follows the server's current song and a new queue is sent again",
  async () => {
    const app = await serverApp("./App.tsx", musicOutput());
    const list = await songs(app);
    const [a, , c, , , f] = list;
    await playAll(app, list);
    await app.press("id:open-queue");
    await app.waitFor("id:queue-row-0", slow);
    await setFaults({ path: "/v1/profile/changes", status: 503 });
    try {
      // Another device makes c current; this device still plays a.
      await elsewhere(app, { op: "select", item: c.id });
      await app.press("id:queue-next-4");
      await app.waitUntil(() => ops(app, "insert_next").length === 2, slow);
      const [first, second] = ops(app, "insert_next");
      expect([first.expected_current, second.expected_current, second.op_id === first.op_id])
        .toEqual([a.id, c.id, false]);
      await eventually(async () => {
        const q = await queue(app);
        return q.items[q.index] === c.id && q.items[q.index + 1] === f.id;
      });

      // Another device appends a new song; a new queue from this device still replaces it.
      const extra = (await api<{ shelves: { results: string[] } }>(
        app,
        "GET",
        "/v1/browse?view=library&group=songs&limit=60&offset=60",
      ))
        .data.shelves.results[0];
      await elsewhere(app, { op: "append", items: [extra] });
      await app.press("id:close-queue");
      await app.press("id:track-" + list[1].row);
      await app.waitUntil(() => ops(app, "replace").length === 3, slow);
    } finally {
      await setFaults();
    }
    const replaces = ops(app, "replace");
    expect(Number(replaces[2].expected_revision)).toBeGreaterThan(
      Number(replaces[1].expected_revision),
    );
    await eventually(async () => {
      const q = await queue(app);
      return q.items[q.index] === list[1].id && q.count === list.length;
    });
  },
  90000,
);

serverTest(
  "Undo puts a removed song back before the song that followed it while another device edits",
  async () => {
    await openSockets();
    const app = await serverApp("./App.tsx", musicOutput());
    const list = await songs(app);
    const [, b, c, , , , g] = list;
    await playAll(app, list);
    await app.press("id:open-queue");
    await app.waitFor("id:queue-row-0", slow);
    await app.press("id:queue-remove-0");
    await app.waitUntil(() => shows(app, "Removed " + b.title + " from the queue"), slow);
    // Another device moves a later song to play next, ahead of c.
    await elsewhere(app, { op: "move", item: g.id, before: c.id });
    // Undo must still find c after the change feed replaces the queue objects.
    await app.waitUntil(
      () =>
        app.accessibility("id:queue-remove-0")?.label === "Remove " + g.title + " from the queue",
      slow,
    );
    await app.waitFor("label:Undo", slow);
    await app.press("label:Undo");
    await eventually(async () => {
      const next = await upcoming(app);
      return next.indexOf(b.id) >= 0 && next.indexOf(b.id) + 1 === next.indexOf(c.id);
    });
    expect((await upcoming(app))[0]).toBe(g.id);
    expect(ops(app, "move").at(-1)).toMatchObject({ item: b.id, before: c.id });
  },
  60000,
);
