import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { signedInStorage } from "./fixtures/server";

const film = (id: string, title: string, year: number) => ({
  id,
  kind: "movie" as const,
  library_id: "l",
  title,
  year,
});

test("the best result stands above the groups, and Return opens it", async () => {
  const catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [film("a", "Alien", 1979), film("b", "Aliens", 1986), film("c", "Alien Nation", 1988)],
  } as unknown as Catalog;
  const app = await open("./App.tsx", {
    width: 1360,
    height: 890,
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  await app.waitFor("id:search");
  await app.press("id:search");
  await app.type("id:query", "alien");
  await app.waitFor("id:top-result");
  expect(app.accessibility("id:top-result")?.name).toBe("Alien, Movie, 1979");
  expect(app.layout("id:top-result")!.y).toBeLessThan(app.layout("id:search-section-movies")!.y);

  // No name fits these letters as a whole, so nothing is put first.
  await app.clear("id:query");
  await app.type("id:query", "nati");
  await app.waitUntil(() => !app.shows("id:top-result") && app.shows("id:search-section-movies"));

  await app.clear("id:query");
  await app.type("id:query", "aliens");
  await app.waitUntil(() => app.accessibility("id:top-result")?.name === "Aliens, Movie, 1986");
  await app.keyboard.press("enter");
  await app.waitUntil(() => !app.shows("id:query"));
  expect(app.texts()).toContain("Aliens");
});
