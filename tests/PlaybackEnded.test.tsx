// A server that tells when a playback ended is asked seldom, and at once when there is a reason.
import { expect, open, type StubResponse, test } from "nsh/test";
import { browseAnswer, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const film = "00000000-0000-4000-8000-000000000001";
const song = "00000000-0000-4000-8000-000000000002";
const other = "00000000-0000-4000-8000-000000000009";
const ticket = "/content?ticket=" + "a".repeat(64);
const slow = { timeout: 15000 };
const plan = {
  action: "direct",
  container: "mkv",
  video_codec: "h264",
  audio_codec: "aac",
  copy_audio: true,
  channels: 2,
  height: 720,
  kbps: 2000,
  duration_ms: 600_000,
  tone_map: false,
  deinterlace: false,
  reasons: [],
  workload: "stub",
  audio: 1,
  subtitle: null,
};
const movie = {
  id: "film",
  kind: "movie",
  title: "Stub Film",
  library_id: "movies",
  children: 0,
  year: 2020,
  playable: true,
  duration_ms: 600_000,
  resume_position: 0,
  watch_state: "unwatched",
};
const music = (id: string, kind: string, title: string, parent_id?: string) => ({
  id,
  kind,
  title,
  parent_id,
  library_id: "records",
  children: kind === "track" ? 0 : 1,
  ...(kind === "track" ? { number: 1, duration_ms: 600_000 } : {}),
});
const track = music("first", "track", "First", "album");

async function launch(file: string) {
  const lines: string[] = [];
  const catalog = {
    libraries: [
      { id: "movies", name: "Cinema", kind: "movies", roots: 1 },
      { id: "records", name: "Records", kind: "music", roots: 1 },
    ],
    items: [movie, music("artist", "artist", "The Band"), {
      ...music("album", "album", "The Album", "artist"),
    }, track],
  } as unknown as Catalog;
  let allowed = true;
  const route = (r: { method: string; url: string; body?: string | null }): StubResponse => {
    const path = new URL(r.url).pathname;
    if (path === "/v1/play") {
      return {
        status: 201,
        body: {
          item: movie,
          file_id: "f1",
          playback: {
            id: film,
            plan,
            url: "/v1/files/f1" + ticket,
            subtitle_url: null,
            markers: [],
            expires_in_seconds: 14_400,
          },
          position_ms: 0,
          duration_ms: 600_000,
          part_index: 0,
          part_position_ms: 0,
          parts: [{ index: 0, file_id: "f1", start_ms: 0, duration_ms: 600_000 }],
          versions: [{ file_id: "f1", part_index: 0, selected: true, height: 720 }],
          audio_tracks: [{
            id: 1,
            language: "eng",
            label: "English",
            codec: "aac",
            selected: true,
          }],
          subtitle_tracks: [],
          languages: { audio: [], subtitles: [] },
          summary: {},
          up_next: { action: "none", autoplay: false },
        },
      };
    }
    if (path === "/v1/play/audio") {
      return {
        status: 201,
        body: {
          item: track,
          file_id: "s1",
          chapter: null,
          playback: {
            id: song,
            url: "/v1/files/s1" + ticket,
            expires_in_seconds: 14_400,
            markers: [],
            plan: { ...plan, container: "flac", video_codec: "", audio_codec: "flac", height: 0 },
          },
          position_ms: 0,
          file_position_ms: 0,
          audible: {},
          context: { kind: "queue", id: null, purpose: null, revision: null },
          index: 0,
          total: 1,
          previous_id: null,
          next_id: null,
        },
      };
    }
    if (path.startsWith("/v1/playback/")) return { status: allowed ? 204 : 404 };
    if (path === "/v1/items/film/progress") return { body: movie };
    return browseAnswer(catalog, r) as StubResponse ?? { status: 404 };
  };
  const app = await open(file, {
    width: 1360,
    height: 890,
    platform: "macos",
    clock: {},
    storage: signedInStorage,
    modules: { "heya-native": { "Audio.available": true, "Audio.play": () => {} } },
    network: {
      ...Object.fromEntries(
        ["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => [m + " " + origin + "/*", route]),
      ),
      "GET http://socket.test/lines": () => ({ body: lines.join("\n") }),
      "POST http://socket.test/lines": { status: 204 },
    },
  });
  const say = async (line: object | string) => {
    lines.push(typeof line === "string" ? line : JSON.stringify(line));
    await app.clock!.runFor(1500);
  };
  return {
    app,
    say,
    /** Let time pass in short steps, so that each answer arrives before the next wait begins. */
    async pass(seconds: number) {
      for (let i = 0; i < seconds; i += 2) await app.clock!.runFor(2000);
    },
    /** The server names what it tells on this connection. */
    tells: () => say({ type: "resync", reason: "connected", tells: ["playback_ended"] }),
    refuse: () => allowed = false,
    checks: (id: string) =>
      app.requests().filter((r) =>
        r.method === "GET" && new URL(r.url).pathname === "/v1/playback/" + id
      ).length,
  };
}
type Launched = Awaited<ReturnType<typeof launch>>;

async function playFilm() {
  const all = await launch("./support/VideoSocket.tsx");
  await all.app.waitFor("text:Playing", slow);
  return all;
}
async function playSong() {
  const all = await launch("./support/SocketApp.tsx");
  const { app } = all;
  await app.waitFor("id:tab-Music", slow);
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs", slow);
  await app.press("id:side-Songs");
  await app.waitFor("id:track-artist/album/first", slow);
  await app.press("id:track-artist/album/first");
  await app.waitUntil(
    () => app.requests().some((r) => new URL(r.url).pathname === "/v1/play/audio"),
    slow,
  );
  await app.clock!.runFor(3000);
  return all;
}

const kinds: [string, string, () => Promise<Launched>][] = [
  ["film", film, playFilm],
  ["song", song, playSong],
];
for (const [name, id, play] of kinds) {
  test(
    `a ${name} is checked every ten seconds, and once a minute when the server tells`,
    async () => {
      const { app, checks, tells, say, pass } = await play();
      const start = checks(id);
      await pass(60);
      expect(checks(id) - start).toBeGreaterThanOrEqual(4);

      await tells();
      await pass(12); // The wait that had begun runs out.
      const rested = checks(id);
      await pass(120);
      expect(checks(id) - rested).toBeGreaterThanOrEqual(1);
      expect(checks(id) - rested).toBeLessThanOrEqual(3);

      // Another playback that ended is none of its business.
      const before = checks(id);
      await say({ type: "playback_ended", playback_id: other, reason: "expired" });
      expect(checks(id)).toBe(before);
      await say({ type: "resync", reason: "scope_changed" });
      await app.waitUntil(() => checks(id) > before, slow);

      // Without the connection nobody tells.
      await say("close");
      await pass(12);
      const alone = checks(id);
      await pass(40);
      expect(checks(id) - alone).toBeGreaterThanOrEqual(2);
    },
    60000,
  );
}

for (const [name, id, play] of kinds) {
  test(`a ${name} is not checked at all while the server tells of every end`, async () => {
    const { app, checks, say, pass } = await play();
    await say({
      type: "resync",
      reason: "connected",
      tells: ["playback_ended", "changed", "marks"],
    });
    await pass(4);
    const before = checks(id);
    await pass(400);
    expect(checks(id)).toBe(before);
    // A right that was taken away, and a lost connection.
    await say({ type: "resync", reason: "scope_changed" });
    await app.waitUntil(() => checks(id) > before, slow);
    await say("close");
    const closed = checks(id);
    await pass(26);
    expect(checks(id)).toBeGreaterThan(closed);
    app.dispose();
  }, 60000);
}

test("a film that the server ended closes at once", async () => {
  const { app, tells, refuse, say, pass } = await playFilm();
  await tells();
  await pass(12);
  expect(app.shows("text:Playing")).toBe(true);
  refuse();
  await say({ type: "playback_ended", playback_id: film, reason: "revoked" });
  await app.waitFor("text:Closed", { timeout: 3000 });
}, 60000);

test("a film that was paused too long ends without a new stream", async () => {
  const { app, checks, tells, say } = await playFilm();
  await tells();
  const before = checks(film);
  await say({ type: "playback_ended", playback_id: film, reason: "paused_too_long" });
  await app.waitFor("text:Closed", { timeout: 3000 });
  expect(checks(film)).toBe(before);
}, 60000);

test("a message about a playback that still runs changes nothing", async () => {
  const { app, checks, tells, say } = await playFilm();
  await tells();
  const before = checks(film);
  await say({ type: "playback_ended", playback_id: film, reason: "expired" });
  await app.waitUntil(() => checks(film) > before, slow);
  expect(app.shows("text:Playing")).toBe(true);
}, 60000);

test("a film that the server ended without a word closes at the next check", async () => {
  const { app, checks, tells, refuse, pass } = await playFilm();
  await tells();
  await pass(12);
  const before = checks(film);
  refuse();
  await pass(40);
  expect(checks(film)).toBe(before);
  expect(app.shows("text:Playing")).toBe(true);
  await pass(24);
  await app.waitFor("text:Closed", { timeout: 3000 });
}, 60000);

test("a playing song reports over the connection, and by HTTP when no answer comes", async () => {
  const { app, say, pass } = await playSong();
  const calls = () =>
    app.requests().filter((r) => r.url === "http://socket.test/lines" && r.method === "POST")
      .map((r) => JSON.parse(r.body!) as { type: string; id: number; calls: { path: string }[] })
      .filter((message) => message.type === "tell");
  const puts = () =>
    app.requests().filter((r) => r.method === "PUT" && r.url.endsWith("/v1/players/current"))
      .length;
  await say({ type: "resync", reason: "connected", tells: ["playback_ended", "tell"] });
  await pass(30);
  const [first] = calls();
  expect(first.calls[0].path).toBe("/v1/players/current");
  expect(calls().length).toBeGreaterThanOrEqual(2);
  // Nobody answered, so each went by HTTP too.
  await pass(6);
  const alone = puts();
  expect(alone).toBeGreaterThanOrEqual(1);

  // With an answer, there is no request.
  const told = calls().length;
  for (let i = 0; i < 24; i++) {
    const last = calls().at(-1)!;
    await say({ type: "told", id: last.id, answers: last.calls.map(() => ({ status: 204 })) });
  }
  expect(calls().length).toBeGreaterThan(told);
  expect(puts()).toBeLessThanOrEqual(alone + 1);
}, 60000);
