import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const library = id(9999);
const show = (n: number) => ({
  id: id(n),
  library_id: library,
  title: "River " + String(n).padStart(3, "0"),
  kind: "tv",
  children: 0,
});

async function launch(size = 2, mode = "posters") {
  const catalog: Catalog = {
    libraries: [{ id: library, name: "Shows", kind: "tv", roots: size }],
    items: Array.from({ length: size }, (_, i) => show(i + 1)),
  };
  const lines: string[] = [];
  const network = browseNetwork(catalog);
  network["GET http://socket.test/lines"] = () => ({ body: lines.join("\n") });
  network["POST http://socket.test/lines"] = () => ({ status: 204 });
  const reads: string[] = [];
  const get = network["GET " + origin + "/*"];
  network["GET " + origin + "/*"] = (r) => {
    const url = new URL(r.url);
    const query = url.searchParams;
    const revision = { content: String(lines.length), grants: "1" };
    if (url.pathname === "/v1/browse/revision") {
      reads.push("revision");
      return { body: revision };
    }
    const answer = get(r);
    if (url.pathname !== "/v1/browse") return answer;
    reads.push(query.get("part") ?? query.get("view")!);
    return { ...answer, body: { ...(answer.body as object), revision } };
  };
  const app = await open("./support/SocketApp.tsx", {
    width: 1400,
    height: 920,
    platform: "macos",
    storage: {
      ...signedInStorage,
      ["heya.library:" + JSON.stringify([origin, signedInStorage["heya.username"], null, "tv"])]:
        JSON.stringify({
          query: { quick: "all", sort: "title", descending: false },
          look: { mode, size: 0.5 },
        }),
    },
    clock: {},
    network,
  });
  const pass = (ms: number) => app.clock!.runFor(ms);
  await pass(1500);
  const change = (n: number, op = "add", kind = "series", parent_id: string | null = null) => {
    lines.push(JSON.stringify({
      type: "catalog",
      changes: [{
        id: id(n),
        op,
        library_id: library,
        kind,
        sections: ["home", "tv"],
        parent_id,
        previous_parent_id: null,
      }],
    }));
  };
  async function tv(list = false) {
    await app.press("id:tab-TV");
    await pass(1000);
    if (list) {
      await app.press("id:side-Library");
      await pass(1000);
    }
    reads.length = 0;
  }
  reads.length = 0;
  return { app, catalog, change, lines, pass, reads, tv };
}

for (const page of ["Home", "TV", "Library"]) {
  test("a series arrives on the open " + page + " and its poster follows", async () => {
    const { app, catalog, change, pass, reads, tv } = await launch();
    if (page !== "Home") await tv(page === "Library");
    change(1, "update");
    await pass(2000);
    expect(reads).toEqual([]);
    const incoming = show(3);
    catalog.items.push(incoming);
    change(3);
    await pass(1200);
    expect(app.texts()).toContain(incoming.title);
    if (page === "Library") expect(app.accessibility("id:library-count")?.label).toBe("3 results");
    if (page !== "Home") expect(reads).not.toContain("outline");
    const view = page === "TV" ? "dashboard" : page === "Library" ? "library" : "outline";
    expect(reads).toContain(view);
    const poster = "/v1/items/" + incoming.id + "/artwork/poster";
    Object.assign(incoming, { title: "River delta", artwork: { poster: poster + "?w=320" } });
    change(3, "update");
    await pass(16000);
    expect(app.texts()).toContain("River delta");
    expect(app.requests().some((r) => new URL(r.url).pathname === poster)).toBe(true);
    catalog.items.pop();
    change(3, "remove");
    await pass(16000);
    expect(app.texts()).not.toContain("River delta");
    app.dispose();
  });
}

test("an episode joins the open series", async () => {
  const { app, catalog, change, pass, reads, tv } = await launch();
  const season = { ...show(10), kind: "season", number: 1, children: 1, parent_id: id(1) };
  const first = { ...show(11), kind: "episode", number: 1, parent_id: id(10) };
  catalog.items[0].children = 1;
  catalog.items.push(season, first);
  await tv(true);
  await app.press("id:result-" + id(1));
  await pass(1200);
  expect(app.texts()).toContain(first.title);
  reads.length = 0;
  catalog.items.push(show(99));
  change(99);
  await pass(1500);
  expect(reads).toEqual([]);
  season.children++;
  catalog.items.push({ ...first, id: id(12), title: "Low water", number: 2 });
  change(12, "add", "episode", season.id);
  await pass(1200);
  expect(reads).toContain("detail");
  expect(app.texts()).toContain("Low water");
  app.dispose();
});

