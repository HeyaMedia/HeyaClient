// A movie collection lists its films that the library does not have.
import { expect, open, test } from "nsh/test";
import type { Schema } from "../api/client";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const film = (id: string, title: string, year: number): Catalog["items"][number] => ({
  id,
  title,
  year,
  kind: "movie" as const,
  library_id: "films",
  collection: "James Bond Collection",
  children: 0,
  playable: true,
});
const catalog: Catalog = {
  libraries: [{ id: "films", name: "Films", kind: "movies", roots: 3 }],
  items: [
    film("a", "Goldfinger", 1964),
    film("b", "Moonraker", 1979),
    film("c", "Octopussy", 1983),
  ],
};

test("a collection shows its missing films once the server has read them", async () => {
  let reads = 0;
  const answer: Schema["MissingFilms"] = {
    state: "ready",
    overview: null,
    total: 5,
    owned: 3,
    watched: 0,
    parts: [
      {
        title: "Dr. No",
        date: "1962-10-07",
        year: 1962,
        tmdb_id: 646,
        released: true,
        image: null,
      },
      { title: "Bond 26", date: null, year: null, tmdb_id: 9000, released: false, image: null },
    ],
  };
  const app = await open("../App.tsx", {
    width: 1360,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(catalog, (r) => {
      if (!new URL(r.url).pathname.endsWith("/missing")) return;
      reads++;
      return {
        body: reads === 1 ? { state: "pending", overview: null, total: 0, parts: [] } : answer,
      };
    }),
  });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.waitFor("id:library-filter");
  expect(reads).toBe(0);
  await app.press("id:library-filter");
  await app.press("id:library-field-collection");
  await app.waitFor("id:facet-James Bond Collection");
  await app.press("id:facet-James Bond Collection");
  await app.waitFor("id:missing-646", { timeout: 5000 });
  expect(reads).toBe(2);
  expect(app.accessibility("id:missing-646")?.label).toBe("Dr. No, 1962, not in your library");
  expect(app.accessibility("id:missing-9000")?.label).toBe(
    "Bond 26, No date yet, not released yet",
  );
  expect(app.texts()).toContain("2 OF 5");
  if (process.env.SHOT) await app.screenshot(process.env.SHOT);
});

test("the collections start by name, and another order is kept", async () => {
  const asked: string[] = [];
  const more = { view: "library", group: "movies", sort: "title", collection: "bond" } as const;
  const bond = { id: "bond", name: "James Bond", count: 3, cover_item_id: "a", more };
  const network = browseNetwork(catalog);
  const get = network["GET " + origin + "/*"];
  network["GET " + origin + "/*"] = (r) => {
    const url = new URL(r.url);
    const q = url.searchParams;
    if (q.get("view") !== "dashboard") return get(r);
    const listed = q.get("section") === "collections";
    // The row on the start page asks without an order.
    if (listed && q.has("sort")) asked.push(q.get("sort") + " " + q.get("order"));
    q.delete("section");
    q.delete("sort");
    q.delete("order");
    const answer = get({ ...r, url: url.href });
    const body = answer.body as Schema["BrowsePage"];
    if (listed) return { body: { ...body, collections: [bond], total: 1 } };
    const section = {
      id: "collections",
      title: "Collections",
      shelf: "collections",
      total: 1,
      more,
    };
    body.dashboard!.sections.push({ ...section, layout: "collections" });
    return answer;
  };
  const wide = { width: 1360, height: 900, platform: "macos" } as const;
  const app = await open("../App.tsx", { ...wide, storage: signedInStorage, network });
  await app.press("id:tab-Movies");
  await app.waitFor("id:side-Collections");
  await app.press("id:side-Collections");
  await app.waitFor("id:sort");
  await app.press("id:sort");
  await app.press("id:sort-count");
  await app.waitUntil(() => asked.length === 2);
  expect(asked).toEqual(["title asc", "count desc"]);
  const storage = app.storage();
  app.dispose();

  const again = await open("../App.tsx", { ...wide, storage, network });
  await again.press("id:tab-Movies");
  await again.waitFor("id:side-Collections");
  await again.press("id:side-Collections");
  await again.waitUntil(() => asked.length === 3);
  expect(asked[2]).toBe("count desc");
});
