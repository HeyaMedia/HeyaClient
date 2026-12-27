// A signed-in server on the same Home, library and Search screens as the
// sample library. The server decides each shelf (fixtures/browse.ts follows
// its rules); the client asks for one bounded page at a time.
import { expect, open, test } from "nsh/test";
import type { MediaSource, ServerItem } from "../api/library";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const file = (id: string, seconds = 7200): MediaSource => ({
  id,
  position: 1,
  size_bytes: 4_000_000_000,
  extension: "mkv",
  available: true,
  markers: [],
  probe: {
    format: { duration: String(seconds) },
    streams: [{ codec_type: "video", codec_name: "hevc", height: 2160 }],
  },
});
const item = (
  id: string,
  library_id: string,
  kind: string,
  title: string,
  extra: Partial<ServerItem> = {},
): ServerItem => ({ id, library_id, kind, title, children: 0, ...extra });

function catalog(): Catalog {
  // Seventy older films first, so the named titles count as the latest additions.
  const fillers = Array.from(
    { length: 70 },
    (_, n) =>
      item("f" + String(n).padStart(3, "0"), "movies", "movie", "Feature " + n, {
        year: 1900 + n,
        files: [file("ff" + n)],
      }),
  );
  return {
    libraries: [
      { id: "movies", name: "Cinema", kind: "movies", roots: 74 },
      { id: "shows", name: "Shows", kind: "tv", roots: 1 },
      { id: "records", name: "Records", kind: "music", roots: 1 },
      { id: "shelf", name: "Shelf", kind: "books", roots: 1 },
    ],
    items: [
      ...fillers,
      item("m1", "movies", "movie", "Arrival", {
        year: 2016,
        rating: 7.9,
        genres: ["Drama", "Science Fiction"],
        overview: "A linguist works with the military to talk to visitors.",
        artwork: { backdrop: "/art/m1-backdrop.jpg" },
        runtime_minutes: 116,
        playable: true,
        files: [file("f1")],
      }),
      item("m2", "movies", "movie", "Blade Runner 2049", {
        year: 2017,
        rating: 8.0,
        genres: ["Science Fiction"],
        artwork: { backdrop: "/art/m2-backdrop.jpg" },
        runtime_minutes: 164,
        playable: true,
        files: [file("f2", 9840)],
      }),
      item("m3", "movies", "movie", "Night on Earth", {
        year: 1991,
        runtime_minutes: 129,
        files: [file("f3")],
      }),
      // Rated highest, but the server cannot play it: it stays out of the hero.
      item("m4", "movies", "movie", "Ghost Print", {
        year: 2001,
        rating: 9.5,
        artwork: { backdrop: "/art/m4.jpg" },
        playable: false,
      }),
      item("show", "shows", "tv", "Night train", { year: 2024, genres: ["Drama"], children: 1 }),
      item("s1", "shows", "season", "Season 1", { parent_id: "show", number: 1, children: 2 }),
      item("e1", "shows", "episode", "Departure", {
        parent_id: "s1",
        number: 1,
        runtime_minutes: 48,
        files: [file("f4", 2880)],
      }),
      item("e2", "shows", "episode", "Night shift", {
        parent_id: "s1",
        number: 2,
        runtime_minutes: 51,
        files: [file("f5", 3060)],
      }),
      item("a1", "records", "artist", "Nightwish", { children: 1 }),
      item("al1", "records", "album", "Once", { parent_id: "a1", year: 2004, children: 1 }),
      item("t1", "records", "track", "Nemo", {
        parent_id: "al1",
        number: 1,
        creator: "Nightwish",
        duration_ms: 276000,
      }),
      item("b1", "shelf", "book", "The Night Circus", { creator: "Erin Morgenstern", year: 2011 }),
    ],
  };
}

async function client(width = 1440) {
  const app = await open("../App.tsx", {
    width,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(catalog()),
  });
  const shown = (part: string) => app.texts().some((text) => text.includes(part));
  const browses = (view: string) =>
    app
      .requests()
      .map((r) => new URL(r.url))
      .filter((u) => u.pathname === "/v1/browse" && u.searchParams.get("view") === view)
      .map((u) => u.searchParams);
  return { app, shown, browses };
}

test("a library opens A to Z from one page of sixty, then reads the next as it scrolls", async () => {
  const { app, browses } = await client();
  await app.waitFor("id:movies-m4");
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.waitFor("id:result-m2");
  const first = browses("library")[0];
  expect(first.get("group")).toBe("movies");
  expect(first.get("limit")).toBe("60");
  expect(first.get("sort")).toBe("title");
  expect(first.get("order")).toBe("asc");
  expect(browses("library").length).toBe(1);
  // No page buttons; the count chip counts the whole library, not the loaded rows.
  expect(app.shows("id:next-page")).toBe(false);
  expect(app.accessibility("id:library-count")?.label).toBe("74 results");
  // A to Z: Arrival, Blade Runner 2049, then the features.
  const at = (id: string) => app.layout("id:result-" + id)!;
  expect(at("m1").y).toBe(at("m2").y);
  expect(at("m1").x).toBeLessThan(at("m2").x);
  expect(at("m2").x).toBeLessThan(at("f000").x);
  expect(app.shows("id:result-m4")).toBe(false);
  await app.scroll("id:results", 3000);
  await app.waitUntil(() => browses("library").length === 2);
  expect(browses("library")[1].get("offset")).toBe("60");
  await app.scroll("id:results", 3000);
  // Ghost Print and Night on Earth close the order.
  await app.waitFor("id:result-m3");
  expect(at("m4").y).toBe(at("m3").y);
  // The list was already its full height, and every page has loaded, so
  // scrolling back asks for nothing.
  await app.scroll("id:results", -600);
  await app.scroll("id:results", 600);
  expect(browses("library").length).toBe(2);

  // Back shows the same rows at the same place, and focus returns to the title.
  const place = at("m3").y;
  await app.press("id:result-m3");
  await app.waitUntil(() => !app.shows("id:results"));
  await app.press("id:back");
  await app.waitFor("id:result-m3");
  expect(at("m3").y).toBe(place);
  expect(app.shows("id:result-m1")).toBe(false);
  expect(browses("library").length).toBe(2);
  await app.keyboard.press("enter");
  await app.waitUntil(() => !app.shows("id:results"));
  expect(app.texts()).toContain("Night on Earth");
});

