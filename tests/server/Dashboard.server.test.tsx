// The Movies, TV and Books dashboards against a disposable server. The server
// sends the sections, their order, the summary, the roulette query and the
// libraries; the client renders them and routes libraries by UUID. Each case
// runs on its own clone, as several change grants, names or progress.
import { expect } from "nsh/test";
import type { BrowsePage } from "../../api/catalog";
import { isolatedServerTest, seededItem, serverApp, setFaults } from "../support/server";
import { type App, device, shown } from "../support/progress";

const groups = [
  ["Movies", "movies"],
  ["TV", "tv"],
  ["Books", "books"],
] as const;

function calls(app: App, view: string) {
  return app
    .requests()
    .map((r) => new URL(r.url))
    .filter((url) => url.pathname === "/v1/browse" && url.searchParams.get("view") === view)
    .map((url) => url.searchParams);
}
// Whole dashboards; a rail reads its later items as section pages.
const dashboards = (app: App) => calls(app, "dashboard").filter((query) => !query.has("section"));
const summary = (app: App) => app.accessibility("id:dashboard-summary")?.name ?? "";
// A sidebar link's name followed by its count, as drawn.
function listed(app: App, name: string, count: number) {
  const texts = app.texts();
  return texts.some((text, i) => text === name && texts[i + 1] === String(count));
}

async function open(app: App, tab: string) {
  await app.waitFor("id:tab-" + tab, { timeout: 10000 });
  await app.press("id:tab-" + tab);
  await app.waitFor("id:dashboard-rows", { timeout: 10000 });
}

isolatedServerTest(
  "groups",
  "each section shows the server's sections in order, one request per tab",
  async () => {
    const admin = await device("admin");
    const app = await serverApp("./App.tsx", { account: "admin" });
    for (const [index, [tab, group]] of groups.entries()) {
      const page = await admin.call<BrowsePage>("GET", "/v1/browse?view=dashboard&group=" + group);
      const sections = page.dashboard!.sections;
      await open(app, tab);
      await app.waitFor("id:" + sections.at(-1)!.id);
      expect(dashboards(app).length).toBe(index + 1);
      expect(dashboards(app)[index].get("group")).toBe(group);
      expect(dashboards(app)[index].has("library_id")).toBe(false);
      const tops = sections.map((s) => app.layout("id:" + s.id)!.y);
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
      // The sidebar lists every granted library of the group by UUID, with its titles.
      for (const library of page.libraries) {
        expect(app.accessibility("id:side-" + library.id)?.name).toBe(library.name);
        expect(listed(app, library.name, library.roots)).toBe(true);
      }
      // Dashboards open straight on their rows, without a featured hero.
      expect(app.shows("id:hero-play")).toBe(false);
    }
    // TV counts anime with series; per-library rows follow, one per library.
    const tv = await admin.call<BrowsePage>("GET", "/v1/browse?view=dashboard&group=tv");
    expect(tv.libraries.map((l) => l.kind).sort()).toEqual(["anime", "tv"]);
    expect(tv.dashboard!.sections.filter((s) => s.id.startsWith("library-")).length).toBe(2);
  },
);

isolatedServerTest(
  "library-name",
  "a library named Library is chosen by its UUID, apart from the Library link",
  async () => {
    const admin = await device("admin");
    const libraries = await admin.call<{ id: string; name: string }[]>(
      "GET",
      "/v1/admin/libraries",
    );
    const paging = libraries.find((l) => l.name === "Paging")!;
    await admin.call("PATCH", "/v1/admin/libraries/" + paging.id, { name: "Library" });

    const app = await serverApp("./App.tsx", { account: "admin" });
    await open(app, "Movies");
    await app.waitFor("id:side-" + paging.id);
    // The link to every title and the library named Library, each with its own count.
    const all =
      (await admin.call<BrowsePage>("GET", "/v1/browse?view=dashboard&group=movies")).dashboard!
        .summary.titles;
    expect(listed(app, "Library", 600)).toBe(true);
    expect(listed(app, "Library", all)).toBe(true);
    await app.press("id:side-" + paging.id);
    // A library lists its own titles, as Library lists the whole group's.
    await app.waitFor("id:library-count");
    expect(app.accessibility("id:library-count")?.label).toBe("600 results");
    expect(calls(app, "library").at(-1)?.get("library_id")).toBe(paging.id);
    expect(dashboards(app).length).toBe(1);
    expect(app.accessibility("id:side-" + paging.id)?.selected).toBe(true);
    expect(app.accessibility("id:side-Library")?.selected).toBe(false);

    await app.press("id:side-Library");
    await app.waitUntil(() => app.accessibility("id:library-count")?.label === all + " results");
    expect(calls(app, "library").at(-1)?.has("library_id")).toBe(false);
    expect(app.accessibility("id:side-Library")?.selected).toBe(true);
  },
);

