// Playlists from Plex, against an imitation of the server's routes.
import { expect, open, test } from "nsh/test";
import type { Schema } from "./api/client";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { fixtureId, network, origin, serverState, signedInStorage } from "./fixtures/server";
import { openArea } from "./testing/settings";

const uuid = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
type Answer = { status?: number; body?: any } | undefined;
type Asked = { method: string; url: string; body?: string | null };

function plex() {
  const title = (n: number, album: string) => ({
    id: uuid(n),
    title: "Harbor",
    artist: "A singer",
    album,
    year: 2001,
    duration_ms: 215000,
  });
  const song = (position: number, state: string, name: string) => ({
    position,
    state,
    proof: state === "found" ? "path" : null as string | null,
    kind: "track",
    title: name,
    artist: "A singer",
    album: "An album",
    season_number: null,
    episode_number: null,
    duration_ms: 215000,
    match: null as unknown,
    candidates: state === "unsure" ? [title(1, "First"), title(2, "Second")] : [],
  });
  const songs = [
    song(0, "found", "Road song"),
    song(1, "unsure", "Harbor"),
    song(2, "missing", "Lost song"),
  ];
  const s = {
    servers: [{ id: uuid(10), name: "Home" }],
    connection: null as null | Record<string, unknown>,
    signIn: "waiting",
    refused: null as string | null,
    run: null as null | { id: string; preview: boolean; state: string; lists: object[] },
    roots: [{
      remote_root: "/data/music",
      library: "Music",
      path: "/volumes/music",
      agreed: 30,
      by_hand: false,
      example: { remote: "/data/music/A/B/01.flac", local: "A/B/01.flac" },
    }] as Record<string, any>[],
    asked: [] as { method: string; path: string; body: any }[],
  };
  const list = (state: string, more = {}) => {
    const n = (of: string) => songs.filter((r) => r.state === of).length;
    return {
      remote_id: "7",
      name: "Road",
      state,
      read: state === "reading" ? 1 : 3,
      of: 3,
      found: n("found"),
      unsure: n("unsure"),
      missing: n("missing"),
      left_out: n("left_out"),
      list_id: null,
      error: null,
      ...more,
    };
  };
  const found = (machine_id: string, name: string, more: object) => ({
    machine_id,
    name,
    owner: null,
    owned: false,
    home: false,
    local: false,
    online: true,
    known: false,
    reason: null,
    ...more,
  });
  const signIn = () => ({
    id: uuid(20),
    code: "WXYZ",
    url: "https://app.plex.tv/auth#?code=WXYZ",
    expires_at: "2027-01-01T00:00:00Z",
    state: s.signIn,
    error: s.refused,
    servers: ["choose", "connecting"].includes(s.signIn)
      ? [
        found("m1", "Home", { owned: true, home: true, local: true, known: true }),
        found("m2", "Attic", { owner: "Anna" }),
        found("m3", "Barn", { owner: "Jonas", reason: "ask_admin" }),
      ]
      : [],
  });
  const answer = (method: string, path: string, query: URLSearchParams, body: any): Answer => {
    if (path === "/v1/admin/service-servers") {
      if (method === "GET") {
        const url = "http://192.168.1.2:32400";
        return { body: { servers: s.servers.map((x) => ({ ...x, url, accounts: 1 })) } };
      }
      if (body.url.includes("wrong")) return { status: 400, body: { code: "not_plex" } };
      s.servers.push({ id: uuid(11), name: body.name });
      return { status: 201, body: s.servers.at(-1) };
    }
    if (path.endsWith("/roots")) {
      if (method === "PUT") {
        s.roots = [
          ...s.roots.filter((x) => !x.by_hand),
          ...body.roots.map((x: object) => ({
            ...x,
            library: "By hand",
            path: "/somewhere",
            agreed: 0,
            by_hand: true,
            example: null,
          })),
        ];
      }
      return { body: { roots: s.roots } };
    }
    if (path.startsWith("/v1/admin/service-servers/") && method === "DELETE") {
      s.servers = s.servers.filter((x) => !path.endsWith(x.id));
      return { status: 204 };
    }
    if (path === "/v1/services") {
      return {
        body: {
          services: [{ service: "plex", servers: s.servers, connection: s.connection, run: s.run }],
        },
      };
    }
    if (path === "/v1/services/plex/sign-in") return { body: signIn() };
    if (path.startsWith("/v1/services/plex/sign-in/")) {
      if (method === "POST") {
        s.refused = null;
        s.signIn = "connecting";
      }
      if (s.signIn === "done") {
        s.connection = {
          server_id: uuid(10),
          server_name: "Home",
          remote_name: "listener",
          connected_at: "2026-12-25T00:00:00Z",
          checked_at: null,
          error: null,
        };
      }
      return { body: signIn() };
    }
    if (path === "/v1/services/plex/lists") {
      const base = { kind: "audio", smart: false, changed_at: null, reason: null, link: null };
      return {
        body: {
          lists: [
            { ...base, remote_id: "7", name: "Road", count: 3 },
            { ...base, remote_id: "8", name: "All songs", count: 377000, reason: "too_long" },
            { ...base, remote_id: "9", name: "Evening", count: 12 },
          ],
        },
      };
    }
    if (path === "/v1/services/plex/runs") {
      s.run = {
        id: uuid(body.preview ? 30 : 31),
        preview: body.preview,
        state: "running",
        lists: [list("reading")],
      };
      return { status: 202, body: s.run };
    }
    if (/\/items$/.test(path)) {
      const items = songs.filter((r) => r.state === query.get("filter"));
      return { body: { total: items.length, offset: 0, items } };
    }
    if (/\/items\/1$/.test(path) && method === "PUT") {
      songs[1] = { ...songs[1]!, state: "found", proof: "hand", candidates: [] };
      if (s.run) s.run.lists = [list("done")];
      return { body: songs[1] };
    }
    if (/\/runs\/[^/]+$/.test(path)) return s.run ? { body: s.run } : { status: 404 };
  };
  const finish = () => {
    s.run = { ...s.run!, state: "done", lists: [list("done")] };
  };
  return { s, answer, finish };
}

