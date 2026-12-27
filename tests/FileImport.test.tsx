// Playlists from a file, against an imitation of the server's routes.
import { expect, open, test } from "nsh/test";
import { network, origin, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

const uuid = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
type Asked = { method: string; url: string; body?: string | null };

function start(refuse?: { status: number; body?: unknown }) {
  const list = (n: number, name: string, more = {}) => ({
    remote_id: uuid(n),
    name,
    state: "done",
    read: 3,
    of: 3,
    found: 2,
    unsure: 0,
    missing: 1,
    left_out: 0,
    unnamed: 0,
    list_id: null,
    error: null,
    ...more,
  });
  const s = {
    run: null as null | { id: string; preview: boolean; state: string; lists: object[] },
    asked: [] as { method: string; path: string; body: any }[],
  };
  const answer = (method: string, url: URL, body: string | null | undefined) => {
    const path = url.pathname.replace("/v1/services/file/runs", "");
    s.asked.push({ method, path: path + url.search, body });
    if (method === "POST" && !path) {
      if (refuse) return refuse;
      s.run = {
        id: uuid(30),
        preview: true,
        state: "done",
        lists: [
          list(1, "Road", { unnamed: 4 }),
          list(2, "Evening"),
          list(3, "Videos", { state: "failed", error: "unnamed" }),
        ],
      };
      return { status: 202, body: s.run };
    }
    if (path.endsWith("/import")) {
      s.run = {
        id: uuid(31),
        preview: false,
        state: "done",
        lists: [list(2, "Evening", { list_id: uuid(40) })],
      };
      return { status: 202, body: s.run };
    }
    if (path.endsWith("/items")) {
      return {
        body: {
          total: 1,
          offset: 0,
          items: [{
            position: 0,
            state: "missing",
            proof: null,
            kind: "track",
            title: "Lost song",
            artist: "A singer",
            album: "",
            season_number: null,
            episode_number: null,
            duration_ms: null,
            match: null,
            candidates: [],
          }],
        },
      };
    }
    return s.run ? { body: s.run } : { status: 404, body: { code: "not_found" } };
  };
  return { s, answer };
}

async function launch(from: ReturnType<typeof start>) {
  const normal = network(serverState());
  const app = await open("./support/FileImportApp.tsx", {
    width: 1100,
    height: 760,
    platform: "macos",
    storage: signedInStorage,
    network: Object.fromEntries(
      Object.entries(normal).map(([key, route]) => [key, (r: Asked): any => {
        const url = new URL(r.url);
        return r.url.startsWith(origin) && url.pathname.startsWith("/v1/services/file/")
          ? from.answer(r.method, url, r.body)
          : route(r as never);
      }]),
    ),
  });
  const says = (part: string) =>
    app.waitUntil(() => app.texts().some((line) => line.includes(part)), { timeout: 8000 });
  await app.press("id:settings");
  await openArea(app, "Import and export");
  await app.waitFor("id:file-import-open");
  await app.press("id:file-import-open");
  await says("shows what it finds before anything is made");
  await app.press("id:file-choose");
  return { app, says };
}

test("a file is looked at, and the chosen playlists are imported", async () => {
  const from = start();
  const { app, says } = await launch(from);
  await says("2 playlists looked at: 4 found, 2 missing.");
  expect(from.s.asked[0]!.path).toBe("?name=Playlist1.json");
  await says("4 without a title");
  await says("The file has no titles for these songs.");
  expect(app.shows("id:file-list-" + uuid(3))).toBe(false);

  await app.press("id:file-songs-" + uuid(2));
  await says("Lost song");
  // The first playlist stays out.
  await app.press("id:file-list-" + uuid(1));
  await says("Import 1 playlist");
  await app.press("id:file-import");
  await says("1 playlist with 2 songs is here. 1 song was not found.");
  const sent = from.s.asked.find((a) => a.path.endsWith("/import"))!;
  expect(sent.path).toBe("/" + uuid(30) + "/import");
  const { lists } = JSON.parse(sent.body);
  expect(lists.length).toBe(1);
  expect(lists[0].remote_id).toBe(uuid(2));
  expect(lists[0].target.new.name).toBe("Evening");
  await app.waitFor("id:file-show");
}, 40000);

test("a file without playlists and an old server say so", async () => {
  const { says } = await launch(start({ status: 400, body: { code: "no_playlists" } }));
  await says("Heya found no playlists in this file.");
  const old = await launch(start({ status: 404 }));
  await old.says("Your server is too old for this.");
}, 40000);
