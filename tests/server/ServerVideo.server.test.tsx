// Movies and TV against a disposable server: libraries, series, seasons and
// episodes, the server's progress and next episode, watched writes with
// Undo, stale observations, playback refusals and a failed catalog.
import { expect } from "nsh/test";
import { openSockets, seededItem, serverApp, serverTest, setFaults } from "../support/server";
import {
  type App,
  device,
  eventually,
  openSeries,
  shown,
  showsLibrary,
  startPlayer,
  writes,
} from "../support/progress";

const id = seededItem;
const press = async (app: App, target: string) => {
  await app.waitFor("id:" + target, { timeout: 10000 });
  await app.press("id:" + target);
};
const views = (app: App, view: string) =>
  app
    .requests()
    .map((r) => new URL(r.url))
    .filter((u) => u.pathname === "/v1/browse" && u.searchParams.get("view") === view)
    .map((u) => u.searchParams)
    // Totals and filters carry an offset but don't load another page of titles.
    .filter((query) => view !== "library" || !query.has("part"));
// The player asks the server to play the item (POST /v1/play), which picks the file.
const opened = (app: App) =>
  app.requests().filter((r) => r.method === "POST" && new URL(r.url).pathname === "/v1/play").map((
    r,
  ) => JSON.parse(r.body ?? "{}"));

serverTest(
  "TV opens a shared library, a series, a season and an episode, and returns to the library",
  async () => {
    const app = await serverApp();
    const libraries = await showsLibrary(app);
    for (const name of ["Shows", "Cinema", "Records"]) {
      const library = libraries.find((l) => l.name === name)!;
      expect(app.shows("id:side-" + library.id)).toBe(name === "Shows");
    }
    expect(views(app, "library")[0].get("library_id")).toBe(
      libraries.find((l) => l.name === "Shows")!.id,
    );
    await press(app, "result-" + id("breaking-bad"));
    await press(app, "season-" + id("breaking-bad-s1"));
    await app.waitFor("id:episode-" + id("breaking-bad-s1e1"), { timeout: 10000 });
    await press(app, "episode-" + id("breaking-bad-s1e1"));
    await app.waitFor("id:next-episode", { timeout: 10000 });
    expect(app.accessibility("id:hero-play")?.name).toBe("Play episode");
    // Each page reads its own record: the series, the season, then the episode.
    expect(views(app, "detail").map((q) => q.get("id"))).toEqual([
      id("breaking-bad"),
      id("breaking-bad-s1"),
      id("breaking-bad-s1e1"),
    ]);
    expect(app.shows("id:next-episode")).toBe(true);
    expect(JSON.stringify(app.texts())).not.toContain(app.storage()["heya.token"]);
    await press(app, "back");
    await press(app, "back");
    await press(app, "back");
    await app.waitFor("id:result-" + id("breaking-bad"), { timeout: 10000 });
    // Focus returns to the series card, so Return opens it again.
    await app.keyboard.press("enter");
    await app.waitFor("id:season-" + id("breaking-bad-s1"), { timeout: 10000 });
  },
);

serverTest("a large library reads one page until it scrolls", async () => {
  const app = await serverApp();
  await press(app, "tab-Movies");
  await press(app, "side-Library");
  await app.waitFor("id:results", { timeout: 10000 });
  expect(views(app, "library").length).toBe(1);
  const first = views(app, "library")[0];
  expect([first.get("limit"), first.get("sort"), first.get("order")]).toEqual([
    "60",
    "title",
    "asc",
  ]);
  expect(Number(app.accessibility("id:library-count")?.label?.split(" ")[0])).toBeGreaterThan(60);
  await app.scroll("id:results", 4000);
  await app.waitUntil(() => views(app, "library").length === 2, { timeout: 10000 });
  expect(views(app, "library")[1].get("offset")).toBe("60");
});

