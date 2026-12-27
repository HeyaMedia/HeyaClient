// What was watched and listened to in Plex, against an imitation of the server's routes.
import { expect, open, test } from "nsh/test";
import { network, origin, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

const uuid = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
type Asked = { method: string; url: string; body?: string | null };
const none = {
  found: 0,
  unsure: 0,
  missing: 0,
  left_out: 0,
  watched: 0,
  resume: 0,
  plays_dated: 0,
  plays_only_counted: 0,
  already_here: 0,
  newer_here: 0,
};

async function start(named = true) {
  const film = {
    position: 4,
    state: "unsure",
    proof: null as string | null,
    kind: "movie",
    title: "Night Ferry",
    artist: "",
    album: "",
    season_number: null,
    episode_number: null,
    duration_ms: 5400000,
    match: null,
    candidates: [
      { id: uuid(1), title: "Night Ferry", artist: "", album: "", year: 1999, duration_ms: null },
      { id: uuid(2), title: "Night Ferry", artist: "", album: "", year: 2016, duration_ms: null },
    ],
  };
  const movies = { ...none, kind: "movie", found: 20, watched: 18, resume: 2, newer_here: 1 };
  const s = {
    preview: null as any,
    last: null as any,
    history: true,
    kinds: [
      { ...movies, unsure: 1, missing: 3 },
      { ...none, kind: "track", found: 900, watched: 900, plays_dated: 1200, already_here: 40 },
    ] as any[],
    asked: [] as { method: string; path: string; body: any }[],
  };
  const make = (state: string, more = {}) => {
    s.preview = {
      id: uuid(40),
      state,
      done: 0,
      total: null,
      error_code: null,
      history: s.history,
      kinds: [],
      ...more,
    };
    return s.preview;
  };
  const answer = (method: string, path: string) => {
    const root = "/v1/services/plex/plays";
    if (path === "/v1/services") {
      const connection = {
        server_id: uuid(10),
        server_name: "Home",
        remote_name: "listener",
        connected_at: "2026-12-25T00:00:00Z",
        checked_at: null,
        error: null,
      };
      return {
        body: {
          services: [{
            service: "plex",
            servers: [],
            connection,
            run: null,
            play_preview: s.preview,
            plays: s.last,
          }],
        },
      };
    }
    if (path === root && method === "DELETE") {
      s.last = { ...s.last, undo: false, undone_at: "2026-12-26T01:00:00Z" };
      return { body: { plays: 1200, marks: 919, changed_since: 2 } };
    }
    if (path === root + "/preview") {
      return { status: 202, body: make("reading", { done: 200, total: 920 }) };
    }
    if (path.endsWith("/stop")) return { body: s.preview };
    if (path.endsWith("/items")) {
      return { body: { total: named ? 1 : 0, offset: 0, items: named ? [film] : [] } };
    }
    if (path.endsWith("/items/4")) {
      s.kinds[0] = { ...movies, found: 21, watched: 19, missing: 3 };
      return { body: make("ready", { kinds: s.kinds }) };
    }
    if (path.endsWith("/import")) return { status: 202, body: make("importing") };
    if (path.startsWith(root + "/preview/") && s.preview) return { body: s.preview };
    return { status: 404, body: { code: "not_found" } };
  };
  const normal = network(serverState());
  const app = await open("./support/PlexApp.tsx", {
    width: 1100,
    height: 760,
    platform: "macos",
    storage: signedInStorage,
    network: Object.fromEntries(
      Object.entries(normal).map(([key, route]) => [key, (r: Asked): any => {
        const { pathname } = new URL(r.url);
        if (!r.url.startsWith(origin) || !pathname.startsWith("/v1/services")) {
          return route(r as never);
        }
        const body = r.body ? JSON.parse(r.body) : undefined;
        s.asked.push({ method: r.method, path: pathname, body });
        return answer(r.method, pathname);
      }]),
    ),
  });
  const says = (part: string) =>
    app.waitUntil(() => app.texts().some((line) => line.includes(part)), { timeout: 8000 });
  await app.press("id:settings");
  await openArea(app, "Import and export");
  await app.waitFor("id:plex-plays-open");
  return { app, s, says, make };
}
const writes = (s: { asked: { method: string; path: string }[] }) =>
  s.asked.filter((a) => a.path.endsWith("/import"));

test("what was played in Plex is looked at, chosen, imported and taken back", async () => {
  const { app, s, says, make } = await start();
  await app.press("id:plex-plays-open");
  // Opening the window reads nothing yet.
  await says("Nothing in Plex changes.");
  expect(s.asked.some((a) => a.method === "POST")).toBe(false);
  await app.press("id:plex-plays-look");
  await says("200 titles read");
  make("ready", { kinds: s.kinds });
  await says("18 titles marked as played  ·  2 places to resume from");
  await says("1 newer in Heya and kept");
  await says("1 unsure  ·  3 not in your libraries");
  await says("900 titles marked as played  ·  1,200 plays with a date");

  // A choice changes the numbers.
  await app.press("id:plex-plays-titles");
  await app.press("id:import-choose-4-" + uuid(2));
  await says("19 titles marked as played");
  expect(s.asked.find((a) => a.method === "PUT")!.body)
    .toEqual({ choice: "entity", entity_id: uuid(2) });

  // Closing imports nothing.
  await app.press("id:close-plex-plays");
  await says("Ready: 919 titles marked as played");
  expect(writes(s).length).toBe(0);
  await app.press("id:plex-plays-open");
  await app.press("id:plex-plays-take-track");
  await app.press("id:plex-plays-import");
  await says("Importing…");
  expect(writes(s).length).toBe(1);
  expect(s.asked.find((a) => a.path.endsWith("/import"))!.body).toEqual({ kinds: ["movie"] });
  expect(app.shows("id:plex-plays-stop")).toBe(false);
  const kinds = [s.kinds[0]];
  make("done", { kinds });
  s.last = { at: "2026-12-26T00:00:00Z", kinds, undo: true, undone_at: null };
  await says("Imported: 19 titles marked as played  ·  2 places to resume from.");
  await app.press("id:close-plex-plays");

  await app.press("id:plex-plays-undo");
  await says("Titles that you played or changed here since keep their state.");
  expect(s.asked.some((a) => a.method === "DELETE")).toBe(false);
  await app.press("Undo import");
  await says("2 titles changed here since and stayed.");
  await says("The import was undone");
  expect(app.shows("id:plex-plays-undo")).toBe(false);
});

test("stopping, a restart of the server and a Plex without dates are explained", async () => {
  const { app, s, says, make } = await start(false);
  await app.press("id:plex-plays-open");
  await app.press("id:plex-plays-look");
  await app.press("id:plex-plays-stop");
  make("failed", { error_code: "stopped" });
  await says("Stopped. Nothing was imported.");
  await app.press("id:plex-plays-look");
  s.preview = null;
  await says("The server no longer has these numbers. Start a new preview.");

  s.history = false;
  await app.press("id:plex-plays-look");
  make("ready", { kinds: s.kinds });
  await says("Plex gave no dates for your plays.");
  // An account that may not see everything gets numbers without names.
  await app.press("id:plex-plays-titles");
  await says("Your account sees the number only, not the names.");
  // Without a kind there is nothing to import.
  await app.press("id:plex-plays-take-track");
  await app.press("id:plex-plays-take-movie");
  expect(app.accessibility("id:plex-plays-import")?.disabled).toBe(true);
  expect(writes(s).length).toBe(0);
});
