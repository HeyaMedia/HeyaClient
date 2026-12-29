import { expect } from "nsh/test";
import { seededItem, serverApp, serverTest, setFaults } from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
const wait = (app: App, id: string) => app.waitFor("id:" + id, { timeout: 10000 });
const tile = (key: string) => "result-" + seededItem(key);
const shows = (app: App, text: string) => app.texts().some((line) => line.includes(text));

function requests(app: App, view: string) {
  return app.requests()
    .map((request) => new URL(request.url))
    .filter((url) => url.pathname === "/v1/browse" && url.searchParams.get("view") === view)
    .map((url) => url.searchParams)
    // The counts of a library come after its titles, in a request of their own.
    .filter((query) => query.get("part") !== "totals");
}

async function movies(app: App) {
  await wait(app, "top-" + seededItem("zebra"));
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await wait(app, tile("blade-runner-2049"));
}

serverTest("Home uses the server's bounded shelves and artwork", async () => {
  const app = await serverApp();
  await wait(app, "top-" + seededItem("zebra"));
  // Home asks for its rows one by one, and for each only once.
  const parts = requests(app, "home").map((query) => query.get("part"));
  expect(parts).toContain("top-rated");
  expect(new Set(parts).size).toBe(parts.length);
  expect(app.requests().some((r) => new URL(r.url).searchParams.has("flat"))).toBe(false);
  expect(shows(app, "RECENTLY ADDED MOVIES")).toBe(true);
  expect(app.shows("id:top-" + seededItem("severance"))).toBe(true);
  await wait(app, "hero-play");
  expect(app.requests().some((r) => new URL(r.url).pathname.endsWith("/artwork/backdrop"))).toBe(
    true,
  );
});

serverTest(
  "A–Z library reads 60 titles at a time and uses the server's letter offsets",
  async () => {
    const app = await serverApp();
    await movies(app);
    // The title page can render before the separate totals and letters arrive.
    await wait(app, "library-count");
    await wait(app, "letter-Z");
    const first = requests(app, "library")[0];
    expect([first.get("group"), first.get("sort"), first.get("order"), first.get("limit")])
      .toEqual(["movies", "title", "asc", "60"]);
    expect(requests(app, "library").length).toBe(1);
    expect(app.shows("id:next-page")).toBe(false);
    expect(Number(app.accessibility("id:library-count")?.label?.split(" ")[0])).toBeGreaterThan(60);
    expect(app.shows("id:letter-B")).toBe(true);
    expect(app.shows("id:letter-Z")).toBe(true);
    expect(app.shows("id:" + tile("zebra"))).toBe(false);
    await app.press("id:letter-Z");
    await wait(app, tile("zebra"));
    expect(requests(app, "library").slice(1).map((query) => query.get("offset"))).toEqual(["60"]);
    await app.press("id:letter-B");
    await wait(app, tile("blade-runner"));
    expect(requests(app, "library").length).toBe(2);
  },
);

serverTest("A failed later page keeps the library open and retries the same offset", async () => {
  const app = await serverApp();
  await movies(app);
  await setFaults({ path: "/v1/browse", query: { view: "library", offset: "60" }, status: 500 });
  try {
    await app.scroll("id:results", 4000);
    await wait(app, "list-retry");
    expect(app.shows("id:library-count")).toBe(true);
    expect(app.shows("id:" + tile("zebra"))).toBe(false);
  } finally {
    await setFaults();
  }
  await app.press("id:list-retry");
  await app.waitFor("id:list-retry", { state: "gone" });
  await app.waitUntil(() => requests(app, "library").length >= 3);
  expect(requests(app, "library").slice(1).map((query) => query.get("offset"))).toEqual([
    "60",
    "60",
  ]);
  await app.press("id:letter-Z");
  await wait(app, tile("zebra"));
  expect(requests(app, "library").length).toBe(3);
});

serverTest("Search asks the server for the full term and shows an episode hit", async () => {
  const app = await serverApp();
  await wait(app, "top-" + seededItem("zebra"));
  await app.press("id:search");
  await app.type("id:query", "blade runner");
  await wait(app, tile("blade-runner-2049"));
  expect(app.shows("id:" + tile("blade-runner"))).toBe(true);
  expect(requests(app, "search").map((query) => query.get("q")).filter(Boolean)).toEqual([
    "blade runner",
  ]);
  await app.clear("id:query");
  await app.type("id:query", "half loop");
  await wait(app, "episode-hit-" + seededItem("severance-s1e2"));
  expect(shows(app, "Severance  ·  S1 E2")).toBe(true);
  await app.clear("id:query");
  await app.type("id:query", "zzzz-no-title");
  await app.waitUntil(() => shows(app, "No results"));
});

serverTest("Series detail fetches its own seasons and episodes", async () => {
  const app = await serverApp();
  const series = seededItem("severance");
  await wait(app, "top-" + series);
  expect(requests(app, "detail").length).toBe(0);
  await app.press("id:top-" + series);
  await wait(app, "episode-" + seededItem("severance-s1e2"));
  expect(app.shows("id:episode-" + seededItem("severance-s1e1"))).toBe(true);
  expect(shows(app, "Half Loop")).toBe(true);
  expect(requests(app, "detail").map((query) => query.get("id"))).toEqual([series]);
});
