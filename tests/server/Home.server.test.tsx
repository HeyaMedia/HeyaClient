import { expect } from "nsh/test";
import type { BrowsePage, HomeBrowse, HomeSection } from "../../api/catalog";
import { seededItem, serverApp, serverRequest, serverTest } from "../support/server";
import { openArea } from "../support/settings";

type App = Awaited<ReturnType<typeof serverApp>>;
type HomePage = BrowsePage & { home: HomeBrowse };
type HomeRow = { id: string; shown: boolean };
type Preferences = { revision: string; entries: { homeRows?: HomeRow[] } };
type User = { id: string; username: string; library_ids: string[] };

const slow = { timeout: 15000 };
const api = <T,>(app: App, method: string, path: string, body?: unknown) =>
  serverRequest<T>(method, path, app.storage()["heya.token"], body);
const browse = async (app: App) => {
  const reply = await api<HomePage>(app, "GET", "/v1/browse?view=home");
  expect(reply.status).toBe(200);
  return reply.data;
};
const reads = (app: App, view: string) =>
  app.requests().map((r) => new URL(r.url))
    .filter((u) => u.pathname === "/v1/browse" && u.searchParams.get("view") === view)
    .map((u) => u.searchParams);
// Whole pages; a rail reads its later items as section pages.
const queries = (app: App, view: string) =>
  reads(app, view).filter((query) => !query.has("section"));
const heading = (section: HomeSection) => "id:" + section.id + "-heading";
const hasText = (app: App, value: string) => app.texts().includes(value);

/** Home reads a row when the page comes near it, so go down to it. */
async function reach(app: App, selector: string) {
  await app.waitFor("id:page", slow);
  for (let i = 0; i < 40 && !app.shows(selector); i++) {
    // The end of the page moves down while rows arrive.
    await app.scroll("id:page", 500).catch(() => {});
    await app.wait(150);
  }
  await app.waitFor(selector, slow);
}

async function assertOrder(app: App, sections: HomeSection[]) {
  for (const section of sections) await reach(app, heading(section));
  const positions = sections.map((section) => app.layout(heading(section))!.y);
  for (let i = 1; i < positions.length; i++) expect(positions[i - 1]).toBeLessThan(positions[i]);
}

async function setRows(app: App, rows?: HomeRow[]) {
  const path = "/v1/profile/preferences";
  const { data } = await api<Preferences>(app, "GET", path);
  const body = rows ? { set: { homeRows: rows } } : { remove: ["homeRows"] };
  expect((await api(app, "PATCH", path, { revision: data.revision, ...body })).status).toBe(200);
}

serverTest(
  "Home uses the server order, capped movie shelf, full totals and no library summary",
  async () => {
    const writer = await serverApp("./App.tsx", { account: "admin" });
    const episode = seededItem("severance-s1e2");
    expect(
      (await api(writer, "PUT", "/v1/items/" + episode + "/progress", {
        unit: "ms",
        position: 60_000,
        finished: false,
        observed_at: new Date().toISOString(),
      })).status,
    ).toBe(204);
    try {
      const app = await serverApp("./App.tsx", { account: "admin" });
      const page = await browse(app);
      const { sections } = page.home;
      await assertOrder(app, sections);
      const movies = sections.find((s) => s.id === "movies")!;
      const ids = page.shelves[movies.shelf!];
      expect(movies.total).toBeGreaterThan(ids.length);
      expect(movies.total).toBe(page.totals.movie);
      const positions = ids.map((id) => app.layout("id:movies-" + id)!.x);
      for (let i = 1; i < positions.length; i++) {
        expect(positions[i - 1]).toBeLessThan(
          positions[i],
        );
      }
      const extra = (await api<BrowsePage>(
        app,
        "GET",
        "/v1/browse?view=library&group=movies&sort=added&order=desc&limit=60",
      ))
        .data.shelves.results.find((id) => !ids.includes(id))!;
      expect(extra).toBeTruthy();
      expect(app.shows("id:movies-" + extra)).toBe(false);
      expect(app.shows("id:movies-heading >> text:" + movies.total)).toBe(true);

      expect(page.shelves.continuing).toContain(episode);
      expect(sections[0].id).toBe("watching");
      expect(app.shows("id:home-summary")).toBe(false);
      expect(app.texts().some((text) => /^your library/i.test(text))).toBe(false);
      expect(app.requests().some((r) => new URL(r.url).searchParams.has("flat"))).toBe(false);
    } finally {
      await api(writer, "PUT", "/v1/items/" + episode + "/watched", { finished: false });
      writer.dispose();
    }
  },
  60000,
);

