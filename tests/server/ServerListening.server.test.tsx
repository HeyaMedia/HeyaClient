import { expect } from "nsh/test";
import type { EpisodeRecord, PodcastDetail } from "../../api/podcasts";
import { podcastFeeds, serverApp, serverRequest, serverTest } from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
type UndoResult = { restored: number; skipped: number };

async function openShow(title: string) {
  const feed = podcastFeeds().find((feed) => feed.title === title);
  if (!feed) throw new Error("Missing disposable podcast " + title);
  const app = await serverApp();
  return { app, id: feed.id, path: "/v1/podcasts/" + feed.id, token: app.storage()["heya.token"] };
}

async function showPage(app: App, id: string, count: number) {
  await app.waitFor("id:tab-Podcasts");
  await app.press("id:tab-Podcasts");
  await app.waitFor("id:side-" + id);
  await app.press("id:side-" + id);
  await app.waitFor("label:Episodes: " + count);
}

async function readEpisodes(path: string, token: string, offset = 0) {
  const page = await serverRequest<{ items: EpisodeRecord[] }>(
    "GET",
    path + "/episodes?limit=30&offset=" + offset,
    token,
  );
  expect(page.status).toBe(200);
  return page.data.items;
}

const offsetReads = (app: App, path: string) =>
  app.requests()
    .filter((r) => r.method === "GET" && new URL(r.url).pathname === path + "/episodes")
    .map((r) => new URL(r.url).searchParams.get("offset"));

serverTest(
  "Podcast bulk played and unplayed use one write each and Undo restores saved progress",
  async () => {
    const { app, id, path, token } = await openShow("Harbor Notes");
    const [first, second] = await readEpisodes(path, token);
    expect(
      (await serverRequest("PUT", `${path}/episodes/${first.id}/progress`, token, {
        position_ms: 3500,
        finished: false,
      })).status,
    ).toBe(200);
    expect(
      (await serverRequest("PUT", `${path}/episodes/${second.id}/progress`, token, {
        position_ms: 0,
        finished: true,
      })).status,
    ).toBe(200);
    await showPage(app, id, 5);
    await app.waitFor("label:In progress: 1");
    await app.press("id:mark-all");
    await app.waitFor("text:Marked 4 episodes played.");
    expect(app.shows("label:Unplayed: 0")).toBe(true);
    expect(app.shows("text:ALL EPISODES PLAYED")).toBe(true);
    expect(app.accessibility("id:show-play")?.disabled).toBe(true);
    expect(app.accessibility("id:played-" + first.id)?.selected).toBe(true);
    await app.press("label:Undo");
    await app.waitFor("label:In progress: 1");
    await app.waitUntil(() => app.accessibility("id:played-" + first.id)?.selected === false);

    // The token is consumed after one restore.
    const undo = app.requests().find((r) =>
      r.method === "POST" && new URL(r.url).pathname === path + "/played/undo"
    );
    expect(JSON.parse(undo?.body ?? "{}").undo).toMatch(/^[a-f0-9-]{36}$/);
    const replay = await serverRequest<UndoResult>(
      "POST",
      path + "/played/undo",
      token,
      JSON.parse(undo!.body!),
    );
    expect(replay.status).toBe(200);
    expect(replay.data).toEqual({ restored: 0, skipped: 0 });

    await app.press("id:mark-all-unplayed");
    await app.waitFor("text:Marked 2 episodes unplayed.");
    expect(app.shows("label:Unplayed: 5")).toBe(true);
    expect(app.shows("label:In progress: 0")).toBe(true);
    expect(app.accessibility("id:played-" + second.id)?.selected).toBe(false);
    await app.press("label:Undo");
    await app.waitFor("label:In progress: 1");
    await app.waitUntil(() => app.accessibility("id:played-" + second.id)?.selected === true);
    const saved = await readEpisodes(path, token);
    expect(saved[0].progress).toMatchObject({ position_ms: 3500, finished: false });
    expect(saved[1].progress).toMatchObject({ position_ms: 0, finished: true });

    const writes = app.requests().filter((r) =>
      r.method === "PUT" && new URL(r.url).pathname.startsWith(path + "/")
    );
    expect(writes.map((r) => [new URL(r.url).pathname, new URL(r.url).search, JSON.parse(r.body!)]))
      .toEqual([
        [path + "/played", "?return_item=true", { finished: true }],
        [path + "/played", "?return_item=true", { finished: false }],
      ]);
  },
);

