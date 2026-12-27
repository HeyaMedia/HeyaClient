import { expect } from "nsh/test";
import type { BrowsePage } from "../../api/catalog";
import type { App } from "../support/progress";
import {
  seededItem,
  serverApp,
  serverRequest,
  serverTarget,
  serverTest,
  setFaults,
} from "../support/server";

const wait = (app: App, id: string) => app.waitFor("id:" + id, { timeout: 10000 });
const card = (id: string) => "result-" + id;
const count = (app: App) => app.accessibility("id:search-count")?.label;

function requests(app: App) {
  return app.requests().map((r) => new URL(r.url))
    .filter((u) => u.pathname === "/v1/browse" && u.searchParams.get("view") === "search")
    .map((u) => u.searchParams);
}

async function openSearch(
  account: "viewer" | "admin" = "viewer",
  width = 1440,
  manualClock = false,
) {
  const app = await serverApp("./App.tsx", { account, width, clock: manualClock ? {} : undefined });
  await wait(app, "top-" + seededItem("zebra"));
  await app.press("id:search");
  await wait(app, "query");
  expect(requests(app)).toEqual([]);
  return app;
}

async function search(app: App, q: string) {
  await app.clear("id:query");
  await app.type("id:query", q);
}

async function serverPage(app: App, q: string, group = "all", sort = "newest", offset = 0) {
  const params = new URLSearchParams({
    view: "search",
    q,
    group,
    sort,
    offset: String(offset),
    limit: "60",
  });
  const reply = await serverRequest<BrowsePage>(
    "GET",
    "/v1/browse?" + params,
    app.storage()["heya.token"],
  );
  expect(reply.status).toBe(200);
  return reply.data;
}

serverTest(
  "Search previews each server shelf and See all opens a paged group with the same sort",
  async () => {
    const app = await openSearch("admin");
    await search(app, "2");
    await wait(app, "search-more-movies");
    expect(requests(app).map((q) => [q.get("q"), q.get("group"), q.get("sort")])).toEqual([[
      "2",
      "all",
      "newest",
    ]]);

    await app.press("id:sort");
    await app.press("id:sort-title");
    await wait(app, card(seededItem("paging-first")));
    const overview = await serverPage(app, "2", "all", "title");
    const movies = overview.search!.sections.find((s) => s.id === "movies")!;
    expect(movies.total).toBeGreaterThan(60);
    expect(overview.shelves[movies.shelf!].length).toBe(12);
    expect(count(app)).toBe(overview.search!.total + " matches");

    const first = await serverPage(app, "2", "movies", "title");
    const second = await serverPage(app, "2", "movies", "title", first.next_offset!);
    expect(first.shelves.results.length).toBe(60);
    expect(first.next_offset).toBe(60);
    const nextCards = second.shelves.results.map(card);

    await app.press("id:search-more-movies");
    await app.waitUntil(() => count(app) === movies.total + " matches");
    expect(app.value("id:query")).toBe("2");
    expect(app.accessibility("id:filter-movies")?.selected).toBe(true);
    expect(app.shows("id:search-more-movies")).toBe(false);
    const request = requests(app).at(-1)!;
    expect([
      request.get("group"),
      request.get("q"),
      request.get("sort"),
      request.get("limit"),
      request.get("offset"),
    ])
      .toEqual(["movies", "2", "title", "60", "0"]);

    await setFaults({
      path: "/v1/browse",
      query: { view: "search", group: "movies", offset: "60" },
      status: 500,
    });
    try {
      await app.scroll("id:results", 5000);
      await wait(app, "list-retry");
      expect(count(app)).toBe(movies.total + " matches");
      expect(app.shows("id:" + nextCards[0])).toBe(false);
    } finally {
      await setFaults();
    }
    await app.press("id:list-retry");
    await app.waitFor("id:list-retry", { state: "gone" });
    await app.scroll("id:results", 510);
    const visible = () =>
      nextCards.find((id) => {
        const box = app.layout("id:" + id);
        return box && !box.clipped;
      });
    await app.waitUntil(() => !!visible());
    const additional = visible()!;
    expect(requests(app).filter((q) => q.get("group") === "movies").map((q) => q.get("offset")))
      .toEqual(["0", "60", "60"]);

    const position = app.layout("id:" + additional)!.y;
    await app.press("id:" + additional);
    await wait(app, "add-to-list");
    await app.press("id:back");
    await wait(app, additional);
    expect(Math.abs(app.layout("id:" + additional)!.y - position)).toBeLessThan(10);
    expect(app.value("id:query")).toBe("2");
    expect(app.accessibility("id:filter-movies")?.selected).toBe(true);
    expect(app.shows("label:Sort by Title A–Z")).toBe(true);
    await app.keyboard.press("enter");
    await wait(app, "add-to-list");
    await app.press("id:back");
    await wait(app, additional);
    await app.press("id:back");
    await wait(app, "search-more-movies");
    expect(app.accessibility("id:filter-all")?.selected).toBe(true);
    expect(requests(app).length).toBe(5);
  },
);

