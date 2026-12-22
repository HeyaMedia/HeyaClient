// A movie collection lists its films that the library does not have.
import { expect, open, test } from "nsh/test";
import type { Schema } from "./api/client";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { signedInStorage } from "./fixtures/server";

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
  const app = await open("./App.tsx", {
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
