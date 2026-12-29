import { expect } from "nsh/test";
import { type BrowsePage, build } from "../../api/catalog";
import { detailPlayback } from "../../pages/videoDetailPlayback";
import { type App, device, shown, showsLibrary } from "../support/progress";
import {
  seededItem as id,
  serverApp,
  serverTarget,
  serverTest,
  setFaults,
} from "../support/server";

async function press(app: App, target: string) {
  await app.waitFor("id:" + target, { timeout: 10000 });
  await app.press("id:" + target);
}

function browseCalls(app: App, view: string) {
  return app.requests()
    .map((r) => new URL(r.url))
    .filter((u) => u.pathname === "/v1/browse" && u.searchParams.get("view") === view)
    .map((u) => u.searchParams);
}

function playCall(app: App) {
  const call = app.requests().filter((r) =>
    r.method === "POST" && new URL(r.url).pathname === "/v1/play"
  ).at(-1);
  return call?.body ? JSON.parse(call.body) : undefined;
}

function scrollPage(app: App, distance: number) {
  return serverTarget() ? app.scroll("id:page", distance) : app.wheel("id:page", { y: distance });
}

serverTest(
  "a series and its paged season can resume episode 201 before loading its row",
  async () => {
    const series = id("long-haul");
    const season = id("long-haul-s1");
    const episode = id("long-haul-s1e201");
    const phone = await device();
    await phone.watched(series, false);
    await phone.progress(episode, 12_000);
    const app = await serverApp("./App.tsx", { platform: "web" });
    const libraries = await showsLibrary(app);
    const shows = libraries.find((l) => l.name === "Shows")!.id;
    await press(app, "result-" + series);
    await app.waitFor("id:season-" + season, { timeout: 10000 });
    expect(app.shows("id:episode-" + episode)).toBe(false);
    await app.waitUntil(() => app.accessibility("id:hero-play")?.name === "Resume at 0:12");
    expect(shown(app, "S1 E201")).toBe(true);

    await press(app, "hero-play");
    await app.waitFor("id:close-player", { timeout: 10000 });
    expect(playCall(app)).toMatchObject({
      item: series,
      intent: "resume",
      context: { kind: "series", id: series },
    });
    expect(shown(app, "S1 E201")).toBe(true);
    expect(shown(app, "0:12")).toBe(true);
    await press(app, "close-player");

    await press(app, "season-" + season);
    await app.waitUntil(() => app.accessibility("id:season-play")?.name === "Resume at 0:12");
    expect(app.shows("id:episode-" + episode)).toBe(false);
    // The heading keeps numbers and their units together with nonbreaking spaces.
    expect(app.texts().some((s) => /205\s+episodes/.test(s))).toBe(true);
    expect(app.shows("id:previous-season")).toBe(false);
    expect(app.shows("id:next-season")).toBe(false);
    await press(app, "season-play");
    await app.waitFor("id:close-player", { timeout: 10000 });
    expect(playCall(app)).toMatchObject({
      item: season,
      intent: "resume",
      context: { kind: "season", id: season },
    });
    expect(shown(app, "S1 E201")).toBe(true);
    await press(app, "close-player");

    const laterPages = () => browseCalls(app, "detail").filter((q) => Number(q.get("offset")) > 0);
    expect(laterPages()).toHaveLength(0);
    await scrollPage(app, 100_000);
    await app.waitUntil(() => laterPages().length > 0, { timeout: 10000 });
    await scrollPage(app, 1_100);
    await press(app, "episode-" + episode);
    await app.waitFor("id:next-episode", { timeout: 10000 });
    expect(shown(app, "Episode 201")).toBe(true);
    expect(laterPages().map((q) => [q.get("id"), q.get("offset"), q.get("library_id")])).toEqual([[
      season,
      "200",
      shows,
    ]]);
    expect(browseCalls(app, "detail").at(-1)?.get("id")).toBe(episode);
    expect(browseCalls(app, "detail").every((q) => q.get("library_id") === shows)).toBe(true);

    await press(app, "next-episode");
    await app.waitUntil(() => shown(app, "Episode 202"));
    await press(app, "previous-episode");
    // The page of the episode comes from memory the second time.
    await app.waitUntil(() => shown(app, "Episode 201"));
    await press(app, "hero-play");
    await app.waitFor("id:close-player", { timeout: 10000 });
    expect(playCall(app)).toMatchObject({
      item: episode,
      intent: "resume",
      context: { kind: "series", id: series },
    });
    expect(shown(app, "S1 E201")).toBe(true);
    await press(app, "close-player");
    await press(app, "episode-watched");
    await app.waitUntil(() => app.accessibility("id:hero-play")?.name === "Replay");
    expect(app.accessibility("id:episode-watched")?.selected).toBe(true);
    await press(app, "hero-play");
    await app.waitFor("id:close-player", { timeout: 10000 });
    expect(playCall(app)).toMatchObject({ item: episode, intent: "start" });
  },
  60000,
);

