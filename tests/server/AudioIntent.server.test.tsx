import { expect } from "nsh/test";
import type { BrowsePage } from "../../api/catalog";
import type { ChapterPage, ServerDetail, ServerItem } from "../../api/library";
import type { AudioIntent, AudioPlay } from "../../api/music";
import { type ListeningHistoryPage, opId, type QueueEntry } from "../../api/profile";
import { eventually } from "../support/progress";
import {
  seededItem,
  serverApp,
  serverRequest,
  serverTarget,
  serverTest,
  setFaults,
} from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
// With HEYA_NATIVE_AUDIO_TESTS=1 the songs play for real, without sound.
const muted = "./tests/support/MutedApp.tsx";
type Queue = { revision: string; entries: { active?: QueueEntry } };
const slow = { timeout: 15_000 };
const queuePath = "/v1/profile/queue";
const audioPath = "/v1/play/audio";
const profile = {
  containers: ["flac", "mp3", "mp4", "ogg", "aac", "wav", "aiff", "mkv"],
  audio_codecs: ["flac", "mp3", "aac", "alac", "vorbis", "opus", "pcm_s16le", "pcm_s24le"],
  max_opus_channels: 2,
  hls: false,
};
const call = <T,>(app: App, method: string, path: string, body?: unknown) =>
  serverRequest<T>(method, path, app.storage()["heya.token"], body);
const audio = (app: App, input: AudioIntent) =>
  call<AudioPlay>(app, "POST", audioPath, { ...input, profile });
const queue = async (app: App) =>
  (await call<Queue>(app, "GET", queuePath + "?format=operations")).data;
const close = (app: App, play: AudioPlay) =>
  call(app, "DELETE", "/v1/playback/" + play.playback.id);
const check = (app: App, play: AudioPlay) => call(app, "GET", "/v1/playback/" + play.playback.id);
const posted = (app: App) =>
  app.requests().filter((r) => r.method === "POST" && new URL(r.url).pathname === audioPath);
const detail = async (app: App, id: string) =>
  (await call<ServerDetail>(app, "GET", "/v1/items/" + id)).data.item;
const audioRequests = (app: App) => posted(app).map((r) => JSON.parse(r.body!) as AudioIntent);
const selects = (app: App) =>
  app.requests().flatMap((r) => {
    if (r.method !== "POST" || new URL(r.url).pathname !== queuePath + "/ops") return [];
    const operation = JSON.parse(r.body!) as { op: string; item: string };
    return operation.op === "select" ? [operation.item] : [];
  });

async function albumTracks(app: App) {
  const { data: home } = await call<BrowsePage>(app, "GET", "/v1/browse?view=home");
  const album = home.items.find((row) =>
    row.kind === "album" && row.children >= 2 && home.shelves.album.includes(row.id)
  )!;
  const { data: page } = await call<BrowsePage>(
    app,
    "GET",
    "/v1/browse?view=library&group=songs&sort=sequence&id=" + album.id,
  );
  const tracks = page.shelves.results.map((id) => page.items.find((row) => row.id === id)!);
  return { album, tracks };
}

async function playSongs(app: App) {
  await app.waitFor("id:tab-Music", slow);
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs", slow);
  await app.press("id:side-Songs");
  // The player bar has a Play button for the saved queue.
  await app.waitFor("id:songs-play", slow);
  await app.press("id:songs-play");
  await app.waitUntil(() => posted(app).length > 0, slow);
  await app.waitFor("text:Nothing playing", { state: "gone", ...slow });
  await app.waitFor("id:audio-opening", { state: "gone", ...slow });
  return (await queue(app)).entries.active!;
}

