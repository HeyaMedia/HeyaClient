// A cover that the AI provider paints: it is seen first, and changes the playlist only when kept.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const uuid = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const png = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

async function start(tasks: string[]) {
  const list = "playlist-" + uuid(50);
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
    ],
    lists: { [list]: [uuid(71)] },
    profile: { playlists: { [list]: { name: "Road", tracks: [uuid(71)] } } },
  });
  const s = { asked: [] as { path: string; body: string }[], refuse: "" };
  const get = network["GET " + origin + "/*"];
  network["GET " + origin + "/*"] = (r) =>
    new URL(r.url).pathname === "/v1/account/ai"
      ? { body: { on: true, may_use_history: false, state: "ready", tasks } }
      : get(r);
  const post = network["POST " + origin + "/*"];
  network["POST " + origin + "/*"] = (r) => {
    const path = decodeURIComponent(new URL(r.url).pathname);
    if (!path.includes("/cover")) return post(r);
    s.asked.push({ path, body: String(r.body ?? "") });
    if (!path.endsWith("/suggestion")) return { status: 204 };
    return s.refuse ? { status: 409, body: { code: s.refuse } } : { body: png };
  };
  const app = await open("../App.tsx", {
    width: 1280,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  await app.press("id:tab-Music");
  await app.waitFor("Road");
  await app.press("Road >> nth=0");
  await app.waitFor("id:playlist-actions");
  await app.press("id:playlist-actions");
  await app.waitFor("Add a cover");
  return { app, s, list };
}

test("a cover is painted, seen, and kept only when the person says so", async () => {
  const { app, s, list } = await start(["covers"]);
  await app.press("Paint a cover");
  await app.waitFor("id:paint-start");
  await app.type("id:paint-wish", "a lighthouse");
  s.refuse = "declined";
  await app.press("id:paint-start");
  await app.waitFor("id:paint-error");
  expect(app.shows("id:paint-keep")).toBe(false);
  s.refuse = "";
  await app.press("id:paint-start");
  await app.waitFor("id:painted-cover");
  const path = "/v1/playlists/" + list + "/cover";
  expect(s.asked.map((a) => a.path)).toEqual([path + "/suggestion", path + "/suggestion"]);
  expect(JSON.parse(s.asked[1]!.body)).toEqual({ wish: "a lighthouse" });
  await app.press("id:paint-keep");
  await app.waitFor("id:paint-wish", { state: "gone" });
  expect(s.asked.at(-1)!.path).toBe(path);
}, 30000);

test("the menu offers no painting where the server cannot do it", async () => {
  const { app } = await start(["assistant"]);
  expect(app.shows("Paint a cover")).toBe(false);
}, 30000);