async function start(
  from: ReturnType<typeof plex>,
  area = "Import and export",
  entry = "./testing/PlexApp.tsx",
) {
  const state = serverState();
  const normal = network(state);
  const app = await open(entry, {
    width: 1100,
    height: 760,
    platform: "macos",
    storage: signedInStorage,
    network: Object.fromEntries(
      Object.entries(normal).map(([key, route]) => [key, (r: Asked): any => {
        const url = new URL(r.url);
        if (
          r.url.startsWith(origin) && /^\/v1\/(admin\/service-servers|services)/.test(url.pathname)
        ) {
          const body = r.body ? JSON.parse(r.body) : undefined;
          from.s.asked.push({ method: r.method, path: url.pathname, body });
          return from.answer(r.method, url.pathname, url.searchParams, body) ??
            { status: 404, body: { code: "not_found" } };
        }
        return route(r as never);
      }]),
    ),
  });
  const says = (part: string) =>
    app.waitUntil(() => app.texts().some((line) => line.includes(part)), { timeout: 8000 });
  await app.press("id:settings");
  await openArea(app, area);
  return { app, says };
}

test("a playlist from Plex is looked at, decided and imported", async () => {
  const from = plex();
  const { app, says } = await start(from);
  await app.waitFor("id:plex-connect");
  await app.press("id:plex-connect");
  await app.press("id:plex-continue");
  await says("WXYZ");
  from.s.signIn = "choose";
  await app.waitFor("id:plex-found-m1");
  await says("Your server  ·  On this network  ·  Already added here");
  await says("Shared by Anna  ·  Remote");
  expect(app.accessibility("id:plex-found-m3")?.disabled).toBe(true);
  await says("An administrator has to add this server first.");

  // A server that does not answer leads back to the choice.
  await app.press("id:plex-found-m2");
  await says("Connecting to the server…");
  expect(from.s.asked.at(-1)?.path).toContain("/v1/services/plex/sign-in/");
  from.s.refused = "server_unreachable";
  from.s.signIn = "choose";
  await says("The Plex server does not answer.");
  await app.press("id:plex-found-m1");
  await says("Connecting to the server…");
  expect(from.s.asked.filter((a) => a.path.endsWith("/server")).map((a) => a.body)).toEqual([
    { machine_id: "m2" },
    { machine_id: "m1" },
  ]);
  from.s.signIn = "done";
  await says("Connected to Home as listener");

  await app.press("id:plex-import-open");
  await says("This playlist is too long to import.");
  expect(app.accessibility("id:plex-list-8")?.disabled).toBe(true);
  expect(app.accessibility("id:plex-preview")?.disabled).toBe(true);
  await app.press("id:plex-all");
  await says("Look at 2 playlists");
  await app.press("id:plex-all");
  await says("Choose a playlist");
  await app.press("id:plex-list-7");
  await app.press("id:plex-preview");
  await says("Reading  ·  1 of 3");
  expect(from.s.asked.at(-1)!.path).toBe("/v1/services/plex/runs");
  expect(from.s.asked.at(-1)!.body).toEqual({ preview: true, lists: [{ remote_id: "7" }] });
  from.finish();
  await says("1 found  ·  1 unsure  ·  1 missing");

  // The unsure songs come first, each with what it could be.
  await app.press("id:plex-songs-7");
  await app.waitFor("id:import-choose-1-" + uuid(2));
  await app.press("id:import-choose-1-" + uuid(2));
  await says("2 found  ·  1 missing");
  expect(from.s.asked.find((a) => a.method === "PUT")!.body)
    .toEqual({ choice: "entity", entity_id: uuid(2) });
  await app.waitFor("id:import-back-1");

  // Closing imports nothing, and the card offers the same preview again.
  await says("Nothing is imported yet");
  await app.press("id:close-plex-import");
  await says("1 playlist looked at: 2 found, 1 missing.");
  expect(from.s.asked.some((a) => a.body?.preview === false)).toBe(false);
  expect(app.accessibility("id:plex-import-open")?.name).toContain("Import 1 playlist");
  await app.press("id:plex-import-open");
  await app.waitFor("id:plex-waits");

  await app.press("id:plex-import-now");
  await says("Importing…");
  const sent = from.s.asked.filter((a) => a.path.endsWith("/runs")).at(-1)!.body;
  expect(sent.preview).toBe(false);
  expect(sent.from_run).toBe(uuid(30));
  expect(sent.lists[0].target.new.name).toBe("Road");
  from.finish();
  await says(
    "1 playlist with 2 songs is here. 1 song was not found. They stay linked to Plex. Heya looks for changes every hour.",
  );
  await app.waitFor("id:plex-show");
  await app.press("id:close-plex-import");
  await says("Choose playlists");
}, 40000);