serverTest("Podcast Undo keeps playback saved after the bulk mark", async () => {
  const { app, id, path, token } = await openShow("Garden Log");
  const [first, second] = await readEpisodes(path, token);
  await showPage(app, id, 2);
  await app.press("id:mark-all");
  await app.waitFor("label:Undo");
  await app.hover("label:Undo");
  // A later playback save uses the same progress route as another player.
  const later = await serverRequest("PUT", `${path}/episodes/${second.id}/progress`, token, {
    position_ms: 12000,
    finished: true,
  });
  expect(later.status).toBe(200);
  await app.press("label:Undo");
  await app.waitFor("text:Some episodes were played since; they were kept");
  expect(app.shows("label:Unplayed: 1")).toBe(true);
  expect(app.accessibility("id:played-" + first.id)?.selected).toBe(false);
  expect(app.accessibility("id:played-" + second.id)?.selected).toBe(true);
  expect((await readEpisodes(path, token))[1].progress).toMatchObject({
    position_ms: 12000,
    finished: true,
  });
});

serverTest(
  "A 113-episode podcast uses server counts and can resume an unloaded episode",
  async () => {
    const { app, id, path, token } = await openShow("Signal Desk");
    const [deep] = await readEpisodes(path, token, 102);
    expect(
      (await serverRequest("PUT", `${path}/episodes/${deep.id}/progress`, token, {
        position_ms: 4000,
        finished: false,
      })).status,
    ).toBe(200);
    await showPage(app, id, 113);
    await app.waitFor("text:AT 0:04");
    expect(app.shows("text:" + deep.title)).toBe(true);
    expect(app.shows("label:In progress: 1")).toBe(true);
    expect(offsetReads(app, path)).toEqual(["0"]);
    expect(app.shows("id:episode-" + deep.id)).toBe(false);

    await app.press("id:mark-all");
    await app.waitFor("text:Marked 113 episodes played.");
    expect(app.shows("label:Unplayed: 0")).toBe(true);
    expect(offsetReads(app, path)).toEqual(["0", "0"]);
    await app.press("label:Undo");
    await app.waitFor("text:AT 0:04");
    expect(offsetReads(app, path).every((offset) => offset === "0")).toBe(true);
    await app.press("id:show-play");
    await app.waitFor("id:play-pause");
    await app.waitFor("label:Pause");
    expect(app.shows("text:" + deep.title)).toBe(true);
    await app.press("id:play-pause");
  },
);

serverTest(
  "Podcast bulk progress is account scoped and the page exits when the show is removed",
  async () => {
    const { app, id, path, token } = await openShow("Garden Log");
    const other = await serverApp("./App.tsx", { account: "admin" });
    const otherToken = other.storage()["heya.token"];
    other.dispose();
    expect((await serverRequest<PodcastDetail>("GET", path, otherToken)).status).toBe(404);
    expect(
      (await serverRequest("PUT", path + "/played?return_item=true", otherToken, {
        finished: true,
      })).status,
    ).toBe(404);
    await showPage(app, id, 2);
    // Remove from a separate client while this detail page is still open.
    expect((await serverRequest("DELETE", path, token)).status).toBe(204);
    await app.press("id:mark-all");
    await app.waitFor("text:This show is gone");
    expect(app.shows("id:show-play")).toBe(false);
  },
);