serverTest("Home rails read the rest of a section near their end, in Home's order", async () => {
  const app = await serverApp();
  const page = await browse(app);
  const movies = page.home.sections.find((s) => s.id === "movies")!;
  const first = page.shelves[movies.shelf!];
  // Section pages repeat Home's first page and continue it without overlap.
  const again = await api<BrowsePage>(
    app,
    "GET",
    "/v1/browse?view=home&section=movies&limit=" + first.length,
  );
  expect(again.data.shelves.results).toEqual(first);
  const next = (await api<BrowsePage>(
    app,
    "GET",
    "/v1/browse?view=home&section=movies&offset=" + first.length,
  ))
    .data;
  expect(next.total).toBe(movies.total);
  expect(next.home).toBeUndefined();
  const later = next.shelves.results;
  expect(later.length).toBeGreaterThan(0);
  expect(later.some((id) => first.includes(id))).toBe(false);

  await app.waitFor("id:movies-" + first[0], slow);
  expect(app.shows("id:movies-" + later[0])).toBe(false);
  // To the end of the row as it is. A longer way keeps loading pages on the go.
  const wide = (id: string) => app.layout("id:movies-" + id)!.x;
  await app.scroll("id:movies", wide(first.at(-1)!) - wide(first[0]));
  await app.waitUntil(() => reads(app, "home").some((q) => q.get("section") === "movies"), slow);
  const asked = () => reads(app, "home").filter((q) => q.get("section") === "movies");
  expect(asked()[0].get("offset")).toBe(String(first.length));
  await app.waitFor("id:movies-" + later[0], slow);
  expect(app.layout("id:movies-" + later[0])!.x).toBeGreaterThan(
    app.layout("id:movies-" + first.at(-1))!.x,
  );
  // One request per page, and each part of Home is read once.
  expect(new Set(asked().map((q) => q.get("offset"))).size).toBe(asked().length);
  const parts = queries(app, "home").map((q) => q.get("part"));
  expect(new Set(parts).size).toBe(parts.length);
}, 60000);

serverTest("Home features the server's titles in order", async () => {
  const app = await serverApp();
  const page = await browse(app);
  const { hero } = page.home;
  expect(hero.length).toBeGreaterThan(1);
  await app.waitFor("id:next-feature", slow);
  for (const [i, id] of hero.entries()) {
    const title = page.items.find((item) => item.id === id)!.title;
    await app.waitUntil(
      () =>
        hasText(app, String(i + 1).padStart(2, "0") + " / " + String(hero.length).padStart(2, "0")),
      slow,
    );
    expect(
      app.shows("id:home-hero >> text:" + title) || app.shows("id:home-hero >> label:" + title),
    ).toBe(true);
    if (i + 1 < hero.length) await app.press("id:next-feature");
  }
  await app.press("id:next-feature");
  await app.waitUntil(() => hasText(app, "01 / " + String(hero.length).padStart(2, "0")), slow);
});

serverTest("Home See all opens the server group with its sort", async () => {
  const app = await serverApp("./App.tsx", { account: "admin" });
  const { home } = await browse(app);
  for (const id of ["movies", "albums", "audiobooks"]) {
    const { group, sort } = home.sections.find((s) => s.id === id)!.more!;
    await reach(app, "id:see-all-" + id);
    await app.press("id:see-all-" + id);
    await app.waitUntil(
      () => queries(app, "library").some((query) => query.get("group") === group),
      slow,
    );
    const route = queries(app, "library").find((query) => query.get("group") === group)!;
    // The server sorts these newest first by itself.
    expect([route.get("sort"), route.get("order") ?? "desc"]).toEqual([sort, "desc"]);
    await app.press("id:tab-Home");
  }
});