test("a playlist that fails says why, and the import does not claim it", async () => {
  const from = plex();
  from.s.connection = { server_id: uuid(10), remote_name: "listener", error: null };
  const { app, says } = await start(from);
  await app.waitFor("id:plex-import-open");
  await app.press("id:plex-import-open");
  await app.waitFor("id:plex-list-7");
  await app.press("id:plex-list-7");
  await app.press("id:plex-preview");
  await says("Reading");
  from.finish();
  await app.waitFor("id:plex-import");
  await app.press("id:plex-import");
  await says("Importing…");
  const [list] = from.s.run!.lists;
  from.s.run = {
    ...from.s.run!,
    state: "done",
    lists: [{ ...list, state: "failed", error: "linked_elsewhere" }],
  };
  await says("No playlist was imported.");
  await says("takes changes from another Plex playlist already");
  expect(app.shows("id:plex-show")).toBe(false);
}, 40000);

test("a server restart in the middle of an import leads back to the choice", async () => {
  const from = plex();
  from.s.connection = { server_id: uuid(10), remote_name: "listener", error: null };
  const { app, says } = await start(from);
  await app.waitFor("id:plex-import-open");
  await app.press("id:plex-import-open");
  await app.waitFor("id:plex-list-7");
  await app.press("id:plex-list-7");
  await app.press("id:plex-preview");
  await says("Reading");
  from.s.run = null;
  await says("The server restarted and lost this import.");
  await app.waitFor("id:plex-list-7");
}, 30000);

test("the app opens with the import from Plex", async () => {
  const { app } = await start(plex(), undefined, "./App.tsx");
  await app.waitFor("id:plex-connect");
}, 20000);

test("an administrator adds and removes a Plex server", async () => {
  const from = plex();
  const { app, says } = await start(from);
  await app.waitFor("id:plex-advanced-open");
  await app.press("id:plex-advanced-open");
  await app.waitFor("id:plex-server-add");
  await app.press("id:plex-server-add");
  await app.type("id:plex-server-name", "Cabin");
  await app.type("id:plex-server-url", "192.168.1.9");
  await app.press("id:plex-server-save");
  await says("Enter the address with http://");
  expect(from.s.asked.some((a) => a.method === "POST")).toBe(false);
  await app.clear("id:plex-server-url");
  await app.type("id:plex-server-url", "http://wrong.test");
  await app.press("id:plex-server-save");
  await says("No Plex server answers at this address.");
  await app.clear("id:plex-server-url");
  await app.type("id:plex-server-url", "http://192.168.1.9:32400");
  await app.press("id:plex-server-save");
  await app.waitFor("id:plex-server-" + uuid(11));
  await app.press("id:plex-server-remove-" + uuid(11));
  await says("no longer take changes from Plex");
  await app.press("id:confirm-action");
  await app.waitUntil(() => !app.shows("id:plex-server-" + uuid(11)));
}, 30000);

