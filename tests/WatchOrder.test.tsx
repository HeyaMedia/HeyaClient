// A collection of movies and shows in watching order: a choice of order, a
// season split around a movie, and a title that no library has.
import { type App, expect, open, test } from "nsh/test";
import type { Schema } from "../api/client";
import type { CollectionOrders } from "../api/collections";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { choose } from "./support/menu";

const catalog: Catalog = {
  libraries: [
    { id: "films", name: "Films", kind: "movies", roots: 2 },
    { id: "shows", name: "Shows", kind: "tv", roots: 1 },
  ],
  items: [
    ...["Harbor", "Harbor Returns"].map((title, n) => ({
      id: "film" + n,
      title,
      year: 2010 + n,
      kind: "movie" as const,
      library_id: "films",
      collection: "Harbor Collection",
      details: { collection: { id: "c1", label: "Harbor Collection" } },
      children: 0,
      playable: true,
    })),
    { id: "show", title: "Tides", kind: "tv", library_id: "shows", children: 1, year: 2011 },
    {
      id: "s1",
      title: "Season 1",
      kind: "season",
      parent_id: "show",
      library_id: "shows",
      number: 1,
      children: 4,
    },
  ],
};
const film = (n: number, title: string, watched = 0) => ({
  kind: "movie" as const,
  title,
  year: 2010 + n,
  item_id: "film" + n,
  title_id: "film" + n,
  play_id: "film" + n,
  parts: 1,
  watched,
});
const season = (first: number | null, last: number | null, watched: number, parts: number) => ({
  kind: "season" as const,
  title: "Tides: Season 1",
  year: 2011,
  first_episode: first,
  last_episode: last,
  item_id: "s1",
  title_id: "show",
  play_id: "e" + ((first ?? 1) + watched),
  parts,
  watched,
});
const answer: CollectionOrders = {
  name: "Harbor Collection",
  orders: [
    {
      id: "o1",
      name: "Release",
      description: "As the audience first saw them.",
      items: [
        film(0, "Harbor", 1),
        season(null, null, 1, 4),
        { kind: "movie", title: "Harbor Lost", year: 2012, parts: 0, watched: 0 },
        film(1, "Harbor Returns"),
      ],
    },
    {
      id: "o2",
      name: "Story",
      items: [
        season(1, 2, 1, 2),
        film(1, "Harbor Returns"),
        season(3, null, 0, 2),
        film(0, "Harbor", 1),
      ],
    },
  ],
};

const films: Schema["MissingFilms"] = {
  state: "ready",
  overview: "Two sisters and a harbor.",
  total: 4,
  owned: 2,
  watched: 0,
  parts: [
    { title: "Harbor Begins", year: 2009, tmdb_id: 1, released: true },
    { title: "Harbor Forever", year: null, tmdb_id: 2, released: false },
  ],
};

async function collection(body: CollectionOrders = answer) {
  const app = await open("../App.tsx", {
    width: 1360,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(
      catalog,
      (r) => {
        const path = new URL(r.url).pathname;
        return path === "/v1/collections/c1/orders"
          ? { body }
          : path === "/v1/collections/c1/missing"
          ? { body: films }
          : undefined;
      },
    ),
  });
  await app.press("id:tab-Movies");
  await app.waitFor("text:Harbor Returns");
  await app.press("text:Harbor Returns");
  await app.waitFor("id:title-collection");
  await app.press("id:title-collection");
  await app.waitFor("id:order-1");
  return app;
}
const label = (app: Awaited<ReturnType<typeof collection>>, n: number) =>
  app.accessibility("id:order-" + n)?.label;

/** The texts on the page. A fact keeps its words together with spaces that do not break. */
const lines = (app: App) => app.texts().map((text) => text.replaceAll("\u00a0", " "));

test("a collection shows movies, seasons and gaps in watching order", async () => {
  const app = await collection();
  await app.waitUntil(() => label(app, 1) === "1, Harbor, watched");
  expect(label(app, 2)).toBe("2, Tides: Season 1");
  expect(label(app, 3)).toBe("3, Harbor Lost, not in your library");
  expect(label(app, 4)).toBe("4, Harbor Returns");
  expect(lines(app)).toContain("2010–2012  ·  3 of 4 in your library  ·  1 watched");
  expect(app.texts()).toContain("As the audience first saw them.");
  // The first title that is not finished comes next.
  expect(app.texts()).toContain("Continue Tides: Season 1");
});

test("a chosen order stays chosen, and its seasons can be split", async () => {
  const app = await collection();
  await app.press("id:order-pick");
  await choose(app, "Story");
  await app.waitUntil(() => label(app, 1) === "1, Tides: Season 1, Episodes 1–2");
  expect(label(app, 3)).toBe("3, Tides: Season 1, Episodes 3 onward");
  expect(app.shows("text:As the audience first saw them.")).toBe(false);
  await app.press("id:order-2");
  await app.waitFor("id:title-collection");
  await app.press("id:title-collection");
  await app.waitUntil(() => label(app, 1) === "1, Tides: Season 1, Episodes 1–2");
});

test("a collection without orders shows its films by release, with the missing ones", async () => {
  const app = await collection({ name: "", orders: [] });
  await app.waitUntil(() => label(app, 4) === "4, Harbor Forever, not released yet");
  expect(label(app, 1)).toBe("1, Harbor Begins, not in your library");
  expect(label(app, 2)).toBe("2, Harbor");
  expect(app.texts()).toContain("Two sisters and a harbor.");
  expect(app.shows("id:order-pick")).toBe(false);
});

test("a collection tells its length once every title here has one", async () => {
  const [release] = answer.orders;
  const items = release.items.map((i) => i.item_id ? { ...i, duration_ms: 5_400_000 } : i);
  const app = await collection({ ...answer, orders: [{ ...release, items }] });
  await app.waitUntil(() =>
    lines(app).includes("2010–2012  ·  3 of 4 in your library  ·  4h 30m  ·  1 watched")
  );
});

test("a collection keeps the chosen kind of view", async () => {
  const app = await collection();
  await app.press("id:library-view");
  await app.waitFor("id:library-view-list");
  await app.press("id:library-view-list");
  await app.waitUntil(() => label(app, 2) === "2, Tides: Season 1, 2011, 1 of 4");
  expect(app.shows("id:library-size")).toBe(false);
});