serverTest(
  "Search displays server types, grant-based filters, and direct hit actions",
  async () => {
    const app = await openSearch();
    await search(app, "harbor");
    await wait(app, card(seededItem("lantern-harbor")));
    await wait(app, card(seededItem("harbor-signal")));
    expect(app.shows("id:filter-anime")).toBe(false);
    expect(app.shows("id:filter-audiobooks")).toBe(false);
    expect(app.shows("id:filter-series")).toBe(true);
    // The group with the best result comes first.
    expect(app.layout("id:search-section-series")!.y).toBeLessThan(
      app.layout("id:search-section-movies")!.y,
    );

    await app.press("id:filter-series");
    await app.waitUntil(() => count(app) === "1 match");
    expect(app.shows("id:" + card(seededItem("lantern-harbor")))).toBe(false);
    expect(requests(app).at(-1)?.get("group")).toBe("series");
    await app.press("id:filter-all");

    await search(app, "half loop");
    const episode = "episode-hit-" + seededItem("severance-s1e2");
    await wait(app, episode);
    expect(app.shows("id:search-section-episodes")).toBe(true);
    await app.press("id:" + episode);
    await wait(app, "episode-watched");
    await app.press("id:back");
    await wait(app, episode);
    expect(app.value("id:query")).toBe("half loop");

    await search(app, "harrison ford");
    // The title tells people of one name apart.
    await app.waitFor("text:Blade Runner  ·  2 titles", { timeout: 10_000 });
    expect(count(app)).toBe("1 match");
    expect(app.shows("id:search-section-people")).toBe(true);

    await search(app, "donuts");
    await wait(app, "search-section-music");
    await wait(app, "search-section-albums");

    const tracks = await serverPage(app, "track 5", "songs");
    const track = tracks.items.find((item) => item.id === tracks.shelves.results[0])!;
    const album = tracks.items.find((item) => item.id === track.parent_id)!;
    const trackID = "song-hit-" + [album.parent_id, album.id, track.id].join("/");
    await search(app, "track 5");
    await wait(app, trackID);
    await app.press("id:" + trackID);
    await wait(app, "album-play");
  },
);

serverTest(
  "Search retries the first page and remembers a search opened from recent history",
  async () => {
    const app = await openSearch("viewer", 580);
    await setFaults({
      path: "/v1/browse",
      query: { view: "search", q: "blade runner" },
      status: 500,
    });
    try {
      await search(app, "blade runner");
      await wait(app, "browse-retry");
      expect(app.value("id:query")).toBe("blade runner");
    } finally {
      await setFaults();
    }
    await app.press("id:browse-retry");
    const first = card(seededItem("blade-runner"));
    await wait(app, first);
    expect(requests(app).map((q) => q.get("q"))).toEqual(["blade runner", "blade runner"]);
    await app.press("id:" + first);
    await wait(app, "add-to-list");
    await app.press("id:back");
    await wait(app, first);
    await app.press("label:Clear search");
    // The page that the search led to stands there with its picture, and opens again.
    const recent = "recent-" + seededItem("blade-runner");
    await wait(app, recent);
    expect(requests(app).every((q) => q.get("q"))).toBe(true);
    await app.press("id:" + recent);
    await wait(app, "add-to-list");
    expect(requests(app).map((q) => q.get("q"))).toEqual(["blade runner", "blade runner"]);
  },
);

serverTest(
  "Clearing search cancels a pending debounce and discards an older response",
  async () => {
    const app = await openSearch("viewer", 1440, serverTarget() === null);
    if (app.clock) {
      await app.clock.pause();
      await app.paste("id:query", { text: "discarded" });
      await app.clear("id:query");
      await app.clock.runFor(250);
      expect(requests(app)).toEqual([]);
      await app.clock.resume();
    }

    await setFaults({
      path: "/v1/browse",
      query: { view: "search", q: "blade runner" },
      delay: 1500,
      times: 1,
    });
    try {
      await app.paste("id:query", { text: "blade runner" });
      await app.waitUntil(() => requests(app).some((q) => q.get("q") === "blade runner"));
      await app.clear("id:query");
      await app.paste("id:query", { text: "half loop" });
      const episode = "episode-hit-" + seededItem("severance-s1e2");
      await wait(app, episode);
      await app.wait(1600);
      expect(app.shows("id:" + episode)).toBe(true);
      expect(app.shows("id:" + card(seededItem("blade-runner")))).toBe(false);
      expect(requests(app).map((q) => q.get("q"))).toEqual(["blade runner", "half loop"]);
    } finally {
      await setFaults();
    }
  },
);

serverTest(
  "the search page starts with what was opened, and tiles to browse by",
  async () => {
    const app = await serverApp("./App.tsx", { width: 1360 });
    const closed = () => app.waitUntil(() => !app.shows("id:query"), { timeout: 10000 });
    const film = seededItem("blade-runner-2049");
    await wait(app, "search");
    await app.press("id:search");
    await wait(app, "query");
    await search(app, "blade");
    await wait(app, card(film));
    await app.press("id:" + card(film));
    await closed();
    await app.press("id:search");
    await wait(app, "recent-" + film);
    expect(app.accessibility("id:recent-" + film)?.name).toBe("Blade Runner 2049, Movie");

    // A tile opens its genre.
    await wait(app, "tile-tv-Drama");
    await app.press("id:tile-tv-Drama");
    await closed();
    await app.waitUntil(() => app.texts().some((text) => text.includes("Drama")));
    await app.press("id:search");

    // From the field, the arrow keys walk through the page, and Return opens.
    await wait(app, "recent-" + film);
    // Return in the empty field opens nothing.
    await app.keyboard.press("enter");
    expect(app.shows("id:query")).toBe(true);
    await app.keyboard.press("down");
    await app.wait(200);
    await app.keyboard.press("enter");
    await closed();
    await wait(app, "hero-play");
    expect(app.texts()).toContain("Blade Runner 2049");
    await app.press("id:search");

    await wait(app, "forget-" + film);
    await app.press("id:forget-" + film);
    await app.waitFor("id:recent-searches", { state: "gone" });
  },
);