serverTest(
  "Two quick Next presses advance twice and an explicit queue selection lands before its audio request",
  async () => {
    const app = await serverApp(muted);
    const initial = await playSongs(app);
    const [, second, third, , fifth] = initial.items;
    expect(fifth).toBeTruthy();
    await setFaults({ method: "POST", path: queuePath + "/ops", delay: 2200, times: 1 });
    try {
      await app.press("id:next-item");
      await app.waitUntil(() => selects(app).includes(second), slow);
      await app.press("id:next-item");
      await app.waitUntil(() => selects(app).includes(third), slow);
      expect(selects(app)).toEqual([second, third]);
      await eventually(async () => {
        const active = (await queue(app)).entries.active!;
        return active.items[active.index] === third;
      });
      await app.waitUntil(() => audioRequests(app).some((r) => r.item === third), slow);
      await app.waitFor("id:audio-opening", { state: "gone", ...slow });
    } finally {
      await setFaults();
    }
    await app.press("id:open-queue");
    await app.waitFor("id:queue-row-1", slow);
    const fifthTrack =
      (await call<BrowsePage>(app, "GET", "/v1/browse?view=detail&id=" + fifth)).data;
    const row = fifthTrack.items.find((item) => item.id === fifth)!;
    const album = fifthTrack.items.find((item) => item.id === row.parent_id)!;
    await setFaults({ method: "POST", path: queuePath + "/ops", delay: 2200, times: 1 });
    try {
      const target = "id:queue-row-1 >> id:track-" + [album.parent_id, album.id, fifth].join("/");
      await app.press(target);
      await app.waitUntil(() => selects(app).includes(fifth), slow);
      expect(audioRequests(app).some((r) => r.item === fifth)).toBe(false);
      await app.waitUntil(() => audioRequests(app).some((r) => r.item === fifth), slow);
      const active = (await queue(app)).entries.active!;
      expect(active.items[active.index]).toBe(fifth);
    } finally {
      await setFaults();
    }
  },
  60000,
);

serverTest(
  "Manual Next reuses the native preload while a failed outgoing DELETE retires in the background",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await serverApp(muted);
    const initial = await playSongs(app);
    const [, second, third] = initial.items;
    await app.waitFor("id:mute", slow);
    await app.press("id:mute");
    await app.waitUntil(() => audioRequests(app).some((r) => r.member === second), slow);
    // The preload has its answer once the player checks both sessions.
    await app.waitUntil(
      () =>
        new Set(
          app.requests().map((r) => r.method + new URL(r.url).pathname)
            .filter((request) => request.startsWith("GET/v1/playback/")),
        ).size >= 2,
      slow,
    );
    const outgoing = new URL(
      app.requests().find((r) =>
        r.method === "GET" && new URL(r.url).pathname.startsWith("/v1/playback/")
      )!.url,
    ).pathname;
    await setFaults({ method: "DELETE", path: outgoing, status: 503, times: 20 });
    try {
      await app.press("id:next-item");
      await app.waitUntil(() => selects(app).includes(second), slow);
      await app.waitUntil(() => audioRequests(app).some((r) => r.member === third), slow);
      expect(audioRequests(app).filter((r) => r.member === second)).toHaveLength(1);
      await app.waitUntil(
        () =>
          app.requests().some((r) => r.method === "DELETE" && new URL(r.url).pathname === outgoing),
        slow,
      );
      expect((await queue(app)).entries.active).toMatchObject({ index: initial.index + 1 });
    } finally {
      await setFaults();
    }
  },
  60000,
);