serverTest("Play on a started series resumes the server's episode", async () => {
  const phone = await device();
  await phone.watched(id("severance"), false);
  await phone.watched(id("severance-s1e1"), true);
  await phone.progress(id("severance-s1e2"), 90_000);
  await phone.watched(id("battlestar-1978"), false);
  await phone.progress(id("battlestar-1978-s1e1"), 30_000);

  // The browser path starts a playback on every host the harness drives.
  const app = await serverApp("./App.tsx", { platform: "web" });
  // The series names the server's episode and the place in it.
  await showsLibrary(app);
  await press(app, "result-" + id("severance"));
  await app.waitUntil(() => shown(app, "S1 E2") && shown(app, "Half Loop"));
  expect(app.accessibility("id:hero-play")?.name).toBe("Resume at 1:30");
  expect(shown(app, "S1 E2")).toBe(true);
  expect(shown(app, "Half Loop")).toBe(true);
  await press(app, "back");

  await press(app, "result-" + id("battlestar-1978"));
  await app.waitUntil(() => app.accessibility("id:hero-play")?.name === "Resume at 0:30", {
    timeout: 10000,
  });
  expect(shown(app, "S1 E1")).toBe(true);
  // Before the page's own answer the button names the episode. After it, the series.
  await app.wait(1500);
  await press(app, "hero-play");
  await app.waitFor("id:close-player", { timeout: 10000 });
  expect(opened(app).at(-1)).toMatchObject({
    item: id("battlestar-1978"),
    intent: "resume",
    context: { kind: "series", id: id("battlestar-1978") },
  });
  expect(shown(app, "S1 E1")).toBe(true);
});

serverTest(
  "Mark season watched writes once, and Undo restores the season from the server",
  async () => {
    const phone = await device();
    await phone.watched(id("breaking-bad"), false);
    const app = await serverApp();
    await showsLibrary(app);
    await press(app, "result-" + id("breaking-bad"));
    await press(app, "season-" + id("breaking-bad-s1"));
    await app.waitFor("id:season-watched", { timeout: 10000 });
    const first = "watched-tick-" + id("breaking-bad-s1e1");
    expect(app.shows("id:" + first)).toBe(false);

    await press(app, "season-watched");
    expect(shown(app, "Marked Season 1 as watched")).toBe(true);
    await app.waitFor("id:" + first, { timeout: 10000 });
    await app.waitUntil(() =>
      app.accessibility("id:season-watched")?.name === "Mark season as unwatched"
    );
    const season = id("breaking-bad-s1");
    await app.waitUntil(() =>
      writes(app).some((w) => w.path.startsWith("/v1/items/" + season + "/watched?"))
    );
    expect(writes(app).filter((w) => w.method === "PUT")).toEqual([
      {
        method: "PUT",
        path: "/v1/items/" + season + "/watched?return_item=true",
        body: { finished: true },
      },
    ]);
    await eventually(async () => (await phone.item(id("breaking-bad"))).watched_count === 7);

    await app.press("label:Undo");
    await app.waitFor("id:" + first, { state: "gone", timeout: 10000 });
    expect(
      writes(app).some((w) =>
        w.method === "POST" && w.path === "/v1/items/" + season + "/watched/undo"
      ),
    ).toBe(true);
    expect((await phone.item(id("breaking-bad"))).watched_count).toBe(0);

    // An episode played on another device after the change keeps its new place.
    await press(app, "season-watched");
    await app.waitFor("id:" + first, { timeout: 10000 });
    await app.waitUntil(() =>
      writes(app).filter((w) => w.path.startsWith("/v1/items/" + season + "/watched?")).length === 2
    );
    await phone.progress(id("breaking-bad-s1e1"), 5_000);
    await app.press("label:Undo");
    await app.waitUntil(() => shown(app, "1 episode played since kept its progress."), {
      timeout: 10000,
    });
  },
);

