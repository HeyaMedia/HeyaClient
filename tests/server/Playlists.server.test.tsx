// Playlists and Loved songs on a real Heya server: the page shows the
// server's section and rows, every edit is a profile operation, and the
// change feed carries edits between sessions.
import { expect } from "nsh/test";
import { opId } from "../../api/profile";
import { serverApp, serverRequest, serverTarget, serverTest, setFaults } from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
type Record = { id: string; kind: string; title: string; parent_id?: string };
type Song = { id: string; title: string; row: string; composite: string };
type Section = {
  revision: string;
  entries: { [id: string]: { name: string; tracks: string[]; count: number } };
};
type Op = { [key: string]: unknown; op_id: string; op: string };

const slow = { timeout: 15000 };
const shows = (app: App, text: string) => app.texts().some((line) => line.includes(text));
const api = <T,>(app: App, method: string, path: string, body?: unknown) =>
  serverRequest<T>(method, path, app.storage()["heya.token"], body);
/** An edit from another device: the same account, straight to the server. */
const elsewhere = (app: App, section: string, body: { [key: string]: unknown }) =>
  api<{ id: string | null }>(app, "POST", "/v1/profile/" + section + "/ops", {
    op_id: opId(),
    ...body,
  });
const playlists = async (app: App) =>
  (await api<Section>(app, "GET", "/v1/profile/playlists?format=operations&limit=50")).data.entries;
const loved = async (app: App) =>
  (await api<{ order: string[] }>(app, "GET", "/v1/profile/loved?format=operations&limit=50")).data
    .order;
const sent = (app: App, section: string) =>
  app
    .requests()
    .filter((r) =>
      r.method === "POST" && new URL(r.url).pathname === "/v1/profile/" + section + "/ops"
    )
    .map((r) => JSON.parse(r.body ?? "{}") as Op);
async function eventually(check: () => Promise<boolean>, timeout = 15000) {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("The server never reached the expected state");
    await new Promise((done) => setTimeout(done, 250));
  }
}

/** The first songs of All songs, with the row key the client draws (artist/album/track). */
async function songs(app: App, count: number): Promise<Song[]> {
  const page = (await api<{ shelves: { results: string[] }; items: Record[] }>(
    app,
    "GET",
    "/v1/browse?view=library&group=songs&limit=60",
  )).data;
  const byId = new Map(page.items.map((r) => [r.id, r]));
  return page.shelves.results.slice(0, count).map((id) => {
    const album = byId.get(byId.get(id)!.parent_id!)!;
    const composite = [album.parent_id, album.id, id].join("/");
    return { id, title: byId.get(id)!.title, row: composite, composite };
  });
}
// The web host can list a view a moment before it draws it.
async function pressSoon(app: App, selector: string) {
  for (let attempt = 0;; attempt++) {
    await app.waitFor(selector, slow);
    try {
      return await app.press(selector);
    } catch (error) {
      if (attempt >= 5 || !String(error).includes("no native view")) throw error;
      await new Promise((done) => setTimeout(done, 500));
    }
  }
}
async function allSongs(app: App, first: Song) {
  await pressSoon(app, "id:tab-Music");
  await pressSoon(app, "id:side-Songs");
  await app.waitFor("id:track-" + first.row, slow);
}
async function addToPlaylist(app: App, song: Song, playlist: string) {
  await app.press("id:track-more-" + song.row);
  // A platform host opens a submenu by its row; the headless engine by hovering it.
  await (serverTarget()
    ? app.press("id:action-Add to playlist")
    : app.hover("id:action-Add to playlist"));
  await app.waitFor("id:action-" + playlist);
  await app.press("id:action-" + playlist);
}
const y = (app: App, song: Song) => app.layout("id:listed-" + song.row)!.y;