serverTest(
  "Home refreshes to the revised server rows after hiding and moving them in Settings",
  async () => {
    const app = await serverApp("./App.tsx", { account: "admin" });
    const before = await browse(app);
    const original =
      (await api<Preferences>(app, "GET", "/v1/profile/preferences")).data.entries.homeRows;
    const openSettings = async () => {
      await app.press("id:settings");
      await openArea(app, "Home", slow.timeout);
    };
    const changed = async (since: number) => {
      await app.waitUntil(() => queries(app, "home").length > since, slow);
      await app.press("id:tab-Home");
    };
    try {
      await assertOrder(app, before.home.sections);
      await openSettings();
      const initialReads = queries(app, "home").length;
      await app.press("id:home-show-books");
      await changed(initialReads);
      await app.waitFor("id:books-heading", { ...slow, state: "gone" });
      const hidden = await browse(app);
      expect(hidden.revision!.content).not.toBe(before.revision!.content);
      expect(hidden.home.sections.some((s) => s.id === "books" || s.id === "audiobooks")).toBe(
        false,
      );
      expect(app.shows("id:audiobooks-heading")).toBe(false);

      await openSettings();
      const hiddenReads = queries(app, "home").length;
      await app.press("id:home-show-books");
      const at = (id: string) => app.layout("id:home-show-" + id)!.y;
      for (let i = 0; i < 20 && at("books") > at("albums"); i++) {
        await app.press("id:home-up-books");
      }
      for (let i = 0; i < 20 && at("movies") < at("series"); i++) {
        await app.press("id:home-down-movies");
      }
      await changed(hiddenReads);
      const y = (id: string) => app.layout("id:" + id)?.y ?? Infinity;
      await app.waitUntil(
        () => y("books-heading") < y("albums-heading") && y("series-heading") < y("movies-heading"),
        slow,
      );
      const moved = await browse(app);
      expect(moved.revision!.content).not.toBe(hidden.revision!.content);
      const ids = moved.home.sections.map((s) => s.id);
      expect(ids.indexOf("books")).toBeLessThan(ids.indexOf("albums"));
      expect(ids.indexOf("audiobooks")).toBe(ids.indexOf("books") + 1);
      expect(ids.indexOf("series")).toBeLessThan(ids.indexOf("movies"));
      await assertOrder(app, moved.home.sections);
    } finally {
      await setRows(app, original);
    }
  },
  60000,
);

serverTest("Home distinguishes no grants, an empty library, and hidden rows", async () => {
  const admin = await serverApp("./App.tsx", { account: "admin" });
  const viewer = await serverApp();
  const { data: users } = await api<User[]>(admin, "GET", "/v1/admin/users");
  const user = users.find((row) => row.username === viewer.storage()["heya.username"])!;
  const bookLibrary = (await browse(viewer)).libraries.find((library) =>
    library.kind === "books"
  )!.id;
  const grants = async (ids: string[]) =>
    expect((await api(admin, "PATCH", "/v1/admin/users/" + user.id, { library_ids: ids })).status)
      .toBe(204);
  const { data: roots } = await api<string[]>(admin, "GET", "/v1/admin/roots");
  const library = await api<{ id: string }>(admin, "POST", "/v1/admin/libraries", {
    name: "Empty books",
    kind: "books",
    paths: [{ storage: "local", path: roots[0] }],
  });
  expect(library.status).toBe(201);
  const original =
    (await api<Preferences>(viewer, "GET", "/v1/profile/preferences")).data.entries.homeRows;
  async function empty(
    reason: HomeBrowse["empty"],
    title: string,
    check?: (app: App) => Promise<void>,
  ) {
    const app = await serverApp();
    try {
      expect((await browse(app)).home.empty).toBe(reason);
      await app.waitFor("text:" + title, slow);
      await check?.(app);
    } finally {
      app.dispose();
    }
  }
  try {
    await grants([]);
    await empty("no_grants", "No shared libraries");
    await grants([library.data.id]);
    await empty("no_titles", "No titles yet");
    await grants([bookLibrary]);
    await setRows(
      viewer,
      ["watching", "movies", "top-rated", "series", "albums", "anime", "books"]
        .map((id) => ({ id, shown: false })),
    );
    await empty("all_hidden", "All Home rows are hidden", async (app) => {
      await app.press("label:Open Home settings");
      await app.waitFor("id:home-show-books", slow);
    });
  } finally {
    await grants(user.library_ids);
    await setRows(viewer, original);
    await api(admin, "DELETE", "/v1/admin/libraries/" + library.data.id);
  }
}, 60000);
