// A long library keeps its place while a mark or an import refreshes it.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

for (const mode of ["posters", "list", "details"]) {
  test("a mark and an import keep the place in a long library: " + mode, async () => {
    const items = Array.from({ length: 600 }, (_, i) => ({
      id: "s" + i,
      kind: "anime",
      title: String.fromCharCode(65 + Math.floor(i / 24)) + " show " + String(i).padStart(3, "0"),
      library_id: "l",
      children: 0,
      playable: true,
      watch_state: "unwatched",
      total_count: 1,
      watched_count: 0,
    })) as Catalog["items"];
    const catalog = {
      libraries: [{ id: "l", name: "Anime", kind: "anime", roots: 1 }],
      items,
    } as Catalog;
    const network = browseNetwork(catalog);
    const get = network["GET " + origin + "/*"];
    let content = 0;
    network["GET " + origin + "/*"] = (request) => {
      const path = new URL(request.url).pathname;
      const revision = { content: String(content), grants: "1" };
      if (path === "/v1/browse/revision") return { body: revision };
      const answer = get(request);
      return path === "/v1/browse"
        ? { ...answer, body: { ...(answer.body as object), revision } }
        : answer;
    };
    network["PUT " + origin + "/*"] = (request) => {
      const item = items.find((i) => i.id === new URL(request.url).pathname.split("/")[3])!;
      Object.assign(item, { watch_state: "watched", watched_count: 1, finished: true });
      return { body: item };
    };
    const key = JSON.stringify([origin, signedInStorage["heya.username"] ?? "", null, "tv"]);
    const app = await open("../App.tsx", {
      width: 1400,
      height: 920,
      platform: "macos",
      clock: {},
      network,
      storage: {
        ...signedInStorage,
        ["heya.library:" + key]: JSON.stringify({
          query: { quick: "all", sort: "title", descending: false },
          look: { mode, size: 0.5 },
        }),
      },
    });
    await app.waitFor("id:tab-TV");
    await app.press("id:tab-TV");
    await app.clock!.runFor(1000);
    await app.press("id:side-Library");
    await app.clock!.runFor(1000);
    for (let i = 0; i < 12; i++) {
      await app.wheel("id:results", { y: 700 });
      await app.clock!.runFor(300);
    }
    const row = (id: string) => "id:" + (mode === "details" ? "details-row-" : "result-") + id;
    const seen = () => {
      const list = app.layout("id:results")!;
      return items.flatMap((item) => {
        const at = app.layout(row(item.id));
        return at && at.y >= list.y && at.y < list.y + list.height
          ? [item.title + " at " + Math.round(at.y - list.y)]
          : [];
      });
    };
    const before = seen();
    expect(before.length).toBeGreaterThan(5);
    const target = items.find((item) => before[1].startsWith(item.title))!;
    await app.rightClick(row(target.id));
    await app.press("id:action-Mark as watched");
    // The next revision check reads the list again.
    await app.clock!.runFor(31_000);
    expect(target.watch_state).toBe("watched");
    expect(seen()).toEqual(before);

    content++;
    items.push({ ...items[0], id: "new", title: "Z show 999" });
    await app.clock!.runFor(31_000);
    expect(seen()).toEqual(before);
    app.dispose();
  });
}