test("a playlist says what Plex changed, and removes many songs only when told to", async () => {
  const id = uuid(50);
  const decided: unknown[] = [];
  const link: Record<string, any> = {
    service: "plex",
    direction: "in",
    remote_name: "Road",
    generated: false,
    synced_at: "2026-12-25T00:00:00Z",
    error: null,
    found: 60,
    unsure: 0,
    missing: 1,
    left_out: 0,
    waiting: { reason: "large_removal", token: uuid(60), added: 0, removed: 31, entries: 60 },
  };
  let stale = true;
  const list = "playlist-" + id;
  const app = await open("./testing/PlexReadApp.tsx", {
    width: 1280,
    height: 800,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork({
      libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
      items: [],
      lists: { [list]: [] },
      profile: { playlists: { [list]: { name: "Road", tracks: [] } } },
    }, (r) => {
      const path = new URL(r.url).pathname;
      if (path === "/v1/lists/" + id + "/link") return { body: { link } };
      if (path.endsWith("/link/items")) return { body: { total: 0, offset: 0, items: [] } };
      if (path.endsWith("/link/decision")) {
        decided.push(JSON.parse(r.body!));
        if (stale) {
          stale = false;
          link.waiting = { ...link.waiting, token: uuid(61), removed: 32 };
          return { status: 409, body: { code: "changed" } };
        }
        link.waiting = null;
        return { body: { link } };
      }
    }),
  });
  const says = (part: string) =>
    app.waitUntil(() => app.texts().some((line) => line.includes(part)), { timeout: 8000 });
  await app.press("id:tab-Music");
  await app.waitFor("Road");
  await app.press("Road >> nth=0");
  await app.waitFor("id:playlist-actions");
  await app.wait(300);
  await app.press("id:playlist-actions");
  await app.press("id:action-Sync with Plex");
  await says("Plex now has 31 songs fewer. Remove them here too? The playlist has 60 songs.");
  await app.press("id:plex-link-accept");
  await says("Look at the new numbers.");
  await says("Plex now has 32 songs fewer.");
  await app.press("id:plex-link-accept");
  await app.waitUntil(() => !app.shows("id:plex-link-waits"));
  // Writing back is a step of its own and still off.
  await says("Writing your changes back to Plex comes later.");
  expect(app.shows("id:plex-write-look")).toBe(false);
  expect(decided).toEqual([{ token: uuid(60), accept: true }, { token: uuid(61), accept: true }]);
}, 30000);

