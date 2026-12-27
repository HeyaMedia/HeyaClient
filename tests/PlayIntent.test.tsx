// The playback intent's answers the real server cannot be made to give on
// demand: a replacement stream for a track change, a changed file, a busy
// transcoder, the Still watching limit, a failed renewal and a restarted
// stream. The stub answers exactly as backend docs/client.md describes;
// PlayIntent.server.test.tsx covers the rest against a real server.
import { expect, open, type StubResponse, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import type { PlayResponse, UpNext } from "../api/play";
import type { PlaybackPlan, SkipMarker } from "../api/types";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

type App = Awaited<ReturnType<typeof open>>;
const ticket = "?ticket=" + "a".repeat(64);
const film: ServerItem = {
  id: "film",
  kind: "movie",
  title: "Stub Film",
  library_id: "movies",
  children: 0,
  year: 2020,
  playable: true,
  duration_ms: 60_000,
  resume_position: 0,
  watch_state: "unwatched",
};
const next: ServerItem = {
  ...film,
  id: "next",
  kind: "episode",
  title: "The Next One",
  season: 1,
  number: 2,
};
const plan = (fragmented = false): PlaybackPlan & { stream_start_ms?: number } => ({
  action: fragmented ? "remux" : "direct",
  container: "mkv",
  video_codec: "h264",
  audio_codec: "aac",
  copy_audio: true,
  channels: 2,
  height: 720,
  kbps: 2000,
  duration_ms: 60_000,
  tone_map: false,
  deinterlace: false,
  reasons: fragmented ? ["container"] : [],
  workload: "stub",
  audio: 1,
  subtitle: null,
  ...(fragmented ? { output: { container: "fmp4" }, stream_start_ms: 0 } : {}),
});

type Fault = { status: number; code: string };
function server(o: {
  fragmented?: boolean;
  upNext?: Partial<UpNext>;
  fail?: Fault;
  renew?: number;
  nextFault?: Fault;
  renewDelay?: number;
  renewOnce?: boolean;
  trackDelay?: number;
  nextDelay?: number;
  playDelay?: number;
  initialMs?: number;
  expires?: number;
  oldHeartbeat?: number;
  heartbeatDelay?: number;
  badTrack?: boolean;
  reuse?: boolean;
  markers?: SkipMarker[];
  skipIntros?: boolean;
} = {}) {
  let sessions = 0;
  const consumed = new Set<string>();
  let nextFault = o.nextFault;
  let renewFault = o.renew;
  const answer = (
    file = "f1",
    fragmented = !!o.fragmented,
    start = o.initialMs ?? 0,
  ): PlayResponse => {
    const id = "p" + ++sessions;
    return {
      item: film,
      file_id: file,
      playback: {
        id,
        plan: { ...plan(fragmented), ...(fragmented ? { stream_start_ms: start } : {}) },
        url:
          (fragmented ? "/v1/playback/" + id + "/stream.mp4" : "/v1/files/" + file + "/content") +
          ticket,
        subtitle_url: null,
        markers: o.markers ??
          (o.upNext?.show_at_ms != null
            ? [{
              kind: "credits",
              origin: "chapter",
              start_ms: o.upNext.show_at_ms,
              end_ms: 60_000,
            }]
            : []),
        expires_in_seconds: sessions === 1 ? o.expires ?? 14_400 : 14_400,
      },
      position_ms: start,
      duration_ms: 60_000,
      part_index: 0,
      part_position_ms: start,
      parts: [{ index: 0, file_id: file, start_ms: 0, duration_ms: 60_000 }],
      versions: [
        { file_id: "f1", part_index: 0, selected: file === "f1", height: 720 },
        { file_id: "f2", part_index: 0, selected: file === "f2", height: 1080, hdr: true },
      ],
      audio_tracks: [
        { id: 1, language: "eng", label: "English", codec: "aac", selected: true },
        { id: 2, language: "dan", label: "Danish", codec: "aac", selected: false },
      ],
      subtitle_tracks: [],
      languages: {
        audio: [{ code: "original", label: "Original" }],
        subtitles: [{ code: "off", label: "Off" }],
      },
      summary: { video: "720p · H.264", audio: "AAC · Stereo" },
      up_next: { action: "none", autoplay: false, ...o.upNext } as UpNext,
    };
  };
  const failing = { play: o.fail };
  const network = browseNetwork(
    {
      libraries: [{ id: "movies", name: "Cinema", kind: "movies", roots: 1 }],
      items: [
        o.initialMs ? { ...film, resume_position: o.initialMs, watch_state: "in_progress" } : film,
      ],
      profile: { preferences: { skipIntros: !!o.skipIntros } },
    },
    (r): StubResponse | undefined => {
      const path = new URL(r.url).pathname;
      const body = r.body ? JSON.parse(r.body) : {};
      const session = path.split("/")[3];
      if (r.method === "POST" && path === "/v1/play") {
        if (failing.play) return { status: failing.play.status, body: { code: failing.play.code } };
        return {
          status: 201,
          body: answer(body.file_id),
          delay: sessions > 1 ? o.playDelay : undefined,
        };
      }
      if (r.method === "POST" && consumed.has(session)) return { status: 404 };
      if (r.method === "POST" && path.endsWith("/tracks")) {
        const replacement = answer("f1", true, body.part_position_ms);
        const { audio_tracks, subtitle_tracks, languages } = replacement;
        audio_tracks.forEach((track) => {
          track.selected = track.id === body.audio_track;
        });
        if (o.badTrack) replacement.playback.url = "/invalid";
        if (!o.reuse) consumed.add(session);
        return {
          delay: o.trackDelay,
          body: {
            reused: !!o.reuse,
            plan: o.reuse ? { ...plan(), audio: body.audio_track } : replacement.playback.plan,
            audio_tracks,
            subtitle_tracks,
            languages,
            summary: {},
            replacement: o.reuse ? null : replacement,
          },
        };
      }
      if (path.endsWith("/renew")) {
        if (renewFault) {
          const status = renewFault;
          if (o.renewOnce) renewFault = undefined;
          return { status, body: { code: status === 410 ? "playback_expired" : "server_error" } };
        }
        consumed.add(session);
        return {
          status: 201,
          body: answer("f1", !!o.fragmented, body.part_position_ms),
          delay: o.renewDelay,
        };
      }
      if (path.endsWith("/next")) {
        if (nextFault) {
          const fault = nextFault;
          nextFault = undefined;
          return { status: fault.status, body: { code: fault.code } };
        }
        consumed.add(session);
        return {
          status: 201,
          body: {
            ...answer("next-file", !!o.fragmented, 0),
            item: next,
            up_next: { action: "none", autoplay: false },
          },
          delay: o.nextDelay,
        };
      }
      if (r.method === "GET" && path === "/v1/playback/p1" && o.oldHeartbeat) {
        return { status: o.oldHeartbeat, delay: o.heartbeatDelay };
      }
      if (path.startsWith("/v1/playback/")) return { status: 204 };
      if (path === "/v1/items/film/progress") return { body: film };
      if (path === "/v1/items/next/progress") return { body: next };
    },
  );
  return { network, failing };
}
async function launch(o: Parameters<typeof server>[0] = {}, clock = false) {
  const stub = server(o);
  const app = await open("../App.tsx", {
    width: 1360,
    height: 890,
    platform: "web",
    storage: signedInStorage,
    network: stub.network,
    ...(clock ? { clock: {} } : {}),
  });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("id:result-film");
  await app.waitFor("id:hero-play");
  return { app, stub };
}
function launchPlayback(o: Parameters<typeof server>[0] = {}) {
  return open("./support/VideoPlayback.tsx", {
    platform: "web",
    storage: signedInStorage,
    network: server(o).network,
    clock: {},
  });
}
const paths = (app: App, method: string) =>
  app.requests().filter((r) => r.method === method).map((r) => new URL(r.url).pathname);
const posted = (app: App, suffix: string) =>
  app.requests().filter((r) => r.method === "POST" && new URL(r.url).pathname.endsWith(suffix)).map(
    (r) => JSON.parse(r.body ?? "{}"),
  );

const upNext = {
  action: "next_episode",
  item: next,
  show_at_ms: 5000,
  autoplay: true,
  countdown_seconds: 10,
} as const;

async function skipCredits(app: App) {
  await app.waitFor("id:skip-marker");
  expect(app.accessibility("id:skip-marker")?.name).toBe("Skip credits");
  await app.press("id:skip-marker");
  await app.waitFor("id:up-next");
}

test("a track change that needs a new stream plays the replacement, and closing ends that one", async () => {
  const { app } = await launch();
  await app.press("id:hero-play");
  await app.waitFor("id:close-player");
  await app.press("id:audio");
  await app.press("id:audio-track-2");
  await app.waitUntil(() => posted(app, "/tracks").length === 1);
  expect(posted(app, "/tracks")[0]).toEqual({
    audio_track: 2,
    subtitle_track: -1,
    part_position_ms: 0,
  });
  await app.press("id:close-player");
  await app.waitUntil(() => paths(app, "DELETE").length > 0);
  expect(paths(app, "DELETE")).toEqual(["/v1/playback/p2"]);
});

test("Play version starts the other file and ends the first session", async () => {
  const { app } = await launch();
  await app.press("id:hero-play");
  await app.waitFor("id:close-player");
  await app.press("id:video-version");
  await app.press("text:1080p HDR");
  await app.waitUntil(() => posted(app, "/v1/play").length === 2);
  expect(posted(app, "/v1/play")[1]).toMatchObject({
    item: "film",
    intent: "resume",
    file_id: "f2",
  });
  await app.waitUntil(() => paths(app, "DELETE").includes("/v1/playback/p1"));
  await app.press("id:close-player");
  await app.waitUntil(() => paths(app, "DELETE").includes("/v1/playback/p2"));
});

test("closing saves the last place before it ends the session", async () => {
  const { app } = await launch();
  await app.press("id:hero-play");
  await app.waitFor("id:close-player");
  await app.keyboard.press("right");
  await app.press("id:close-player");
  await app.waitUntil(() => paths(app, "DELETE").length > 0);
  const order = app.requests().map((r) => r.method + " " + new URL(r.url).pathname);
  const save = order.indexOf("PUT /v1/items/film/progress");
  expect(save).toBeGreaterThan(-1);
  expect(save).toBeLessThan(order.indexOf("DELETE /v1/playback/p1"));
  const body = JSON.parse(app.requests().find((r) => r.method === "PUT")!.body ?? "{}");
  expect(body).toMatchObject({ unit: "ms", position: 10_000, playback_id: "p1", file_id: "f1" });
});

for (
  const [status, code, text] of [
    [409, "rescan_required", "The file changed on the server."],
    [503, "transcoder_unavailable", "The server cannot convert this video right now."],
    [409, "stream_limit", "This account already plays on as many devices as it may."],
    [429, "busy", "The server is busy."],
  ] as const
) {
  test(`HTTP ${status} ${code} names the problem and offers Try again`, async () => {
    const { app, stub } = await launch({ fail: { status, code } });
    await app.press("id:hero-play");
    await app.waitFor("id:playback-retry");
    expect(app.texts().some((t) => t.startsWith("Could not play Stub Film. " + text))).toBe(true);
    stub.failing.play = undefined;
    await app.press("id:playback-retry");
    await app.waitFor("id:close-player");
    expect(posted(app, "/v1/play").at(-1)).toMatchObject({ item: "film", intent: "resume" });
  });
}

test("after the server's limit, Up Next asks Still watching before it plays on", async () => {
  const upNext = {
    action: "next_episode",
    item: next,
    show_at_ms: 25_000,
    autoplay: true,
    countdown_seconds: 10,
    consecutive: 3,
    still_watching_after: 3,
    requires_confirmation: true,
  } as const;
  const { app } = await launch({ upNext });
  await app.press("id:hero-play");
  await app.waitFor("id:close-player");
  await app.keyboard.press("right");
  await app.keyboard.press("right");
  expect(app.shows("id:up-next")).toBe(false);
  await app.keyboard.press("right");
  await skipCredits(app);
  expect(app.texts()).toContain("Still watching?");
  expect(app.accessibility("id:up-next")?.label).toContain("Still watching?");
  await app.wait(1500);
  expect(posted(app, "/next")).toEqual([]);
  await app.press("id:play-next");
  await app.waitUntil(() => posted(app, "/next").length === 1);
  expect(posted(app, "/next")[0]).toEqual({ automatic: false });
});

test("a failed renewal starts again from where the server left off", async () => {
  const { app } = await launch({ renew: 500 }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:close-player");
  await app.clock!.fastForward(4 * 3600 * 1000 * 0.85);
  await app.waitUntil(() => posted(app, "/v1/play").length === 2);
  expect(posted(app, "/renew")).toEqual([{ part_position_ms: 0 }]);
  expect(posted(app, "/v1/play")[1]).toMatchObject({ item: "film", intent: "resume" });
  await app.waitUntil(() => paths(app, "DELETE").includes("/v1/playback/p1"));
});

test("a seek past what a restarted stream delivered renews it at the new place", async () => {
  const { app } = await launch({ fragmented: true });
  await app.press("id:hero-play");
  await app.waitFor("id:close-player");
  await app.keyboard.press("right");
  await app.waitUntil(() => posted(app, "/renew").length === 1);
  expect(posted(app, "/renew")[0]).toEqual({ part_position_ms: 10_000 });
  // The timeline keeps the server's length.
  expect(app.texts()).toContain("1:00");
});

test("rapid seeks coalesce behind the renewal and backward seeks before the offset renew again", async () => {
  const { app } = await launch({ fragmented: true, renewDelay: 1000 }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.keyboard.press("right");
  await app.waitUntil(() => posted(app, "/renew").length === 1);
  await app.keyboard.press("right");
  await app.keyboard.press("right");
  expect(paths(app, "POST").filter((p) => p.endsWith("/renew"))).toEqual(["/v1/play/p1/renew"]);
  await app.wait(2200);
  expect(posted(app, "/renew")).toEqual([{ part_position_ms: 10_000 }, {
    part_position_ms: 30_000,
  }]);
  await app.keyboard.press("home");
  await app.wait(1200);
  expect(paths(app, "POST").filter((p) => p.endsWith("/renew"))).toEqual([
    "/v1/play/p1/renew",
    "/v1/play/p2/renew",
    "/v1/play/p3/renew",
  ]);
  expect(posted(app, "/renew").at(-1)).toEqual({ part_position_ms: 0 });
  expect(posted(app, "/v1/play")).toHaveLength(1);
  await app.press("id:close-player");
  await app.waitUntil(() => paths(app, "DELETE").includes("/v1/playback/p4"));
  expect(paths(app, "DELETE")).toEqual(["/v1/playback/p4"]);
});

for (const badTrack of [false, true]) {
  test(
    badTrack
      ? "an invalid replacement is deleted"
      : "closing during a track change deletes the replacement",
    async () => {
      const { app } = await launch({ trackDelay: 1000, badTrack }, true);
      await app.press("id:hero-play");
      await app.waitFor("id:web-video");
      await app.press("id:audio");
      await app.press("id:audio-track-2");
      await app.waitUntil(() => posted(app, "/tracks").length === 1);
      if (!badTrack) await app.press("id:close-player");
      await app.waitUntil(() => paths(app, "DELETE").length > 0);
      if (badTrack) await app.press("id:close-player");
      expect(paths(app, "DELETE")).toEqual(["/v1/playback/p2"]);
    },
  );
}

test("closing during a version change ends the old ticket and the unopened new ticket once each", async () => {
  const { app } = await launch({ playDelay: 1000 }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.press("id:video-version");
  await app.press("text:1080p HDR");
  await app.waitUntil(() => posted(app, "/v1/play").length === 2);
  await app.press("id:close-player");
  await app.waitUntil(() => paths(app, "DELETE").length === 2);
  expect(paths(app, "DELETE").sort()).toEqual(["/v1/playback/p1", "/v1/playback/p2"]);
});

test("a reused track change preserves the current video and position", async () => {
  const { app } = await launch({ reuse: true });
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.keyboard.press("right");
  await app.press("id:audio");
  await app.press("id:audio-track-2");
  await app.press("id:audio");
  await app.waitUntil(() => app.accessibility("id:audio-track-2")?.selected === true);
  await app.keyboard.press("escape");
  expect(app.texts()).toContain("0:10");
  await app.press("id:close-player");
  await app.waitUntil(() => paths(app, "DELETE").length > 0);
  expect(paths(app, "DELETE")).toEqual(["/v1/playback/p1"]);
});

test("a track selection made during Next never targets the replacement episode", async () => {
  const { app } = await launch({ upNext, nextDelay: 1500 }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.keyboard.press("right");
  await skipCredits(app);
  await app.press("id:play-next");
  await app.waitUntil(() => posted(app, "/next").length === 1);
  await app.press("id:audio");
  await app.press("id:audio-track-2");
  await app.wait(1700);
  expect(posted(app, "/tracks")).toEqual([]);
  await app.keyboard.press("right");
  await app.press("id:close-player");
  await app.waitUntil(() => paths(app, "DELETE").length === 1);
  const write = app.requests().filter((r) =>
    r.method === "PUT" && new URL(r.url).pathname === "/v1/items/next/progress"
  ).at(-1);
  expect(JSON.parse(write?.body ?? "{}")).toMatchObject({
    playback_id: "p2",
    file_id: "next-file",
    position: 10000,
  });
});

test("Skip credits opens a ten-second countdown before starting the next episode", async () => {
  const { app } = await launch({ upNext }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.keyboard.press("right");
  expect(app.shows("id:up-next")).toBe(false);
  await skipCredits(app);
  expect(app.texts()).toContain("Playing in 10 s");
  await app.wait(9000);
  expect(posted(app, "/next")).toEqual([]);
  await app.wait(1100);
  await app.waitUntil(() => posted(app, "/next").length === 1);
  expect(posted(app, "/next")).toEqual([{ automatic: true }]);
});

test("canceling the countdown keeps Play next available", async () => {
  const { app } = await launch({ upNext }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.keyboard.press("right");
  await skipCredits(app);
  await app.press("id:cancel-next");
  await app.wait(11_000);
  expect(posted(app, "/next")).toEqual([]);
  expect(app.accessibility("id:play-next")?.name).toBe("Play next");
  await app.press("id:play-next");
  await app.waitUntil(() => posted(app, "/next").length === 1);
  expect(posted(app, "/next")).toEqual([{ automatic: false }]);
});

test("N plays the next episode while it is offered", async () => {
  const { app } = await launch({ upNext }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.keyboard.press("right");
  await skipCredits(app);
  await app.keyboard.press("n");
  await app.waitUntil(() => posted(app, "/next").length === 1);
  expect(posted(app, "/next")).toEqual([{ automatic: false }]);
});

test("Skip intro stays visible and operable after the playback controls fade", async () => {
  const { app } = await launch({
    markers: [{ kind: "intro", origin: "chapter", start_ms: 0, end_ms: 8000 }],
  }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:skip-marker");
  await app.wait(3500);
  await app.press("id:skip-marker");
  await app.waitFor("id:skip-marker", { state: "gone" });
  expect(app.texts()).toContain("0:08");
});

test("an intro is skipped once when the account asks for it, with a way back", async () => {
  const { app } = await launch({
    markers: [{ kind: "intro", origin: "online", start_ms: 0, end_ms: 40_000 }],
    skipIntros: true,
  }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:watch-marker");
  expect(app.accessibility("id:watch-marker")?.name).toBe("Watch intro");
  expect(app.texts()).toContain("0:40");
  await app.press("id:watch-marker");
  await app.waitFor("id:skip-marker");
  await app.wait(500);
  expect(app.shows("id:skip-marker")).toBe(true);
  expect(app.shows("id:watch-marker")).toBe(false);
});

test("a changed sequence stops the countdown and explains the changed episode order", async () => {
  const { app } = await launch(
    { upNext, nextFault: { status: 409, code: "sequence_changed" } },
    true,
  );
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.keyboard.press("right");
  await skipCredits(app);
  await app.wait(10_100);
  await app.waitFor(
    "text:Up Next changed on the server. Reopen this title to get the current episode order.",
  );
  expect(posted(app, "/next")).toEqual([{ automatic: true }]);
  expect(app.accessibility("id:play-next")?.name).toBe("Play next");
});

for (
  const [code, action] of [["confirmation_required", "Keep watching"], [
    "autoplay_disabled",
    "Play next",
  ]] as const
) {
  test(`Next honors the server's ${code} decision`, async () => {
    const { app } = await launch({ upNext, nextFault: { status: 409, code } }, true);
    await app.press("id:hero-play");
    await app.waitFor("id:web-video");
    await app.keyboard.press("right");
    await skipCredits(app);
    await app.wait(10_100);
    await app.waitUntil(() => app.accessibility("id:play-next")?.name === action);
    expect(posted(app, "/next")).toEqual([{ automatic: true }]);
    await app.press("id:play-next");
    await app.waitUntil(() => posted(app, "/next").length === 2);
    expect(posted(app, "/next").at(-1)).toEqual({ automatic: false });
  });
}

test("an expired Next renews and retries against the replacement ticket", async () => {
  const { app } = await launch(
    { upNext, nextFault: { status: 410, code: "playback_expired" } },
    true,
  );
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.keyboard.press("right");
  await skipCredits(app);
  await app.press("id:play-next");
  await app.waitUntil(() => paths(app, "POST").includes("/v1/play/p2/next"));
  expect(paths(app, "POST").filter((p) => p.endsWith("/next") || p.endsWith("/renew"))).toEqual([
    "/v1/play/p1/next",
    "/v1/play/p1/renew",
    "/v1/play/p2/next",
  ]);
});

test("after waking with both timers overdue the player recovers the expired ticket before checking it", async () => {
  const { app } = await launch({ expires: 8, renew: 410, oldHeartbeat: 404 }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.clock!.fastForward(20_000);
  await app.waitUntil(() => posted(app, "/v1/play").length === 2);
  expect(posted(app, "/v1/play").at(-1)).toMatchObject({ item: "film", intent: "resume" });
  expect(app.shows("id:web-video")).toBe(true);
});

test("retrying a failed Play from start sends Start again", async () => {
  const { app, stub } = await launch({
    initialMs: 12000,
    fail: { status: 503, code: "transcoder_unavailable" },
  });
  await app.press("label:Play from start");
  await app.waitFor("id:playback-retry");
  stub.failing.play = undefined;
  await app.press("id:playback-retry");
  await app.waitFor("id:web-video");
  expect(posted(app, "/v1/play").map((body) => body.intent)).toEqual(["start", "start"]);
});

test("a delayed heartbeat 404 for the replacing ticket does not close the player", async () => {
  const { app } = await launch({
    fragmented: true,
    oldHeartbeat: 404,
    heartbeatDelay: 700,
    renewDelay: 1400,
  }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.waitUntil(() => paths(app, "GET").includes("/v1/playback/p1"), { timeout: 10_500 });
  await app.keyboard.press("right");
  await app.waitUntil(() => posted(app, "/renew").length === 1);
  await app.wait(1600);
  expect(app.shows("id:web-video")).toBe(true);
  expect(posted(app, "/v1/play")).toHaveLength(1);
});

test("a heartbeat 404 for the live ticket still closes playback", async () => {
  const { app } = await launch({ oldHeartbeat: 404 }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.waitFor("id:web-video", { state: "gone", timeout: 11_000 });
  expect(paths(app, "GET")).toContain("/v1/playback/p1");
});

test("closing during Next deletes the newly issued episode ticket", async () => {
  const { app } = await launch({ upNext, nextDelay: 1000 }, true);
  await app.press("id:hero-play");
  await app.waitFor("id:web-video");
  await app.keyboard.press("right");
  await skipCredits(app);
  await app.press("id:play-next");
  await app.waitUntil(() => posted(app, "/next").length === 1);
  await app.press("id:close-player");
  await app.waitUntil(() => paths(app, "DELETE").includes("/v1/playback/p2"));
  expect(paths(app, "DELETE")).toEqual(["/v1/playback/p2"]);
});

test("a renewal fallback keeps the seek target if the resumed position differs", async () => {
  const app = await launchPlayback({ fragmented: true, renew: 500, renewOnce: true });
  await app.waitFor("text:p1 at 0");
  await app.press("id:progress");
  await app.press("id:retry");
  await app.waitFor("text:p3 at 17");
  expect(paths(app, "POST").filter((p) => p.endsWith("/renew"))).toEqual([
    "/v1/play/p1/renew",
    "/v1/play/p2/renew",
  ]);
  expect(posted(app, "/renew")).toEqual([{ part_position_ms: 17_000 }, {
    part_position_ms: 17_000,
  }]);
});

test("browser Try again renews from the current file time", async () => {
  const app = await launchPlayback({ fragmented: true });
  await app.waitFor("text:p1 at 0");
  await app.press("id:progress");
  await app.press("id:retry");
  await app.waitFor("text:p2 at 17");
  expect(posted(app, "/renew")).toEqual([{ part_position_ms: 17_000 }]);
});

test("late native time events before and after the next load are discarded", async () => {
  const app = await launchPlayback({ upNext });
  await app.waitFor("text:p1 at 0");
  await app.press("id:advance");
  await app.waitFor("text:p2 at 0");
  await app.press("id:old-time");
  await app.press("id:close");
  await app.waitUntil(() => paths(app, "DELETE").length === 1);
  expect(paths(app, "PUT")).not.toContain("/v1/items/next/progress");
});

test("browser EOF records completion and leaves the episode transition to Up next", async () => {
  const app = await launchPlayback({ upNext, fragmented: true });
  await app.waitFor("text:p1 at 0");
  await app.press("id:repeat");
  await app.press("id:end");
  await app.waitUntil(() => paths(app, "PUT").includes("/v1/items/film/progress"));
  const write = app.requests().find((r) => r.method === "PUT");
  expect(JSON.parse(write?.body ?? "{}")).toMatchObject({ finished: true });
  expect(posted(app, "/next")).toEqual([]);
  expect(posted(app, "/renew")).toEqual([]);
});

test("cancelling Up Next suppresses automatic Next at browser EOF and still saves completion", async () => {
  const app = await launchPlayback({ upNext });
  await app.waitFor("text:p1 at 0");
  await app.press("id:cancel");
  await app.press("id:end");
  await app.waitUntil(() => paths(app, "PUT").includes("/v1/items/film/progress"));
  expect(posted(app, "/next")).toEqual([]);
  await app.press("id:advance");
  await app.waitFor("text:p2 at 0");
  expect(posted(app, "/next")).toEqual([{ automatic: false }]);
});

test("sign-out saves final video progress before ending the API login", async () => {
  const app = await launchPlayback();
  await app.waitFor("text:p1 at 0");
  await app.press("id:progress");
  await app.press("id:sign-out");
  await app.waitUntil(() => paths(app, "DELETE").includes("/v1/sessions/current"));
  const order = app.requests().map((r) => r.method + " " + new URL(r.url).pathname);
  expect(order.indexOf("PUT /v1/items/film/progress")).toBeGreaterThan(-1);
  expect(order.indexOf("PUT /v1/items/film/progress")).toBeLessThan(
    order.indexOf("DELETE /v1/playback/p1"),
  );
  expect(order.indexOf("DELETE /v1/playback/p1")).toBeLessThan(
    order.indexOf("DELETE /v1/sessions/current"),
  );
});
