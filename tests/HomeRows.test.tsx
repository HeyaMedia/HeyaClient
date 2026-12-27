// Home reads a row when the page comes near it, and not before.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

test("the lower rows of Home are read when the page comes near them", async () => {
  const catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [{ id: "a", kind: "movie", library_id: "l", title: "Alien", year: 1979 }],
  } as unknown as Catalog;
  const network = browseNetwork(catalog);
  const get = network["GET " + origin + "/*"];
  const ids = Array.from({ length: 16 }, (_, i) => "row" + i);
  const row = (id: string, pending: boolean) => ({
    id,
    title: "Row " + id,
    layout: "posters",
    total: 1,
    more: null,
    shelf: id,
    pending,
  });
  const asked: string[] = [];
  network["GET " + origin + "/*"] = (r) => {
    const url = new URL(r.url);
    const part = url.searchParams.get("part");
    const answer = get(r);
    if (url.pathname !== "/v1/browse" || !part) return answer;
    asked.push(part);
    // Row 3 has no titles, so it leaves the page.
    const sections = part === "outline"
      ? ids.map((id) => row(id, true))
      : ids.includes(part) && part !== "row3"
      ? [row(part, false)]
      : [];
    const shelves = ids.includes(part) ? { [part]: ["a"] } : {};
    return {
      ...answer,
      body: { ...(answer.body as object), shelves, home: { hero: [], empty: null, sections } },
    };
  };
  const app = await open("../App.tsx", {
    width: 1360,
    height: 800,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  const rows = () => asked.filter((part) => ids.includes(part));
  await app.waitUntil(() => rows().length >= 7);
  await app.wait(300);
  // Six at first, and the one that moved up for the empty row.
  expect(rows()).toEqual(ids.slice(0, 7));
  await app.scroll("id:page", 900);
  await app.waitUntil(() => rows().length > 7);
  expect(rows()).not.toContain("row15");
  for (let i = 0; i < 6 && !rows().includes("row15"); i++) {
    await app.scroll("id:page", 500);
    await app.wait(100);
  }
  await app.waitUntil(() => rows().includes("row15"));
  // Each row is asked for once.
  expect(new Set(rows()).size).toBe(rows().length);
});

test("the rows stay where they are when the banner arrives", async () => {
  const catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [{ id: "a", kind: "movie", library_id: "l", title: "Alien", year: 1979 }],
  } as unknown as Catalog;
  const network = browseNetwork(catalog);
  const get = network["GET " + origin + "/*"];
  const row = { id: "new", title: "New", layout: "posters", total: 1, more: null, shelf: "new" };
  network["GET " + origin + "/*"] = (r) => {
    const url = new URL(r.url);
    const part = url.searchParams.get("part");
    const answer = get(r);
    if (url.pathname !== "/v1/browse" || !part) return answer;
    const home = {
      hero: part === "banner" ? ["a"] : [],
      empty: null,
      sections: part === "outline"
        ? [{ ...row, pending: true }]
        : part === "new"
        ? [{ ...row, pending: false }]
        : [],
    };
    return {
      ...answer,
      body: { ...(answer.body as object), shelves: { new: ["a"] }, home },
      delay: part === "banner" ? 1500 : undefined,
    };
  };
  const app = await open("../App.tsx", {
    width: 1360,
    height: 800,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  await app.waitFor("text:NEW");
  expect(app.shows("id:hero-info")).toBe(false);
  const before = app.layout("text:NEW")!.y;
  await app.waitFor("id:hero-info");
  await app.wait(100);
  expect(Math.abs(app.layout("text:NEW")!.y - before)).toBeLessThan(2);
});

test("the rows stay where they are when the banner changes its title", async () => {
  const catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [
      { id: "a", kind: "movie", library_id: "l", title: "Alien", year: 1979 },
      {
        id: "b",
        kind: "movie",
        library_id: "l",
        title: "A film with a name that needs more than one line in the banner of Home",
        year: 1986,
        overview: "Many words about it. ".repeat(40),
      },
    ],
  } as unknown as Catalog;
  const network = browseNetwork(catalog);
  const get = network["GET " + origin + "/*"];
  const row = { id: "new", title: "New", layout: "posters", total: 1, more: null, shelf: "new" };
  network["GET " + origin + "/*"] = (r) => {
    const url = new URL(r.url);
    const part = url.searchParams.get("part");
    const answer = get(r);
    if (url.pathname !== "/v1/browse" || !part) return answer;
    const home = {
      hero: part === "banner" ? ["a", "b"] : [],
      empty: null,
      sections: part === "banner" ? [] : [{ ...row, pending: part === "outline" }],
    };
    return { ...answer, body: { ...(answer.body as object), shelves: { new: ["a", "b"] }, home } };
  };
  const app = await open("../App.tsx", {
    width: 1360,
    height: 800,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  await app.waitFor("id:next-feature");
  await app.waitFor("text:NEW");
  const before = app.layout("text:NEW")!.y;
  await app.press("id:next-feature");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("Many words")));
  expect(Math.abs(app.layout("text:NEW")!.y - before)).toBeLessThan(2);
});

test("a new title reads only the rows of its kind again", async () => {
  const lines = "http://socket.test/lines";
  const said: string[] = [];
  const catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [{ id: "a", kind: "movie", library_id: "l", title: "Alien", year: 1979 }],
  } as unknown as Catalog;
  const network = browseNetwork(catalog);
  const get = network["GET " + origin + "/*"];
  const ids = ["for-you", "movies", "top-rated", "series", "albums", "artists"];
  const asked: string[] = [];
  network["GET " + lines] = () => ({ body: said.join("\n") });
  network["POST " + lines] = () => ({ status: 204 });
  network["GET " + origin + "/*"] = (r) => {
    const url = new URL(r.url);
    const part = url.searchParams.get("part");
    const answer = get(r);
    if (url.pathname !== "/v1/browse" || !part || url.searchParams.get("view") !== "home") {
      return answer;
    }
    asked.push(part);
    const sections = ids.filter((id) => part === "outline" || id === part).map((id) => ({
      id,
      title: "Row " + id,
      layout: "posters",
      total: 1,
      more: null,
      shelf: id,
      pending: part === "outline",
    }));
    const shelves = ids.includes(part) ? { [part]: ["a"] } : {};
    const home = { hero: part === "banner" ? ["a"] : [], empty: null, sections };
    return { ...answer, body: { ...(answer.body as object), shelves, home } };
  };
  const app = await open("./support/SocketApp.tsx", {
    width: 1360,
    height: 800,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  const settle = async () => {
    for (let seen = -1; seen !== asked.length;) {
      seen = asked.length;
      await app.wait(1500);
    }
  };
  said.push(JSON.stringify({ type: "resync", reason: "connected" }));
  await app.waitUntil(() => ids.every((id) => asked.includes(id)));
  await settle();
  asked.length = 0;
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const added = (kind: string, section: string) =>
    said.push(JSON.stringify({
      type: "catalog",
      changes: [{
        op: "add",
        id: id(1),
        library_id: id(2),
        kind,
        sections: ["home", section],
        parent_id: null,
        previous_parent_id: null,
      }],
    }));
  // What arrives waits, so that no row moves under the pointer. The next visit reads it.
  const visit = async () => {
    await app.wait(1500);
    expect(asked).toEqual([]);
    await app.press("id:tab-Movies");
    await app.wait(300);
    await app.press("id:tab-Home");
  };
  added("album", "music");
  await visit();
  await app.waitUntil(() => asked.includes("albums"));
  await settle();
  expect(asked.sort()).toEqual(["albums", "artists", "shell"]);
  asked.length = 0;
  added("movie", "movies");
  await visit();
  await app.waitUntil(() => asked.includes("movies"));
  await settle();
  expect(asked.sort()).toEqual(["banner", "for-you", "movies", "shell", "top-rated"]);
}, 40000);
