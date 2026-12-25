// Home reads a row when the page comes near it, and not before.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { origin, signedInStorage } from "./fixtures/server";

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
  const app = await open("./App.tsx", {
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