serverTest(
  "a playlist page shows the server's playlist; edits, names and Undo go through operations",
  async () => {
    const app = await serverApp();
    const [a, b, c] = await songs(app, 3);
    await allSongs(app, a);

    // An unnamed playlist takes the server's next free name.
    await addToPlaylist(app, a, "New playlist");
    await app.waitUntil(() => shows(app, "Added to New playlist 1"), slow);
    expect(sent(app, "playlists")[0]).toMatchObject({ op: "create", items: [a.id] });
    expect(sent(app, "playlists")[0].name).toBeUndefined();
    const id = Object.keys(await playlists(app))[0];
    expect(id).toMatch(/^playlist-/);
    await addToPlaylist(app, b, "New playlist 1");
    await app.waitUntil(() => sent(app, "playlists").length === 2, slow);
    await addToPlaylist(app, c, "New playlist 1");
    await eventually(async () => (await playlists(app))[id].count === 3);

    await pressSoon(app, "id:playlist/" + id);
    await app.waitFor("id:listed-" + c.row, slow);
    expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe("3");
    expect(y(app, a)).toBeLessThan(y(app, b));
    expect(y(app, b)).toBeLessThan(y(app, c));

    // Names: the server refuses, the dialog says why and stays open.
    await elsewhere(app, "playlists", { op: "create", name: "Night drive" });
    await app.waitUntil(() => app.texts().includes("Night drive"), slow);
    await app.press("id:playlist-actions");
    await app.press("id:action-Rename");
    await app.clear("id:playlist-name");
    await app.type("id:playlist-name", "loved SONGS");
    await app.press("id:playlist-name-save");
    await app.waitUntil(() => shows(app, "The server refused this name."), slow);
    expect(app.shows("id:playlist-name")).toBe(true);
    // The refusal is announced and read with its field.
    expect(app.accessibility("id:playlist-name-error")?.role).toBe("alert");
    await app.clear("id:playlist-name");
    await app.type("id:playlist-name", "night drive ");
    await app.press("id:playlist-name-save");
    await app.waitUntil(() => shows(app, "You already have a playlist named night drive."), slow);
    await app.clear("id:playlist-name");
    await app.type("id:playlist-name", "Road trip");
    await app.submit("id:playlist-name");
    await app.waitFor("id:playlist-name", { ...slow, state: "gone" });
    await app.waitUntil(() => shows(app, "Renamed New playlist 1 to Road trip"), slow);

    // Moves name the song that follows, in the server's order.
    await app.press("id:track-more-" + a.row);
    await app.press("id:action-Move down");
    await eventually(async () =>
      (await playlists(app))[id].tracks.join() === [b.id, a.id, c.id].join()
    );
    expect(sent(app, "playlists").find((o) => o.op === "move")).toMatchObject({
      id,
      item: a.id,
      before: c.id,
    });
    await app.waitUntil(() => y(app, b) < y(app, a), slow);
    await app.drag("id:listed-" + c.row, "id:listed-" + b.row);
    await eventually(async () =>
      (await playlists(app))[id].tracks.join() === [c.id, b.id, a.id].join()
    );
    await app.waitUntil(() => y(app, c) < y(app, b), slow);

    // Undo puts a removed song back before the one that followed it.
    await app.press("id:playlist-remove-" + b.row);
    await app.waitFor("id:listed-" + b.row, { ...slow, state: "gone" });
    await eventually(async () => (await playlists(app))[id].count === 2);
    await app.waitUntil(() => app.texts()[app.texts().indexOf("SONGS") + 1] === "2", slow);
    await app.press("label:Undo");
    await eventually(async () =>
      (await playlists(app))[id].tracks.join() === [c.id, b.id, a.id].join()
    );
    expect(sent(app, "playlists").at(-1)).toMatchObject({
      op: "add",
      id,
      items: [b.id],
      before: a.id,
    });
    await app.waitFor("id:listed-" + b.row, slow);

    // Delete names the revision it saw; Undo makes it again with its songs.
    await app.press("id:playlist-actions");
    await app.press("id:action-Delete playlist");
    await app.press("id:confirm-action");
    await app.waitUntil(() => shows(app, "Deleted Road trip"), slow);
    expect(sent(app, "playlists").find((o) => o.op === "delete")?.expected_revision).toMatch(
      /^\d+$/,
    );
    await app.press("label:Undo");
    await eventually(async () =>
      Object.values(await playlists(app)).some((p) => p.name === "Road trip")
    );
    const back = Object.entries(await playlists(app)).find(([, p]) => p.name === "Road trip")!;
    expect(back[0]).not.toBe(id);
    expect(back[1].tracks).toEqual([c.id, b.id, a.id]);
  },
  180000,
);