test("a later page that fails offers a retry over the list", async () => {
  const c = catalog();
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(c),
  });
  await app.waitFor("id:movies-m4");
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.waitFor("id:result-m2");
  c.status = 500;
  await app.scroll("id:results", 3000);
  await app.waitFor("id:list-retry");
  // The loaded rows stay, and the failed page's rows wait as tiles.
  expect(app.shows("id:result-f060")).toBe(true);
  expect(app.shows("id:result-m3")).toBe(false);
  c.status = undefined;
  await app.press("id:list-retry");
  await app.waitUntil(() => !app.shows("id:list-retry"));
  await app.waitFor("id:result-m3");
});

test("a Home rail reads the rest of its section as it scrolls, retries a failed page and stops at the total", async () => {
  // The first section page fails; the rail asks again by itself.
  let failures = 1;
  const network = browseNetwork(catalog());
  const get = network["GET " + origin + "/*"];
  network["GET " + origin + "/*"] = (r) =>
    new URL(r.url).searchParams.has("section") && failures-- > 0
      ? { status: 500, body: { code: "server_error" } }
      : get(r);
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  const pages = () =>
    app
      .requests()
      .map((r) => new URL(r.url).searchParams)
      .filter((q) => q.get("view") === "home" && q.get("section") === "movies");
  await app.waitFor("id:movies-m4");
  expect(pages().length).toBe(0);
  // 74 films, newest first: Home sends 16, then each scroll to the end reads
  // 24 more, whose first card takes the place of the loading tile.
  for (const next of ["f057", "f033", "f009"]) {
    await app.scroll("id:movies", 100000);
    await app.waitFor("id:movies-" + next, { timeout: 10000 });
  }
  await app.scroll("id:movies", 100000);
  await app.waitFor("id:movies-f000");
  await app.waitFor("id:movies-loading", { state: "gone" });
  expect(pages().map((q) => q.get("offset"))).toEqual(["16", "16", "40", "64"]);
  // The long rail keeps only the cards near the view.
  expect(app.layout("id:movies-m4")).toBeNull();
  expect(
    app
      .requests()
      .filter((r) =>
        new URL(r.url).searchParams.get("view") === "home" &&
        new URL(r.url).searchParams.get("part") === "outline"
      )
      .length,
  ).toBe(1);
});

test("Search waits for typing to pause, then finds titles, episodes and songs on the server", async () => {
  const { app, shown, browses } = await client();
  await app.waitFor("id:movies-m4");
  await app.press("id:search");
  await app.type("id:query", "night");
  await app.waitFor("id:result-show");
  // One request for the finished word, none for each keystroke.
  expect(browses("search").map((q) => q.get("q")).filter(Boolean)).toEqual(["night"]);
  for (const id of ["result-m3", "result-a1", "result-b1"]) {
    expect(app.shows("id:" + id)).toBe(true);
  }
  expect(app.shows("id:result-m1")).toBe(false);
  // Episodes and songs are hits of their own beside their series and artist.
  expect(app.shows("id:episode-hit-e2")).toBe(true);
  expect(shown("Night train  ·  S1 E2")).toBe(true);

  await app.clear("id:query");
  await app.type("id:query", "nemo");
  await app.waitFor("id:song-hit-a1/al1/t1");
  await app.press("id:song-hit-a1/al1/t1");
  expect(app.shows("id:query")).toBe(false);
  await app.press("id:back");
  expect(app.value("id:query")).toBe("nemo");

  await app.clear("id:query");
  await app.type("id:query", "zzz");
  await app.waitUntil(() => shown("No results"));
});

test("a series page loads its own detail when it opens", async () => {
  const { app, browses } = await client();
  await app.waitFor("id:series-show");
  expect(browses("detail").length).toBe(0);
  await app.press("id:series-show");
  await app.waitFor("id:episode-e2");
  expect(browses("detail").map((q) => q.get("id"))).toEqual(["show"]);
  expect(app.shows("id:episode-e1")).toBe(true);
  // One press marks the episode on the server.
  expect(app.accessibility("id:watch-e1")?.name).toContain("Mark as watched");
  await app.press("id:watch-e1");
  await app.waitUntil(() =>
    app.requests().some((r) => r.method === "PUT" && r.url.includes("/e1/"))
  );
});