test(
  "a playlist is written to Plex only after its changes were shown, and can be put back",
  async () => {
    const id = uuid(50);
    const at = "/v1/lists/" + id + "/link";
    const line = (title: string) => ({ title, artist: "A singer", album: "An album" });
    const plan = (token: number, more = {}) => ({
      token: uuid(token),
      add: [],
      remove: [],
      move: [],
      not_there: [],
      here_added: 0,
      here_removed: 0,
      ...more,
    });
    const link: Record<string, any> = {
      service: "plex",
      direction: "in",
      remote_name: "Road",
      generated: false,
      synced_at: "2026-12-25T00:00:00Z",
      original_at: null,
      error: null,
      found: 60,
      unsure: 0,
      missing: 0,
      left_out: 0,
      waiting: null,
    };
    const sent: string[] = [];
    let shown = plan(70, {
      add: [line("Harbor")],
      move: Array.from({ length: 60 }, (_, n) => line("Moved " + n)),
      not_there: [line("Only here")],
    });
    let refused = "read_only";
    let moved = true;
    const list = "playlist-" + id;
    const app = await open("./testing/PlexApp.tsx", {
      width: 1280,
      height: 800,
      platform: "macos",
      storage: signedInStorage,
      network: browseNetwork({
        libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
        items: [],
        lists: { [list]: [] },
        profile: { playlists: { [list]: { name: "Road", tracks: [] } } },
      }, (r) => {
        const path = new URL(r.url).pathname;
        if (!path.startsWith(at)) return;
        const token = r.body ? JSON.parse(r.body).token : "";
        if (r.method !== "GET" && !path.endsWith("/preview")) {
          sent.push([r.method, path.slice(at.length), token].filter(Boolean).join(" "));
        }
        switch (r.method + " " + path.slice(at.length)) {
          case "GET ":
            return { body: { link } };
          case "GET /items":
            return { body: { total: 0, offset: 0, items: [] } };
          case "POST /write/preview":
            return refused ? { status: 409, body: { code: refused } } : { body: shown };
          case "PUT /write":
            if (moved) {
              moved = false;
              shown = plan(71, { add: [line("Harbor"), line("Lantern")] });
              return { status: 409, body: { code: "changed" } };
            }
            Object.assign(link, { direction: "both", original_at: "2026-12-25T01:00:00Z" });
            return { body: { link } };
          case "POST /run":
            shown = plan(72, { remove: [line("Gone")], here_removed: 30 });
            link.waiting = {
              reason: "large_removal",
              token: uuid(72),
              added: 0,
              removed: 31,
              entries: 60,
            };
            return { body: { link } };
          case "POST /decision":
            Object.assign(link, { direction: "in", waiting: null });
            return { body: { link } };
          case "POST /original/preview":
            return { body: plan(73, { remove: [line("Lantern")] }) };
          case "PUT /original":
            Object.assign(link, { direction: "in", original_at: null });
            return { body: { link } };
        }
      }),
    });
    const says = (part: string) =>
      app.waitUntil(() => app.texts().some((text) => text.includes(part)), { timeout: 8000 });
    await app.press("id:tab-Music");
    await app.waitFor("Road");
    await app.press("Road >> nth=0");
    await app.waitFor("id:playlist-actions");
    await app.wait(300);
    await app.press("id:playlist-actions");
    await app.press("id:action-Sync with Plex");
    await says("Nothing is written to Plex.");
    expect(app.shows("id:plex-back-look")).toBe(false);

    // A playlist that Plex does not let the account change.
    await app.press("id:plex-write-look");
    await says("Your Plex account may not change this playlist.");
    refused = "";

    // The changes are shown, and Cancel writes nothing.
    await app.press("id:plex-write-look");
    await app.waitFor("id:plex-add");
    await says("These stay in Heya only.");
    expect(app.texts()).not.toContain("Moved 55");
    await app.press("id:plex-move-more");
    await says("Moved 55");
    await app.press("id:plex-plan-cancel");
    await app.waitFor("id:plex-write-look");
    expect(sent).toEqual([]);

    // What changed since is shown again before it is written.
    await app.press("id:plex-write-look");
    await app.waitFor("id:plex-plan-confirm");
    await app.press("id:plex-plan-confirm");
    await says("The playlist changed in the meantime.");
    await says("Lantern");
    await app.press("id:plex-plan-confirm");
    await says("Changes go both ways");
    expect(sent).toEqual(["PUT /write " + uuid(70), "PUT /write " + uuid(71)]);

    // A large removal waits with its titles. Keeping the songs turns writing off.
    await app.press("id:plex-link-run");
    await says("Remove 1 song from the playlist in Plex and 30 songs from the playlist here?");
    await says("Gone");
    await app.press("id:plex-link-keep");
    await says("Nothing was removed. Heya no longer writes Road to Plex.");
    await says("Nothing is written to Plex.");
    expect(sent.at(-1)).toBe("POST /decision " + uuid(72));

    // A write that stopped halfway is finished first.
    refused = "write_unfinished";
    await app.press("id:plex-write-look");
    await says("Press Check now, and Heya finishes it first.");
    refused = "";
    // Plex changed since, so it can only be given up. Writing is off by then.
    link.waiting = {
      reason: "remote_changed",
      token: uuid(74),
      added: 0,
      removed: 0,
      entries: 60,
    };
    await app.press("id:plex-write-look");
    await app.press("id:plex-plan-cancel");
    await app.press("id:close-plex-playlist");
    await app.press("id:playlist-actions");
    await app.press("id:action-Sync with Plex");
    await says("A write to Plex stopped halfway");
    expect(app.shows("id:plex-link-accept")).toBe(false);
    await app.press("id:plex-link-keep");
    await says("Heya no longer writes Road to Plex.");
    expect(sent.at(-1)).toBe("POST /decision " + uuid(74));

    await app.press("id:plex-back-look");
    await says("Plex gets the playlist back as it was");
    await app.press("id:plex-plan-confirm");
    await app.waitUntil(() => !app.shows("id:plex-back-look") && app.shows("id:plex-write-look"));
    expect(sent.at(-1)).toBe("PUT /original " + uuid(73));
  },
  40000,
);