serverTest(
  "hearts and Loved songs use the server's track IDs, whatever reference another device sent",
  async () => {
    const app = await serverApp();
    const [a, b] = await songs(app, 2);
    await allSongs(app, a);
    await app.press("id:love-" + a.row);
    await eventually(async () => (await loved(app)).includes(a.id));
    expect(sent(app, "loved")[0]).toMatchObject({ op: "add", items: [a.id] });

    // Another device loves a song by its artist/album/track reference.
    await elsewhere(app, "loved", { op: "add", items: [b.composite] });
    expect(await loved(app)).toEqual([b.id, a.id]);
    await app.waitUntil(() => app.accessibility("id:love-" + b.row)?.selected === true, slow);
    expect(app.accessibility("id:love-" + a.row)?.selected).toBe(true);

    await app.press("id:side-Loved songs");
    await app.waitFor("id:track-" + a.row, slow);
    expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe("2");
    // The page opens in title order.
    expect(app.layout("id:track-" + a.row)!.y).toBeLessThan(app.layout("id:track-" + b.row)!.y);
    await app.press("id:love-" + a.row);
    await app.waitFor("id:track-" + a.row, { ...slow, state: "gone" });
    expect(await loved(app)).toEqual([b.id]);
    await app.waitUntil(() => app.texts()[app.texts().indexOf("SONGS") + 1] === "1", slow);
  },
  60000,
);

serverTest(
  "a session sees another session's playlist edits, and a stale move is not replayed",
  async () => {
    const one = await serverApp();
    const [a, b, c] = await songs(one, 3);
    const made =
      (await elsewhere(one, "playlists", { op: "create", name: "Shared mix", items: [a.id, b.id] }))
        .data;
    const id = made.id!;
    const two = await serverApp();
    await allSongs(one, a);
    await one.waitFor("id:playlist/" + id, slow);
    await one.press("id:playlist/" + id);
    await one.waitFor("id:listed-" + b.row, slow);

    // The other session adds a song; this page reads the server's rows again.
    await allSongs(two, a);
    await addToPlaylist(two, c, "Shared mix");
    await one.waitFor("id:listed-" + c.row, slow);
    expect(one.texts()[one.texts().indexOf("SONGS") + 1]).toBe("3");

    // Without the feed, this session moves a song before one already gone.
    await setFaults({ path: "/v1/profile/changes", status: 503 });
    try {
      await elsewhere(one, "playlists", { op: "remove", id, item: c.id });
      await one.press("id:track-more-" + a.row);
      await one.press("id:action-Move down");
      await one.waitUntil(() => shows(one, "so the song stayed in its place"), slow);
    } finally {
      await setFaults();
    }
    const moves = sent(one, "playlists").filter((o) => o.op === "move");
    expect(moves.length).toBe(1);
    expect(moves[0]).toMatchObject({ item: a.id, before: c.id });
    expect((await playlists(one))[id].tracks).toEqual([a.id, b.id]);
    // The conflict's state replaces the page: the removed song leaves it.
    await one.waitFor("id:listed-" + c.row, { ...slow, state: "gone" });
    expect(one.layout("id:listed-" + a.row)!.y).toBeLessThan(one.layout("id:listed-" + b.row)!.y);
  },
  60000,
);

async function openPlaylist(app: App, id: string, first: Song) {
  await allSongs(app, first);
  await pressSoon(app, "id:playlist/" + id);
  await app.waitFor("id:listed-" + first.row, slow);
}

serverTest(
  "an Undo whose next song is gone adds the song last, and a quick Undo shows after a slow reload",
  async () => {
    const app = await serverApp();
    const [a, b, c, d] = await songs(app, 4);
    const id = (await elsewhere(app, "playlists", {
      op: "create",
      name: "Undo mix",
      items: [a.id, b.id, c.id],
    })).data.id!;
    await openPlaylist(app, id, a);

    // Without the feed, another device removes the song that followed b.
    await setFaults({ path: "/v1/profile/changes", status: 503 });
    try {
      await app.press("id:playlist-remove-" + b.row);
      await app.waitUntil(() => shows(app, "Removed " + b.title + " from Undo mix"), slow);
      await elsewhere(app, "playlists", { op: "remove", id, item: c.id });
      await app.press("label:Undo");
      await app.waitUntil(
        () => sent(app, "playlists").filter((o) => o.op === "add").length === 2,
        slow,
      );
    } finally {
      await setFaults();
    }
    const [first, again] = sent(app, "playlists").filter((o) => o.op === "add");
    expect([first.before, again.before, again.op_id === first.op_id]).toEqual([c.id, null, false]);
    expect((await playlists(app))[id].tracks).toEqual([a.id, b.id]);
    await app.waitFor("id:listed-" + b.row, slow);

    // The page's first reload is slow; the Undo's reload still runs after it.
    await elsewhere(app, "playlists", { op: "add", id, items: [d.id] });
    await app.waitFor("id:listed-" + d.row, slow);
    await setFaults({ path: "/v1/browse", query: { view: "playlist" }, delay: 2500, times: 1 });
    try {
      await app.press("id:playlist-remove-" + d.row);
      await app.waitUntil(() => shows(app, "Removed " + d.title + " from Undo mix"), slow);
      await app.press("label:Undo");
      await eventually(async () => (await playlists(app))[id].tracks.includes(d.id));
    } finally {
      await setFaults();
    }
    await app.waitFor("id:listed-" + d.row, slow);
    expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe("3");
  },
  90000,
);