serverTest(
  "Audio intent picks the album source and preloads within the visible queue",
  async () => {
    const app = await serverApp(muted);
    const { album, tracks: [first, second] } = await albumTracks(app);
    const ordered = await audio(app, { item: album.id, member: first.id, intent: "start" });
    expect(ordered.status).toBe(201);
    expect(ordered.data.item).toMatchObject({ id: first.id, album_playback: true });
    expect(ordered.data.context).toMatchObject({
      kind: "album",
      id: album.id,
      purpose: "album_playback",
    });
    expect(ordered.data.loudness).toMatchObject({ mode: "track" });
    expect(ordered.data.quality?.source.label).toBeTruthy();
    expect(ordered.data.quality?.delivered.label).toBeTruthy();
    expect(ordered.data.next_id).toBe(second.id);
    await close(app, ordered.data);

    const before = await queue(app);
    expect(
      (await call(app, "POST", queuePath + "/ops", {
        op_id: opId(),
        op: "replace",
        items: [first.id, second.id],
        index: 1,
        expected_revision: before.revision,
      })).status,
    ).toBe(200);
    const placed = await queue(app);
    const current = await audio(app, {
      item: second.id,
      member: second.id,
      intent: "resume",
      context: "queue",
      repeat: "all",
    });
    expect(current.status).toBe(201);
    expect(current.data).toMatchObject({
      index: 1,
      total: 2,
      next_id: first.id,
      previous_id: first.id,
    });
    expect(current.data.context).toMatchObject({
      kind: "queue",
      id: null,
      purpose: null,
      revision: placed.revision,
    });
    const preload = await audio(app, {
      item: first.id,
      member: current.data.next_id!,
      intent: "start",
      context: "queue",
      repeat: "all",
    });
    expect(preload.status).toBe(201);
    expect(preload.data.item.id).toBe(first.id);
    expect(preload.data.playback.id).not.toBe(current.data.playback.id);
    expect((await check(app, current.data)).status).toBe(204);
    expect((await check(app, preload.data)).status).toBe(204);
    expect((await queue(app)).entries.active).toEqual(placed.entries.active);
    await close(app, preload.data);

    const repeat = await audio(app, {
      item: second.id,
      member: second.id,
      intent: "start",
      context: "queue",
      repeat: "one",
    });
    expect(repeat.status).toBe(201);
    expect(repeat.data).toMatchObject({ index: 1, next_id: second.id, previous_id: second.id });
    await close(app, repeat.data);
    await close(app, current.data);
    expect((await detail(app, first.id)).play_count).toBe(0);
  },
  60_000,
);

serverTest(
  "A direct audio chapter resumes at the file offset and loses its ticket when the grant is revoked",
  async () => {
    const viewer = await serverApp(muted);
    const admin = await serverApp(muted, { account: "admin" });
    const item = seededItem("the-hobbit-audio");
    expect((await audio(viewer, { item, intent: "start" })).status).toBe(404);
    const book = await detail(admin, item);
    type User = { id: string; username: string; library_ids: string[] };
    const users = await call<User[]>(admin, "GET", "/v1/admin/users");
    const user = users.data.find((row) => row.username === viewer.storage()["heya.username"])!;
    const grants = (ids: string[]) =>
      call(admin, "PATCH", "/v1/admin/users/" + user.id, { library_ids: ids });
    expect((await grants([...user.library_ids, book.library_id])).status).toBe(204);
    const path = "/v1/items/" + item;
    const { data } = await call<ChapterPage>(viewer, "GET", path + "/chapters?offset=1&limit=1");
    const [chapter] = data.items;
    expect(
      (await call<ServerItem>(viewer, "PUT", path + "/progress?return_item=true", {
        chapter_id: chapter.id,
        unit: "ms",
        position: 6000,
        observed_at: new Date().toISOString(),
      })).status,
    ).toBe(200);
    const request = { item, member: chapter.id, intent: "resume" } as const;
    const play = await audio(viewer, request);
    expect(play.status).toBe(201);
    expect(play.data).toMatchObject({
      item: { id: item },
      chapter: { id: chapter.id },
      file_id: chapter.file_id,
      position_ms: 6000,
      file_position_ms: chapter.start_ms + 6000,
    });
    expect((await check(viewer, play.data)).status).toBe(204);
    expect((await grants(user.library_ids)).status).toBe(204);
    expect((await check(viewer, play.data)).status).toBe(404);
    expect((await audio(viewer, request)).status).toBe(404);
  },
  60_000,
);