serverTest("detail and next-page failures can retry without losing the season", async () => {
  const season = id("long-haul-s1");
  const episode = id("long-haul-s1e201");
  const app = await serverApp();
  await showsLibrary(app);
  await press(app, "result-" + id("long-haul"));
  try {
    await setFaults({ path: "/v1/browse", query: { view: "detail", id: season }, status: 500 });
    await press(app, "season-" + season);
    await app.waitFor("label:Try again", { timeout: 10000 });
    expect(app.shows("id:season-play")).toBe(false);
    await setFaults();
    await app.press("label:Try again");
    await app.waitFor("id:season-play", { timeout: 10000 });
    const first = await device().then((phone) =>
      phone.call<{ shelves: { children: string[] } }>("GET", "/v1/browse?view=detail&id=" + season)
    );
    const lastOnPage = "id:episode-" + first.shelves.children.at(-1);
    await setFaults({
      path: "/v1/browse",
      query: { view: "detail", id: season, offset: "200" },
      status: 500,
    });
    await scrollPage(app, 100_000);
    await app.waitFor("id:list-retry", { timeout: 10000 });
    await app.waitFor(lastOnPage, { timeout: 10000 });
    expect(app.shows("id:episode-" + episode)).toBe(false);
    await setFaults();
    await press(app, "list-retry");
    await scrollPage(app, 1_100);
    await app.waitFor("id:episode-" + episode, { timeout: 10000 });
    expect(app.shows(lastOnPage)).toBe(true);
    expect(app.count("id:episode-" + episode)).toBe(1);
  } finally {
    await setFaults();
  }
}, 60000);

serverTest(
  "movie sections keep server order and their links keep the selected library",
  async () => {
    const phone = await device("admin");
    const libraries = await phone.call<{ id: string; name: string; roots: number }[]>(
      "GET",
      "/v1/libraries",
    );
    const { id: cinema } = libraries.find((l) => l.name === "Cinema")!;
    const movie = id("blade-runner");
    const sequel = id("blade-runner-2049");
    const pagingCredit = id("paging-z");
    const app = await serverApp("./App.tsx", { account: "admin" });
    await press(app, "tab-Movies");
    await app.waitFor("id:dashboard-rows", { timeout: 10000 });
    // A library in the sidebar lists its own titles.
    await press(app, "side-" + cinema);
    await app.waitFor("id:library-count", { timeout: 10000 });
    expect(browseCalls(app, "library").at(-1)?.get("library_id")).toBe(cinema);
    await press(app, "result-" + movie);
    await app.waitFor("id:collection-" + sequel, { timeout: 10000 });
    expect(browseCalls(app, "detail").at(-1)?.get("library_id")).toBe(cinema);
    expect(app.layout("id:fold-cast")!.y).toBeLessThan(app.layout("id:collection-heading")!.y);
    expect(app.layout("id:collection-heading")!.y).toBeLessThan(
      app.layout("id:director-heading")!.y,
    );
    expect(app.layout("id:collection-" + movie)!.x).toBeLessThan(
      app.layout("id:collection-" + sequel)!.x,
    );
    expect(app.shows("id:director-" + pagingCredit)).toBe(false);
    expect(app.shows("id:director-" + id("zebra"))).toBe(true);

    await press(app, "see-all-director");
    await app.waitFor("id:credit-" + id("zebra"), { timeout: 10000 });
    expect(browseCalls(app, "person").at(-1)?.get("library_id")).toBe(cinema);
    expect(app.shows("id:credit-" + pagingCredit)).toBe(false);
    await app.keyboard.press("escape");
    await press(app, "see-all-collection");
    // The collection has a page of its own, in the order of release.
    await app.waitFor("id:order-2", { timeout: 10000 });
    expect(app.accessibility("id:order-1")?.label).toBe("1, Blade Runner");
    expect(app.accessibility("id:order-2")?.label).toBe("2, Blade Runner 2049");
  },
);