test("a Plex folder is matched to a library folder by hand, and removed again", async () => {
  const from = plex();
  const { app, says } = await start(from);
  await app.waitFor("id:plex-advanced-open");
  await app.press("id:plex-advanced-open");
  const sent = () => from.s.asked.filter((a) => a.method === "PUT").at(-1)?.body.roots;
  await app.waitFor("id:plex-server-folders-" + uuid(10));
  await app.press("id:plex-server-folders-" + uuid(10));
  await says("30 files agree");
  await app.press("id:plex-root-add");
  await app.type("id:plex-root-remote", "music");
  await app.press("id:plex-root-save");
  await says("Enter the whole folder as Plex names it");
  await app.clear("id:plex-root-remote");
  await app.type("id:plex-root-remote", "/data/more/");
  await app.press("id:plex-root-save");
  await says("Choose the same folder in Heya.");
  await app.press("id:plex-root-path-" + fixtureId(2));
  await app.press("id:plex-root-save");
  await says("Entered by hand");
  // A folder that Heya found itself is not sent back.
  expect(sent().length).toBe(1);
  expect(sent()[0].remote_root).toBe("/data/more");
  await app.press("id:plex-root-remove-/data/more");
  await app.waitUntil(() => !app.shows("id:plex-root-/data/more"));
  expect(sent()).toEqual([]);
  await says("30 files agree");
}, 30000);

test("a playlist shows the entries that have no song here at their place", async () => {
  const id = uuid(50);
  const list = "playlist-" + id;
  const entry = (
    n: number,
    kind: "artist" | "album" | "track",
    title: string,
    parent?: number,
  ): Catalog["items"][number] => ({
    id: uuid(n),
    title,
    kind,
    parent_id: parent ? uuid(parent) : undefined,
    library_id: "records",
    children: 0,
    playable: kind === "track",
  });
  const network = browseNetwork({
    libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
    items: [
      entry(69, "artist", "Mira Holt"),
      entry(70, "album", "Tides", 69),
      entry(71, "track", "Harbor Lights", 70),
      entry(72, "track", "Night Ferry", 70),
    ],
    lists: { [list]: [uuid(71), uuid(72)] },
    profile: { playlists: { [list]: { name: "Road", tracks: [uuid(71), uuid(72)] } } },
  });
  const get = network["GET " + origin + "/*"];
  const gone = (position: number, title: string, after: number | null, state = "missing") => ({
    position,
    title,
    artist: "Mira Holt",
    album: "Tides",
    duration_ms: 200_000,
    state,
    after_item_id: after && uuid(after),
  });
  network["GET " + origin + "/*"] = (r) => {
    const answer = get(r);
    const q = new URL(r.url).searchParams;
    if (q.get("view") !== "playlist" || q.has("q")) return answer;
    const missing = [
      gone(1, "First Tide", null),
      gone(3, "Low Water", 71),
      gone(4, "Slack Water", 71, "unsure"),
      gone(6, "Last Tide", 72),
    ];
    return { body: { ...answer.body as Schema["BrowsePage"], missing, missing_count: 4 } };
  };
  const app = await open("./testing/PlexApp.tsx", {
    width: 1280,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  await app.press("id:tab-Music");
  await app.waitFor("Road");
  await app.press("Road >> nth=0");
  await app.waitFor("id:missing-song-6");
  const wanted = [
    "First Tide",
    "Harbor Lights",
    "Low Water",
    "Slack Water",
    "Night Ferry",
    "Last Tide",
  ];
  expect(app.texts().filter((t) => wanted.includes(t))).toEqual(wanted);
  expect(app.accessibility("id:missing-song-4")?.label).toBe(
    "Slack Water, Mira Holt, Not sure which song",
  );
  expect(app.texts()).toContain("NOT IN YOUR LIBRARY");
  // A search shows only songs.
  await app.type("id:playlist-search", "ferry");
  await app.waitFor("id:missing-song-6", { state: "gone" });
});