serverTest(
  "The native music player reports audible time and the other device reads the counted play",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await serverApp(muted);
    const { album, tracks: [first, second] } = await albumTracks(app);
    const before = await detail(app, first.id);
    const preloadedBefore = await detail(app, second.id);
    await app.waitFor("id:tab-Music", slow);
    await app.press("id:tab-Music");
    await app.waitFor("id:album-" + album.id + " >> nth=0", slow);
    await app.press("id:album-" + album.id + " >> nth=0");
    await app.waitFor("id:album-play", slow);
    await app.press("id:album-play");
    await app.waitUntil(() => posted(app).length > 0, slow);
    expect(JSON.parse(posted(app)[0].body!)).toMatchObject({ item: album.id, intent: "start" });
    await app.waitFor("id:mute", slow);
    await app.press("id:mute");
    await app.waitFor("id:audio-opening", { state: "gone", ...slow });
    expect(app.shows("text:Audio playback needs a desktop audio output.")).toBe(false);
    await app.waitUntil(
      () => posted(app).some((r) => JSON.parse(r.body!).member === second.id),
      slow,
    );
    const requests = () => posted(app).map((r) => JSON.parse(r.body!) as AudioIntent);
    await app.press("id:repeat");
    await app.waitUntil(
      () => requests().some((request) => request.repeat === "all" && request.member === second.id),
      slow,
    );
    await app.press("id:repeat");
    await app.waitUntil(
      () => requests().some((request) => request.repeat === "one" && request.member === first.id),
      slow,
    );
    expect(requests().filter((request) => request.repeat === "one" && request.member === first.id))
      .toHaveLength(1);
    const order = app.requests().find((r) =>
      new URL(r.url).pathname === audioPath + "/order" && JSON.parse(r.body!).repeat === "one"
    )!;
    expect(JSON.parse(order.body!)).toMatchObject({
      item: album.id,
      member: first.id,
      repeat: "one",
    });
    expect(JSON.parse(order.body!).profile).toBeUndefined();
    await app.press("id:repeat");
    expect(app.accessibility("id:repeat")?.selected).toBe(false);

    const threshold = Math.min(Math.ceil((before.duration_ms ?? 120_000) / 2), 240_000);
    const observations = () =>
      app.requests()
        .filter((r) => r.method === "PUT" && new URL(r.url).pathname === "/v1/listens")
        .flatMap((r) =>
          (JSON.parse(r.body!) as {
            listens: { id: string; item_id: string; position_ms: number; listened_ms: number }[];
          }).listens
        )
        .filter((listen) => listen.item_id === first.id);
    await app.waitUntil(() => observations().some((write) => write.listened_ms >= threshold), {
      timeout: threshold + 30_000,
    });
    const recorded = observations().find((write) => write.listened_ms >= threshold)!;
    const plays = (before.play_count ?? 0) + 1;
    await eventually(async () => (await detail(app, first.id)).play_count === plays, 25_000);
    const counted = await detail(app, first.id);
    expect(counted.last_played_at).toBeTruthy();
    await app.press("id:stop");

    const starts = posted(app).length;
    await app.press("id:album-play");
    await app.waitUntil(() => posted(app).length > starts, slow);
    await app.waitFor("id:audio-opening", { state: "gone", ...slow });
    const timeline = app.layout("id:waveform-timeline")!;
    await app.drag("id:waveform-timeline", { x: Math.floor(timeline.width * 0.43) });
    await app.press("id:stop");
    await app.waitUntil(
      () =>
        observations().some((write) => write.id !== recorded.id && write.position_ms > threshold),
      slow,
    );
    const seek = observations().find((write) =>
      write.id !== recorded.id && write.position_ms > threshold
    )!;
    expect(seek.listened_ms).toBeLessThan(5000);

    const other = await serverApp(muted);
    const history = await call<ListeningHistoryPage>(other, "GET", "/v1/profile/history");
    expect(history.data.entries.find((row) => row.id === first.id)).toMatchObject({
      play_count: plays,
      last_played_at: counted.last_played_at,
    });
    expect((await detail(other, second.id)).play_count).toBe(preloadedBefore.play_count);
    const ranking = await call<BrowsePage>(
      other,
      "GET",
      "/v1/browse?view=library&group=music&sort=plays&order=desc",
    );
    expect(ranking.data.shelves.results[0]).toBe(album.parent_id);
    await other.waitFor("id:tab-Music", slow);
    await other.press("id:tab-Music");
    await other.waitFor("text:MOST PLAYED", slow);
  },
  135_000,
);