for (const mode of ["list", "details", "posters"]) {
  test("an insertion above the visible TV titles keeps the place in " + mode, async () => {
    const { app, catalog, change, pass, tv } = await launch(400, mode);
    catalog.countTakes = 50;
    await tv(true);
    for (let i = 0; i < 10; i++) {
      await app.wheel("id:results", { y: 680 });
      await pass(300);
    }
    const row = (n: number) => "id:" + (mode === "details" ? "details-row-" : "result-") + id(n);
    const list = app.layout("id:results")!;
    const visible = catalog.items.flatMap((_, i) => {
      const at = app.layout(row(i + 1));
      return at && at.y >= list.y && at.y < list.y + list.height ? [i + 1] : [];
    });
    expect(visible.length).toBeGreaterThan(3);
    const target = row(visible[0]);
    const before = app.layout(target)!;
    catalog.items.push({ ...show(401), title: "Alder" });
    change(401);
    await pass(2000);
    expect(app.accessibility("id:library-count")?.label).toBe("401 results");
    expect(app.shows("id:letter-A")).toBe(true);
    // A second letter brings in the letter rail. That can change poster heights by one point.
    expect(Math.abs(app.layout(target)!.y - before.y)).toBeLessThan(2);
    catalog.items.pop();
    change(401, "remove");
    await pass(16000);
    expect(app.accessibility("id:library-count")?.label).toBe("400 results");
    expect(app.shows("id:letter-A")).toBe(false);
    expect(Math.abs(app.layout(target)!.y - before.y)).toBeLessThan(2);
    app.dispose();
  });
}

test("an open menu stays with its title when a series arrives ahead of it", async () => {
  const { app, catalog, change, pass, tv } = await launch();
  await tv(true);
  await app.rightClick("id:result-" + id(1));
  await pass(500);
  expect(app.shows("id:action-Mark as watched")).toBe(true);
  catalog.items.push({ ...show(3), title: "Alder" });
  change(3);
  await pass(1200);
  expect(app.shows("id:result-" + id(3))).toBe(true);
  expect(app.shows("id:action-Mark as watched")).toBe(true);
  app.dispose();
});

test("a queued arrival waits in the background and catches up on return", async () => {
  const { app, catalog, change, pass, reads, tv } = await launch();
  await tv(true);
  catalog.items.push(show(3));
  change(3);
  await pass(1200);
  catalog.items.push(show(4));
  change(4);
  await pass(1200);
  reads.length = 0;
  await app.setLifecycle("background");
  await pass(20000);
  expect(reads).toEqual([]);
  await app.setLifecycle("active");
  await pass(2000);
  expect(app.shows("id:result-" + id(4))).toBe(true);
  app.dispose();
});

test("an addition to a different section leaves the TV list alone", async () => {
  const { app, lines, pass, reads, tv } = await launch();
  await tv(true);
  lines.push(JSON.stringify({
    type: "catalog",
    changes: [{
      op: "add",
      id: id(88),
      library_id: id(89),
      kind: "book",
      parent_id: null,
      previous_parent_id: null,
      sections: ["home", "books"],
    }],
  }));
  await pass(2000);
  expect(reads).toEqual(["revision", "shell"]);
  app.dispose();
});

test("a catalog gap refreshes once after the scan settles", async () => {
  const { app, catalog, lines, pass, reads, tv } = await launch();
  await tv(true);
  for (let n = 3; n < 13; n++) {
    catalog.items.push(show(n));
    lines.push(JSON.stringify({ type: "resync", reason: "gap", only: ["catalog"] }));
    await pass(2000);
  }
  expect(reads).toEqual([]);
  await pass(4000);
  expect(reads).toEqual(["revision", "shell", "library"]);
  expect(app.accessibility("id:library-count")?.label).toBe("12 results");
  app.dispose();
});

test("a scan without a quiet moment still refreshes the open list", async () => {
  const { app, catalog, lines, pass, reads, tv } = await launch();
  await tv(true);
  for (let n = 3; n < 21; n++) {
    catalog.items.push(show(n));
    lines.push(JSON.stringify({ type: "resync", reason: "gap", only: ["catalog"] }));
    await pass(2000);
  }
  expect(reads.filter((read) => read === "library")).toEqual(["library"]);
  app.dispose();
}, 60000);

test("a scan batches 200 additions while the TV list stays open", async () => {
  const { app, catalog, change, pass, reads, tv } = await launch();
  await tv(true);
  for (let i = 0; i < 40; i++) {
    for (let j = 0; j < 5; j++) {
      const n = 3 + i * 5 + j;
      catalog.items.push(show(n));
      change(n);
    }
    await pass(500);
  }
  await pass(12000);
  expect(reads).toEqual(Array(3).fill(["revision", "shell", "library"]).flat());
  expect(app.accessibility("id:library-count")?.label).toBe("202 results");
  app.dispose();
}, 45000);