isolatedServerTest(
  "progress",
  "Continue comes from the server for each section, and only Books shows a summary",
  async () => {
    const phone = await device();
    await phone.progress(seededItem("blade-runner"), 1_800_000);
    await phone.watched(seededItem("battlestar-1978"), false);
    await phone.progress(seededItem("battlestar-1978-s1e1"), 30_000);
    await phone.call("PUT", "/v1/items/" + seededItem("name-of-the-wind") + "/progress", {
      unit: "page",
      position: 1,
    });

    const app = await serverApp();
    const tiles: Record<string, [string, string]> = {
      Movies: ["watching", "blade-runner"],
      TV: ["watching", "battlestar-1978"],
      Books: ["reading", "name-of-the-wind"],
    };
    for (const [tab, group] of groups) {
      const { dashboard } = await phone.call<BrowsePage>(
        "GET",
        "/v1/browse?view=dashboard&group=" + group,
      );
      await open(app, tab);
      const [section, key] = tiles[tab];
      // Continue leads, with the entry the server chose: an episode stands for its series.
      expect(dashboard!.sections[0].id).toBe(section);
      await app.waitFor("id:" + section + " >> id:resume-" + seededItem(key));
      const s = dashboard!.summary;
      expect(s.in_progress).toBe(1);
      if (tab === "Books") {
        // Books keeps its summary, above the rails.
        const cells = summary(app);
        for (const value of [s.titles, s.in_progress, s.saved, s.audiobooks]) {
          expect(cells).toContain(String(value));
        }
        expect(app.layout("id:dashboard-summary")!.y).toBeLessThan(app.layout("id:" + section)!.y);
      } else expect(app.shows("id:dashboard-summary")).toBe(false);
    }
  },
);

isolatedServerTest(
  "rails",
  "a section rail reads its next page near the end, in the dashboard's order and scope",
  async () => {
    const admin = await device("admin");
    const path = "/v1/browse?view=dashboard&group=movies";
    const page = await admin.call<BrowsePage>("GET", path);
    const recent = page.dashboard!.sections.find((s) => s.id === "recent")!;
    const first = page.shelves[recent.shelf];
    const again = await admin.call<BrowsePage>(
      "GET",
      path + "&section=recent&limit=" + first.length,
    );
    expect(again.shelves.results).toEqual(first);
    const next = await admin.call<BrowsePage>(
      "GET",
      path + "&section=recent&offset=" + first.length,
    );
    expect(next.total).toBe(recent.total);
    expect(next.dashboard).toBeUndefined();
    const later = next.shelves.results;
    expect(later.some((id) => first.includes(id))).toBe(false);

    const app = await serverApp("./App.tsx", { account: "admin" });
    await open(app, "Movies");
    await app.waitFor("id:recent-" + first[0]);
    expect(app.shows("id:recent-" + later[0])).toBe(false);
    // To the end of the row as it is. A longer way keeps loading pages on the go.
    const wide = (id: string) => app.layout("id:recent-" + id)!.x;
    await app.scroll("id:recent", wide(first.at(-1)!) - wide(first[0]));
    const asked = () => calls(app, "dashboard").filter((q) => q.get("section") === "recent");
    await app.waitUntil(() => asked().length > 0, { timeout: 10000 });
    expect([asked()[0].get("group"), asked()[0].get("offset"), asked()[0].has("library_id")])
      .toEqual([
        "movies",
        String(first.length),
        false,
      ]);
    await app.waitFor("id:recent-" + later[0], { timeout: 10000 });
    expect(app.layout("id:recent-" + later[0])!.x).toBeGreaterThan(
      app.layout("id:recent-" + first.at(-1))!.x,
    );
    // Music and TV may be read ahead, but Movies is asked for once.
    expect(dashboards(app).filter((q) => q.get("group") === "movies").length).toBe(1);
  },
);

isolatedServerTest(
  "collections",
  "a collection card opens the page of that collection, in the order of its releases",
  async () => {
    const phone = await device();
    const { dashboard } = await phone.call<BrowsePage>(
      "GET",
      "/v1/browse?view=dashboard&group=movies",
    );
    const collection = dashboard!.collections[0];
    const app = await serverApp();
    await open(app, "Movies");
    const card = "id:collection-" + collection.id;
    await app.waitFor(card);
    expect(app.accessibility(card)?.name).toContain(collection.name);
    await app.press(card);
    await app.waitUntil(() => calls(app, "library").some((q) => q.has("collection")));
    const query = calls(app, "library").at(-1)!;
    expect([query.get("collection"), query.get("sort"), query.get("group")]).toEqual([
      collection.id,
      // A collection opens in the order of its releases.
      "release",
      "movies",
    ]);
    await app.waitUntil(() => shown(app, collection.name));
    await app.waitFor("id:order-2");
    expect(app.texts().indexOf("Blade Runner")).toBeLessThan(
      app.texts().indexOf("Blade Runner 2049"),
    );
    expect(app.shows("id:order-3")).toBe(false);
  },
);