serverTest(
  "a stale observation from the player loses to a newer one from another device",
  async () => {
    const phone = await device();
    const episode = id("battlestar-1978-s1e1");
    await phone.watched(id("battlestar-1978"), false);
    await phone.progress(episode, 30_000);
    // The headless engine plays through the browser path; the hosts use their own.
    const app = await serverApp("./App.tsx", { platform: "web" });
    await openSeries(app, id("battlestar-1978"));
    if (!(await startPlayer(app))) return;
    const progress = "/v1/items/" + episode + "/progress";
    await setFaults({ method: "PUT", path: progress, delay: 3000 });
    try {
      await app.keyboard.press("right");
      await app.press("id:close-player");
      await app.waitUntil(() =>
        app.requests().some((r) => r.method === "PUT" && new URL(r.url).pathname === progress)
      );
      // Another device saves a later position while the player's write waits.
      await phone.progress(episode, 90_000);
      await app.waitFor("id:hero-play", { timeout: 10000 });
      await app.waitUntil(() => app.accessibility("id:hero-play")?.name === "Resume at 1:30", {
        timeout: 15000,
      });
    } finally {
      await setFaults();
    }
    const sent = writes(app).find((w) => w.path.startsWith(progress))!;
    expect(sent.path).toBe(progress + "?return_item=true");
    expect(sent.body.unit).toBe("ms");
    expect(sent.body.finished).toBeUndefined();
    expect(Date.parse(sent.body.observed_at)).toBeLessThan(Date.now() - 2000);
    expect((await phone.item(episode)).position).toBe(90_000);
  },
);

serverTest(
  "two sessions: one marks a series watched and the other reads it on its next visit",
  async () => {
    const phone = await device();
    await phone.watched(id("severance"), false);
    // A watch change on another device invalidates the cached series through events.
    await openSockets();
    const first = await serverApp();
    const second = await serverApp();
    await showsLibrary(second);
    await press(second, "result-" + id("severance"));
    await second.waitFor("id:watched", { timeout: 10000 });
    expect(second.accessibility("id:watched")?.name).toBe("Mark as watched");
    await showsLibrary(first);
    await press(first, "result-" + id("severance"));
    await press(first, "watched");
    await first.waitUntil(() => first.accessibility("id:watched")?.name === "Mark as unwatched");
    await eventually(async () => (await phone.item(id("severance"))).watch_state === "watched");

    await press(second, "back");
    await press(second, "result-" + id("severance"));
    await second.waitUntil(() => second.accessibility("id:watched")?.name === "Mark as unwatched", {
      timeout: 10000,
    });
    first.dispose();
    second.dispose();
  },
);

serverTest("a failed catalog offers a retry, and an expired session signs out", async () => {
  await setFaults({ path: "/v1/browse", query: { view: "home" }, status: 500 });
  // The browser path starts a playback on every host the harness drives.
  const app = await serverApp("./App.tsx", { platform: "web" });
  try {
    await app.waitFor("id:catalog-retry", { timeout: 10000 });
    expect(app.shows("id:tab-Movies")).toBe(true);
  } finally {
    await setFaults();
  }
  await press(app, "catalog-retry");
  await openSeries(app, id("harbor-signal"));
  await press(app, "episode-" + id("harbor-signal-s1e1"));
  await app.waitFor("id:hero-play", { timeout: 10000 });
  await setFaults({ method: "POST", path: "/v1/play", status: 401 });
  try {
    await press(app, "hero-play");
    await app.waitUntil(() => shown(app, "Your session expired"), { timeout: 10000 });
  } finally {
    await setFaults();
  }
  expect(app.shows("id:hero-play")).toBe(false);
  expect(app.storage()["heya.token"]).toBeUndefined();
});

serverTest(
  "access refused before playback names the refusal and keeps the episode page",
  async () => {
    // The browser path starts a playback on every host the harness drives.
    const app = await serverApp("./App.tsx", { platform: "web" });
    await openSeries(app, id("harbor-signal"));
    const episode = id("harbor-signal-s1e1");
    await press(app, "episode-" + episode);
    await app.waitFor("id:hero-play", { timeout: 10000 });
    const token = app.storage()["heya.token"];
    await setFaults({ method: "POST", path: "/v1/play", status: 403 });
    try {
      await press(app, "hero-play");
      await app.waitUntil(() => shown(app, "HTTP 403"), { timeout: 10000 });
    } finally {
      await setFaults();
    }
    expect(app.shows("id:hero-play")).toBe(true);
    expect(app.storage()["heya.token"]).toBe(token);
    await app.press("Dismiss");
    expect(shown(app, "HTTP 403")).toBe(false);
    await press(app, "back");
    await app.waitFor("id:episode-" + episode, { timeout: 10000 });
  },
);
