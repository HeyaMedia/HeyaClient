import { expect, open, test } from "nsh/test";
import type { SearchView } from "./api/catalog";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { origin, signedInStorage } from "./fixtures/server";
import { tileGround } from "./pages/search/Start";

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

test("a search says 500+ where the server stopped counting", async () => {
  const shared: Catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [{
      id: "movie1",
      kind: "movie",
      title: "Star movie",
      library_id: "l",
      children: 0,
      playable: true,
    }],
  };
  const net = browseNetwork(shared);
  const get = net["GET " + origin + "/*"];
  net["GET " + origin + "/*"] = (r) => {
    const answer = get(r);
    const search = (answer.body as { search?: SearchView } | undefined)?.search;
    if (search) {
      Object.assign(search, { total: 500, total_capped: true });
      for (const section of search.sections) {
        Object.assign(section, { total: 500, total_capped: true });
      }
    }
    return answer;
  };
  const app = await open("./App.tsx", {
    width: 1200,
    height: 900,
    storage: signedInStorage,
    network: net,
  });
  await app.waitFor("id:search");
  await app.press("id:search");
  await app.type("id:query", "star");
  await app.waitFor("text:Star movie");
  expect(app.texts().filter((text) => text === "500+")).toHaveLength(3);
  expect(app.texts().some((text) => text.startsWith("500+ MATCHES"))).toBe(true);
  app.dispose();
});

test("the search page starts with what was opened, and tiles to browse by", async () => {
  const app = await open("./App.tsx", {
    width: 1360,
    height: 890,
    storage: {
      "heya.mode": "fixtures",
      // The words alone are what earlier versions kept.
      "heya.recentSearches": JSON.stringify(["bocchi"]),
    },
  });
  await app.press("id:search");
  await app.waitFor("Search bocchi");
  await app.type("id:query", "blade");
  await app.press("id:result-blade-runner-2049");
  await app.waitUntil(() => !app.shows("id:query"));
  await app.press("id:search");
  await app.waitFor("id:recent-blade-runner-2049");
  expect(app.accessibility("id:recent-blade-runner-2049")?.name).toBe("Blade Runner 2049, Movie");

  // A tile opens its genre.
  await app.press("id:tile-movie-Drama");
  await app.waitUntil(() => !app.shows("id:query"));
  expect(app.texts().some((text) => text.includes("Drama"))).toBe(true);
  await app.press("id:search");

  // From the field, the arrow keys walk through the page, and Return opens.
  await app.waitFor("id:recent-blade-runner-2049");
  // Return in the empty field opens nothing.
  await app.keyboard.press("enter");
  expect(app.shows("id:query")).toBe(true);
  await app.keyboard.press("down");
  await app.wait(200);
  await app.keyboard.press("enter");
  await app.waitUntil(() => !app.shows("id:query"));
  expect(app.texts()).toContain("Blade Runner 2049");
  await app.press("id:search");

  await app.press("id:forget-blade-runner-2049");
  await app.waitUntil(() => !app.shows("id:recent-blade-runner-2049"));
  await app.press("id:clear-recent-searches");
  await app.waitUntil(() => !app.shows("id:recent-searches"));
});

test("a server fills the search page before the first letter, asked once", async () => {
  const items = [film("a", "Alien", 1979), film("b", "Brazil", 1985)];
  const catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: items.map((item) => ({ ...item, genres: ["Drama"] })),
    searchStart: {
      backdrop: null,
      tiles: [
        { section: "movie", kind: "genre", value: "Drama", label: "Drama", count: 2 },
        { section: "radio", kind: "country", value: "DE", label: "Germany", count: 7 },
        { section: "movie", kind: "genre", value: "dance", label: "dance", count: 1 },
      ],
      rows: [
        { id: "unwatched", items: [items[1], items[0]] },
        { id: "person", title_item: { id: "p", title: "Ann Lee" }, items: [items[0]] },
        { id: "not_heard", items: [] },
      ],
    },
  } as unknown as Catalog;
  const app = await open("./App.tsx", {
    width: 1360,
    height: 1100,
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  await app.waitFor("id:search");
  await app.press("id:search");
  await app.waitFor("id:tile-radio-DE");
  for (const text of ["NOT WATCHED YET", "MORE WITH ANN LEE", "Brazil", "Dance"]) {
    expect(app.texts()).toContain(text);
  }
  expect(app.texts()).not.toContain("NOT HEARD FOR A WHILE");
  await app.press("id:tile-movie-Drama");
  await app.waitUntil(() => !app.shows("id:query"));
  await app.press("id:search");
  await app.waitFor("id:tile-movie-Drama");
  expect(app.requests().filter((r) => r.url.endsWith("/v1/search/start")).length).toBe(1);
});

test("a tile's ground is a clear color, dark enough for white text", () => {
  const light = (color: string) =>
    [1, 3, 5].reduce((sum, at, i) =>
      sum + [0.2126, 0.7152, 0.0722][i] *
        Math.pow(parseInt(color.slice(at, at + 2), 16) / 255, 2.2), 0);
  // A gray picture says nothing, so the name chooses.
  expect(tileGround(["#cfcfcf", "#101010"], "pop")).toBe(tileGround([], "pop"));
  expect(tileGround(["#cfcfcf", "#b01020"], "pop")).toBe("#b01020");
  for (const color of ["#ffe000", "#00ffff", "#ff4f7b"]) {
    expect(light(tileGround([color], "x"))).toBeLessThan(0.184);
  }
});