isolatedServerTest(
  "roulette",
  "Roulette spins to a title nobody started, and waits when every title is started",
  async () => {
    const phone = await device();
    const shows = await phone.call<BrowsePage>("GET", "/v1/browse?view=library&group=tv&limit=60");
    const left = seededItem("severance");
    const others = shows.shelves.results.filter((id) => id !== left);
    expect(others.length).toBeGreaterThan(5);
    for (const id of others) await phone.watched(id, true);

    const app = await serverApp();
    await open(app, "TV");
    await app.waitUntil(() => app.accessibility("id:side-Roulette")?.disabled === false);
    // The page spins a reel's worth of unstarted titles and lands on the only one left.
    await app.press("id:side-Roulette");
    await app.waitUntil(() => app.shows("id:roulette-pick"), { timeout: 10000 });
    const spin = calls(app, "shuffle")[0];
    expect([spin.get("group"), spin.get("filter"), spin.get("limit"), spin.has("library_id")])
      .toEqual([
        "tv",
        "unwatched",
        "30",
        false,
      ]);
    await app.press("id:roulette-details");
    await app.waitUntil(() => calls(app, "detail").some((q) => q.get("id") === left), {
      timeout: 10000,
    });
    app.dispose();

    await phone.watched(left, true);
    const again = await serverApp();
    await open(again, "TV");
    await again.waitFor("text:Every title is started");
    expect(again.accessibility("id:side-Roulette")?.disabled).toBe(true);
  },
);

isolatedServerTest(
  "empty",
  "no grants and an empty library each say so, with the sidebar in place",
  async () => {
    const admin = await device("admin");
    const [root] = await admin.call<string[]>("GET", "/v1/admin/roots");
    const { id } = await admin.call<{ id: string }>("POST", "/v1/admin/libraries", {
      name: "Empty",
      kind: "movies",
      paths: [{ storage: "local", path: root }],
    });
    const users = await admin.call<{ id: string; username: string; library_ids: string[] }[]>(
      "GET",
      "/v1/admin/users",
    );
    const me = users.find((u) => u.username === "test-admin")!;
    const viewer = users.find((u) => u.username === "test-viewer")!;
    await admin.call("PATCH", "/v1/admin/users/" + me.id, { library_ids: [...me.library_ids, id] });
    await admin.call("PATCH", "/v1/admin/users/" + viewer.id, { library_ids: [] });

    const app = await serverApp("./App.tsx", { account: "admin" });
    await open(app, "Movies");
    await app.waitFor("id:side-" + id);
    await app.press("id:side-" + id);
    await app.waitFor("text:No titles in Empty");
    expect(app.shows("id:side-Library")).toBe(true);
    app.dispose();

    const locked = await serverApp();
    await locked.waitFor("id:tab-Movies", { timeout: 10000 });
    await locked.press("id:tab-Movies");
    await locked.waitFor("text:No movies shared with you");
    expect(locked.shows("id:side-Browse")).toBe(true);
    expect(locked.shows("id:side-Library")).toBe(false);
    await locked.press("id:tab-TV");
    await locked.waitFor("text:No TV shows shared with you");
  },
);

isolatedServerTest(
  "error",
  "a failed dashboard shows Try again in the page, with the sidebar working",
  async () => {
    await setFaults({ path: "/v1/browse", query: { view: "dashboard" }, status: 500 });
    const app = await serverApp();
    await app.waitFor("id:tab-Movies", { timeout: 10000 });
    await app.press("id:tab-Movies");
    await app.waitFor("id:browse-retry", { timeout: 10000 });
    // The libraries Home listed keep the sidebar usable.
    expect(app.accessibility("id:side-Library")?.disabled).toBe(false);
    expect(app.accessibility("id:side-Roulette")?.disabled).toBe(true);
    await setFaults();
    await app.press("id:browse-retry");
    await app.waitFor("id:dashboard-rows", { timeout: 10000 });
    expect(app.accessibility("id:side-Roulette")?.disabled).toBe(false);
    await app.press("id:side-Library");
    await app.waitFor("id:library-count");
  },
);