serverTest(
  "a movie that can resume without a total position offers Resume without a time",
  async () => {
    const phone = await device();
    const page = await phone.call<BrowsePage>(
      "GET",
      "/v1/browse?view=detail&id=" + id("twin-reel"),
    );
    // Model the wire value from a multipart movie whose earlier part has no duration.
    page.detail!.primary = { ...page.detail!.primary!, action: "resume", position_ms: null };
    const movie = build(page.libraries, page.items, page).films.find((film) =>
      film.id === page.detail!.item_id
    )!;
    const action = detailPlayback(movie, movie).action;
    expect(action?.label).toBe("Resume");
    expect(action?.restart).toBeDefined();
  },
);

serverTest("a scoped anime with one season lists its episodes in the server's order", async () => {
  const phone = await device("admin");
  const libraries = await phone.call<{ id: string; name: string }[]>("GET", "/v1/libraries");
  const library = libraries.find((l) => l.name === "Anime")!.id;
  const titles = await phone.call<BrowsePage>(
    "GET",
    "/v1/browse?view=library&group=tv&library_id=" + library,
  );
  const series = titles.items.find((item) => item.title.includes("Apothecary"))!;
  const detail = await phone.call<BrowsePage>(
    "GET",
    "/v1/browse?view=detail&id=" + series.id + "&library_id=" + library,
  );
  const season = detail.items.find((item) => item.parent_id === series.id && item.number === 1)!;
  const seasonDetail = await phone.call<BrowsePage>(
    "GET",
    "/v1/browse?view=detail&id=" + season.id + "&library_id=" + library,
  );
  const episodes = seasonDetail.shelves.children;
  expect(episodes.length).toBeGreaterThan(1);
  const app = await serverApp("./App.tsx", { account: "admin" });
  await press(app, "tab-TV");
  await press(app, "side-" + library);
  await press(app, "result-" + series.id);
  await app.waitFor("id:episode-" + episodes[0], { timeout: 10000 });
  expect(app.layout("id:episode-" + episodes[0])!.y).toBeLessThan(
    app.layout("id:episode-" + episodes[1])!.y,
  );
  expect(browseCalls(app, "detail").map((query) => [query.get("id"), query.get("library_id")]))
    .toContainEqual([series.id, library]);
});

serverTest("season neighbors load by ID and Back restores the keyboard target", async () => {
  const app = await serverApp();
  await showsLibrary(app);
  await press(app, "result-" + id("breaking-bad"));
  await press(app, "season-" + id("breaking-bad-s1"));
  await press(app, "next-season");
  await app.waitFor("id:previous-season", { timeout: 10000 });
  expect(shown(app, "Season 2")).toBe(true);
  await app.keyboard.press("escape");
  await app.waitFor("id:next-season", { timeout: 10000 });
  await app.keyboard.press("enter");
  await app.waitFor("id:previous-season", { timeout: 10000 });
  await press(app, "previous-season");
  await app.waitUntil(() => shown(app, "Season 1"), { timeout: 10000 });
  // The series and its two seasons were asked for, each by its ID.
  expect(new Set(browseCalls(app, "detail").map((q) => q.get("id"))).size).toBe(3);
});

serverTest("TV arrow keys move between episode neighbors after Back restores focus", async () => {
  const app = await serverApp("./App.tsx", {
    storage: { "heya.device": JSON.stringify({ tvLayout: true }) },
  });
  await showsLibrary(app);
  await press(app, "result-" + id("harbor-signal"));
  await press(app, "episode-" + id("harbor-signal-s1e2"));
  await press(app, "next-episode");
  await app.waitUntil(() => shown(app, "Episode 3"));
  await app.keyboard.press("escape");
  await app.waitFor("id:next-episode", { timeout: 10000 });
  await app.keyboard.press("left");
  await app.keyboard.press("enter");
  await app.waitUntil(() => shown(app, "Episode 1"));
  expect(browseCalls(app, "detail").at(-1)?.get("id")).toBe(id("harbor-signal-s1e1"));
});