serverTest("a refused heart rolls back, before and after Loved songs has loaded", async () => {
  // Before the feed answers, a refused heart puts back what showed.
  await setFaults({ path: "/v1/profile/changes", status: 503 });
  try {
    const early = await serverApp();
    const [a] = await songs(early, 1);
    await allSongs(early, a);
    await setFaults(
      { path: "/v1/profile/changes", status: 503 },
      { method: "POST", path: "/v1/profile/loved/ops", status: 400, times: 1 },
    );
    await early.press("id:love-" + a.row);
    await early.waitUntil(() => shows(early, "Could not update Loved songs."), slow);
    await early.waitUntil(() => early.accessibility("id:love-" + a.row)?.selected === false, slow);
    expect(await loved(early)).not.toContain(a.id);
  } finally {
    await setFaults();
  }
  // After it loaded, the server's Loved songs show again.
  const app = await serverApp();
  const [a, b] = await songs(app, 2);
  await elsewhere(app, "loved", { op: "add", items: [b.id] });
  await allSongs(app, a);
  await app.waitUntil(() => app.accessibility("id:love-" + b.row)?.selected === true, slow);
  await setFaults({ method: "POST", path: "/v1/profile/loved/ops", status: 400, times: 1 });
  try {
    await app.press("id:love-" + b.row);
    await app.waitUntil(() => shows(app, "Could not update Loved songs."), slow);
  } finally {
    await setFaults();
  }
  await app.waitUntil(() => app.accessibility("id:love-" + b.row)?.selected === true, slow);
}, 60000);

serverTest(
  "an unconfirmed create says it may be saved, and Try again sends the same op_id",
  async () => {
    const app = await serverApp();
    const [a] = await songs(app, 1);
    const before = Object.keys(await playlists(app)).length;
    await allSongs(app, a);
    // Every attempt reaches the server, and every answer is lost.
    await setFaults({ method: "POST", path: "/v1/profile/playlists/ops", lose: true, times: 4 });
    try {
      await addToPlaylist(app, a, "New playlist");
      await app.waitUntil(
        () => shows(app, "The server did not confirm this change. It may already be saved."),
        {
          timeout: 30000,
        },
      );
    } finally {
      await setFaults();
    }
    await app.press("label:Try again");
    await app.waitUntil(() => shows(app, "Added to New playlist"), slow);
    const creates = sent(app, "playlists").filter((o) => o.op === "create");
    // One quiet second attempt, then the one the listener asked for.
    expect(creates.length).toBe(3);
    expect(new Set(creates.map((o) => o.op_id)).size).toBe(1);
    expect(Object.keys(await playlists(app)).length).toBe(before + 1);
  },
  90000,
);

serverTest(
  "Loved songs waits for the server without a fake zero, and a failed read offers Retry",
  async () => {
    await setFaults(
      { path: "/v1/profile/changes", status: 503 },
      { path: "/v1/profile/loved", status: 503 },
    );
    let app: App;
    try {
      app = await serverApp();
      const [a] = await songs(app, 1);
      await elsewhere(app, "loved", { op: "add", items: [a.id] });
      // Music's home shows no count on the Loved songs card until it arrives.
      await pressSoon(app, "id:tab-Music");
      await app.waitFor("id:playlist-Loved songs", slow);
      await app.waitUntil(() => shows(app, "Could not load"), slow);
      // The automatic lists next to it may have none.
      expect(app.texts().some((t, i, all) => t === "Loved songs" && all[i + 1] === "0 songs"))
        .toBe(false);
      await allSongs(app, a);
      await pressSoon(app, "id:side-Loved songs");
      await app.waitFor("id:music-profile-error", slow);
      expect(app.texts().some((t) => t.startsWith("0 SONG"))).toBe(false);
      expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe("…");
      expect(app.accessibility("id:music-profile-error")?.role).toBe("alert");
    } finally {
      await setFaults();
    }
    const total = (await loved(app!)).length;
    await app!.press("id:music-profile-retry");
    await app!.waitUntil(() => {
      const texts = app!.texts();
      return texts[texts.indexOf("SONGS") + 1] === String(total);
    }, slow);
    expect(app!.shows("id:music-profile-error")).toBe(false);
  },
  60000,
);
