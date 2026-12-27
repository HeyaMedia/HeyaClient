// Video playback through the server's intent (POST /v1/play) on a disposable
// server. The headless engine and the web target play through the browser
// path; the server picks the file, the tracks, the start and what follows.
import { type AccessibilityNode, expect } from "nsh/test";
import { seededItem, serverApp, serverTarget, serverTest, setFaults } from "../support/server";
import { type App, device, shown } from "../support/progress";

const id = seededItem;
type Call = { method: string; path: string; body: Record<string, any> };
function calls(app: App, prefix: string): Call[] {
  return app
    .requests()
    .map((r) => ({ method: r.method, url: new URL(r.url), body: r.body ? JSON.parse(r.body) : {} }))
    .filter((r) => r.url.pathname.startsWith(prefix))
    .map((r) => ({ method: r.method, path: r.url.pathname, body: r.body }));
}
const plays = (app: App) => calls(app, "/v1/play").filter((c) => c.method === "POST");
const opened = (app: App) => plays(app).filter((c) => c.path === "/v1/play");

async function open(options: Parameters<typeof serverApp>[1] = {}) {
  // The native player plays the real sound track, so its app is muted.
  const path = serverTarget() === "macos" ? "./tests/support/MutedApp.tsx" : "./App.tsx";
  return serverApp(path, { platform: "web", ...options });
}
async function find(app: App, text: string, key: string) {
  await app.waitFor("id:search", { timeout: 10000 });
  await app.press("id:search");
  // Search can open while the catalog still loads.
  await app.waitFor("id:query", { timeout: 10000 });
  await app.type("id:query", text);
  await app.waitFor("id:result-" + id(key), { timeout: 10000 });
  await app.press("id:result-" + id(key));
  await app.waitUntil(() => !!app.layout("id:hero-play"), { timeout: 10000 });
}
/** A page opens with what the result knew. Its episodes follow. */
async function pressLater(app: App, target: string) {
  await app.waitUntil(() => app.shows(target) && !!app.layout(target), { timeout: 10000 });
  try {
    await app.press(target);
  } catch (e) {
    // The list drew the row again in between: nothing was clicked yet.
    if (!String(e).includes("has no native view")) throw e;
    await app.wait(300);
    await app.press(target);
  }
}
async function player(app: App) {
  await app.waitFor("id:close-player", { timeout: 15000 });
}
/** A real player seeks once its file has loaded; the headless one has no file to load. */
async function playing(app: App) {
  const clock = () => app.texts().find((t) => /^\d+:\d\d$/.test(t));
  const first = clock();
  if (serverTarget()) await app.waitUntil(() => clock() !== first, { timeout: 15000 });
}
/** The controls fade after three idle seconds; the pointer brings them back. */
/** Moves the mouse to a control, which shows it, and stays there for a moment as a person does. */
async function reach(app: App, target: string) {
  await app.hover("id:video-player");
  await app.hover(target);
  await app.waitUntil(() => (app.viewStyle(target)?.effectiveOpacity ?? 0) > 0);
  await app.wait(150);
}
async function controls(app: App, target: string) {
  await reach(app, target);
  await app.press(target);
}
/** Each case starts its titles from nothing, whatever ran before it. */
async function fresh(...keys: string[]) {
  const phone = await device();
  for (const key of keys) await phone.watched(id(key), false);
  return phone;
}
/** The menu choice that is not playing now. */
function unchecked(app: App): string | undefined {
  const walk = (n: AccessibilityNode | null | undefined): string | undefined => {
    if (!n) return;
    if (n.role === "menuitemradio" && n.checked === "false") return n.name ?? n.label ?? undefined;
    for (const child of n.children) {
      const found = walk(child);
      if (found) return found;
    }
  };
  return walk(app.accessibility());
}

serverTest(
  "Resume, Play from start and an episode row send the intent the server plays",
  async () => {
    const phone = await fresh("glass-horizon", "harbor-signal");
    await phone.progress(id("glass-horizon"), 12_000);
    const app = await open();
    await find(app, "Glass Horizon", "glass-horizon");
    await app.waitUntil(() => app.accessibility("id:hero-play")?.name === "Resume at 0:12", {
      timeout: 10000,
    });
    await app.press("id:hero-play");
    await player(app);
    expect(opened(app).at(-1)?.body).toMatchObject({ item: id("glass-horizon"), intent: "resume" });
    const profile = opened(app).at(-1)?.body.profile;
    if (serverTarget() === "macos") {
      expect(profile).toMatchObject({
        preset: "native",
        hls: true,
        hdr: false,
      });
    } else {expect(profile).toMatchObject({
        preset: "portable",
        hls: false,
        subtitle_codecs: [],
      });}
    expect(opened(app).at(-1)?.body.profile.forced_subtitles).toBeUndefined();
    // The server's start opens the player at the saved place; a real player plays on from there.
    const seconds = (
      t?: string,
    ) => (t ? Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]) : -1);
    await app.waitUntil(() => seconds(app.texts().find((t) => /^\d+:\d\d$/.test(t))) >= 12);
    await app.press("id:close-player");

    await app.press("label:Play from start");
    await player(app);
    expect(opened(app).at(-1)?.body).toMatchObject({ item: id("glass-horizon"), intent: "start" });
    await app.press("id:close-player");

    await app.press("id:back");
    await app.press("id:back");
    await find(app, "Harbor Signal", "harbor-signal");
    await pressLater(app, "id:play-" + id("harbor-signal-s1e2"));
    await player(app);
    expect(opened(app).at(-1)?.body).toMatchObject({
      item: id("harbor-signal-s1e2"),
      intent: "episode",
      context: { kind: "series", id: id("harbor-signal") },
    });
    expect(shown(app, "S1 E2")).toBe(true);
  },
);

serverTest("progress writes carry the playback and the file, relative to the file", async () => {
  await fresh("twin-reel");
  const app = await open();
  await find(app, "Twin Reel", "twin-reel");
  await app.press("id:hero-play");
  await player(app);
  await app.keyboard.press("right");
  await app.press("id:close-player");
  // The session ends after its last save, which uses its ticket.
  await app.waitUntil(() => calls(app, "/v1/playback/").some((c) => c.method === "DELETE"), {
    timeout: 10000,
  });
  const order = app.requests().map((r) => r.method + " " + new URL(r.url).pathname);
  const save = order.indexOf("PUT /v1/items/" + id("twin-reel") + "/progress");
  expect(save).toBeGreaterThan(-1);
  expect(save).toBeLessThan(order.findIndex((o) => o.startsWith("DELETE /v1/playback/")));
  const write = calls(app, "/v1/items/" + id("twin-reel") + "/progress")[0];
  expect(write.method).toBe("PUT");
  expect(write.body.unit).toBe("ms");
  // Ten seconds on from the start; a real player keeps playing until it closes.
  expect(write.body.position).toBeGreaterThanOrEqual(10_000);
  expect(write.body.position).toBeLessThan(serverTarget() ? 30_000 : 10_001);
  expect(write.body.playback_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(write.body.file_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(Date.parse(write.body.observed_at)).toBeGreaterThan(0);
  expect(calls(app, "/v1/playback/" + write.body.playback_id).some((c) => c.method === "DELETE"))
    .toBe(true);
});

serverTest(
  "a season's Play names the season, and its last episode offers nothing after it",
  async () => {
    const phone = await fresh("harbor-signal");
    await phone.watched(id("harbor-signal-s1e0"), true);
    await phone.watched(id("harbor-signal-s1e1"), true);
    await phone.watched(id("harbor-signal-s1e2"), true);
    const app = await open();
    await find(app, "Harbor Signal", "harbor-signal");
    await pressLater(app, "id:episode-" + id("harbor-signal-s1e3"));
    await app.waitFor("id:see-all-season", { timeout: 10000 });
    await app.press("id:see-all-season");
    await app.waitFor("id:season-play", { timeout: 10000 });
    await app.press("id:season-play");
    await player(app);
    expect(opened(app).at(-1)?.body).toMatchObject({
      item: id("harbor-signal-s1"),
      intent: "resume",
      context: { kind: "season", id: id("harbor-signal-s1") },
    });
    expect(shown(app, "S1 E3")).toBe(true);
    await app.keyboard.press("end");
    await app.wait(500);
    expect(app.shows("id:up-next")).toBe(false);
    expect(plays(app).some((c) => c.path.endsWith("/next"))).toBe(false);
  },
);

serverTest(
  "a multipart film continues into its second part and the timeline spans the whole work",
  async () => {
    await fresh("twin-reel");
    const app = await open();
    await find(app, "Twin Reel", "twin-reel");
    await app.press("id:hero-play");
    await player(app);
    expect(shown(app, "1:00")).toBe(true);
    // The player goes on when the video itself ends. Headless plays no video.
    if (!serverTarget()) return;
    await app.keyboard.press("end");
    await app.waitUntil(() => plays(app).some((c) => c.path.endsWith("/next")), { timeout: 10000 });
    const next = plays(app).find((c) => c.path.endsWith("/next"))!;
    expect(next.body).toMatchObject({ automatic: true });
    // The second part starts where the first ended, at 0:30 of 1:00.
    await app.waitUntil(() => shown(app, "0:30") && app.shows("id:close-player"), {
      timeout: 10000,
    });
    expect(app.shows("id:up-next")).toBe(false);
  },
);

serverTest("Up next counts down after playback ends", async () => {
  // The countdown starts when the video itself ends. Headless plays no video.
  if (!serverTarget()) return;
  await fresh("harbor-signal");
  const app = await open();
  await find(app, "Harbor Signal", "harbor-signal");
  await pressLater(app, "id:play-" + id("harbor-signal-s1e1"));
  await player(app);
  await playing(app);
  await app.keyboard.press("right");
  await app.keyboard.press("right");
  // 0:20 is before the credits at 0:25.
  expect(app.shows("id:up-next")).toBe(false);
  await app.waitFor("id:up-next", { timeout: 15000 });
  await app.waitUntil(() => app.texts().some((t) => /^Playing in \d+ s$/.test(t)));
  expect(shown(app, "Incoming Tide")).toBe(true);
  await app.waitUntil(() => plays(app).some((c) => c.path.endsWith("/next")), { timeout: 15000 });
  expect(plays(app).find((c) => c.path.endsWith("/next"))!.body).toMatchObject({
    automatic: true,
  });
  await app.waitUntil(() => shown(app, "S1 E2"), { timeout: 10000 });
});

serverTest("a server that is away at the end of an episode only delays the next one", async () => {
  if (!serverTarget()) return;
  const ended = id("harbor-signal-s1e1");
  const phone = await fresh("harbor-signal");
  const app = await open();
  await find(app, "Harbor Signal", "harbor-signal");
  await pressLater(app, "id:play-" + ended);
  await player(app);
  await playing(app);
  await app.keyboard.press("right");
  await app.keyboard.press("right");
  await app.waitUntil(() => calls(app, "/v1/play/").some((c) => c.path.endsWith("/prepare")), {
    timeout: 15000,
  });
  // A stream that restarted for the seek has another address than the first.
  const playback = calls(app, "/v1/play/").filter((c) => c.path.endsWith("/prepare")).at(-1)!
    .path.split("/")[3];
  try {
    await setFaults(
      { method: "POST", path: `/v1/play/${playback}/next`, status: 503, times: 3 },
      { method: "PUT", path: `/v1/items/${ended}/progress`, status: 503, times: 3 },
    );
    await app.waitFor("id:up-next", { timeout: 20000 });
    await app.waitUntil(() => shown(app, "S1 E2") && !app.shows("id:up-next"), { timeout: 30000 });
    expect(opened(app).length).toBe(1);
    await app.waitUntil(() => app.texts().includes("0:02"), { timeout: 15000 });
    expect((await phone.item(ended)).finished).toBe(true);
  } finally {
    await setFaults();
  }
}, 90000);

serverTest("with autoplay off, Up next waits for Play next", async () => {
  const phone = await fresh("harbor-signal");
  const prefs = await phone.call<{ revision: string }>("GET", "/v1/profile/preferences");
  await phone.call("PATCH", "/v1/profile/preferences", {
    set: { autoplay: false },
    revision: prefs.revision,
  });
  const app = await open();
  await find(app, "Harbor Signal", "harbor-signal");
  await pressLater(app, "id:play-" + id("harbor-signal-s1e1"));
  await player(app);
  await playing(app);
  await app.keyboard.press("end");
  await app.waitFor("id:up-next", { timeout: 10000 });
  expect(app.texts()).toContain("Up next");
  expect(app.shows("id:cancel-next")).toBe(false);
  expect(app.accessibility("id:play-next")?.name).toBe("Play next");
  await app.wait(1500);
  expect(plays(app).some((c) => c.path.endsWith("/next"))).toBe(false);
  await app.press("id:play-next");
  await app.waitUntil(() => plays(app).some((c) => c.path.endsWith("/next")), { timeout: 10000 });
  expect(plays(app).find((c) => c.path.endsWith("/next"))!.body).toEqual({ automatic: false });
  const after = await phone.call<{ revision: string }>("GET", "/v1/profile/preferences");
  await phone.call("PATCH", "/v1/profile/preferences", {
    set: { autoplay: true },
    revision: after.revision,
  });
});

serverTest(
  "a track change keeps the stream when it can and opens the replacement when it must",
  async () => {
    // libmpv selects tracks in the Matroska file itself. The browser gets a
    // fragmented MP4 that the server replaces for other audio or burned-in PGS.
    const native = serverTarget() === "macos";
    await fresh("two-voices");
    const app = await open();
    await find(app, "Two Voices", "two-voices");
    await app.press("id:hero-play");
    await player(app);
    await controls(app, "id:audio");
    await app.waitFor("id:audio-track-2", { timeout: 10000 });
    expect(app.accessibility("id:audio-track-2")?.name).toContain("Danish");
    await app.press("id:audio-track-2");
    await app.waitUntil(() => plays(app).some((c) => c.path.endsWith("/tracks")), {
      timeout: 10000,
    });
    expect(plays(app).find((c) => c.path.endsWith("/tracks"))!.body).toMatchObject({
      audio_track: 2,
      subtitle_track: -1,
    });
    await controls(app, "id:audio");
    await app.waitUntil(() => app.accessibility("id:audio-track-2")?.selected === true, {
      timeout: 10000,
    });
    await app.keyboard.press("escape");
    await controls(app, "id:captions");
    await app.press("id:subtitle-track-4");
    await app.waitUntil(() => plays(app).filter((c) => c.path.endsWith("/tracks")).length === 2, {
      timeout: 10000,
    });
    const tracks = plays(app).filter((c) => c.path.endsWith("/tracks"));
    expect(tracks[1].body).toMatchObject({ audio_track: 2, subtitle_track: 4 });
    await app.wait(1000);
    await controls(app, "id:close-player");
    await app.waitUntil(() => calls(app, "/v1/playback/").some((c) => c.method === "DELETE"), {
      timeout: 10000,
    });
    const used = tracks.map((c) => c.path.split("/")[3]);
    const closed =
      calls(app, "/v1/playback/").filter((c) => c.method === "DELETE").at(-1)!.path.split("/")[3];
    if (native) {
      // Both changes reuse the session: libmpv switches streams in place.
      expect([used[1], closed]).toEqual([used[0], used[0]]);
    } else {
      // Each change brings a replacement stream, and closing ends the newest.
      expect(used[1]).not.toBe(used[0]);
      expect(closed).not.toBe(used[1]);
    }
  },
);

serverTest(
  "on a restarted stream, a seek far ahead renews at the file time and saves it",
  async () => {
    await fresh("two-voices");
    const app = await open();
    await find(app, "Two Voices", "two-voices");
    await app.press("id:hero-play");
    await player(app);
    if (serverTarget()) {
      await playing(app);
      await app.waitUntil(() => !!app.layout("id:timeline"));
      const bar = app.layout("id:timeline")!;
      await reach(app, "id:timeline");
      await app.press("id:timeline", { position: { x: bar.width / 3, y: bar.height / 2 } });
    } else {
      await app.keyboard.press("right");
    }
    // libmpv opens the Matroska file directly; only the browser's stream restarts.
    if (serverTarget() === "macos") {
      // The click on the timeline seeks and does not pause.
      await app.waitUntil(() => shown(app, "0:12"), { timeout: 15000 });
      return;
    }
    await app.waitUntil(() => plays(app).some((c) => c.path.endsWith("/renew")), {
      timeout: 10000,
    });
    const renewed = plays(app).find((c) => c.path.endsWith("/renew"))!;
    expect(renewed.body).toEqual({ part_position_ms: 10_000 });
    await app.waitUntil(() => shown(app, "0:10"), { timeout: 10000 });
    if (serverTarget() === "web") await app.waitUntil(() => shown(app, "0:11"), { timeout: 15000 });
    await controls(app, "id:close-player");
    const progress = "/v1/items/" + id("two-voices") + "/progress";
    await app.waitUntil(() => calls(app, progress).length > 0, { timeout: 10000 });
    expect(calls(app, progress)[0].body).toMatchObject({ unit: "ms", position: 10_000 });
    if (serverTarget() === "web") {
      const old = renewed.path.split("/")[3];
      await app.waitUntil(() => calls(app, progress).some((c) => c.body.playback_id !== old), {
        timeout: 10000,
      });
      const last = calls(app, progress).at(-1)!.body;
      expect(last.position).toBeGreaterThan(10_000);
      expect(last.playback_id).not.toBe(old);
      expect(last.file_id).toBe(calls(app, progress)[0].body.file_id);
    }
  },
);

serverTest(
  "cancelling Up Next keeps the next episode manual at the end of real playback",
  async () => {
    if (serverTarget() !== "web") return;
    await fresh("harbor-signal");
    const app = await open();
    await find(app, "Harbor Signal", "harbor-signal");
    await pressLater(app, "id:play-" + id("harbor-signal-s1e1"));
    await player(app);
    await playing(app);
    await app.keyboard.press("right");
    await app.keyboard.press("right");
    await app.waitFor("id:cancel-next", { timeout: 15000 });
    await app.waitUntil(() => !!app.layout("id:cancel-next"));
    await app.press("id:cancel-next");
    await app.waitUntil(() => app.accessibility("id:play-next")?.name === "Play next");
    await app.waitUntil(() => app.accessibility("id:play-pause")?.name === "Play", {
      timeout: 15000,
    });
    expect(plays(app).some((c) => c.path.endsWith("/next"))).toBe(false);
    expect(app.accessibility("id:play-next")?.name).toBe("Play next");
    await app.press("id:play-next");
    await app.waitUntil(() => plays(app).some((c) => c.path.endsWith("/next")));
    expect(plays(app).find((c) => c.path.endsWith("/next"))!.body).toEqual({ automatic: false });
  },
);

serverTest("on a restarted stream, Skip intro and Up Next follow the file's markers", async () => {
  const phone = await fresh("harbor-signal");
  const pilot = id("harbor-signal-s1e0");
  // Resume inside the intro, which runs from 0:02 to 0:08.
  await phone.progress(pilot, 4_000);
  const app = await open();
  await find(app, "Harbor Signal", "harbor-signal");
  await pressLater(app, "id:play-" + pilot);
  await player(app);
  await app.waitFor("id:skip-marker", { timeout: 10000 });
  expect(app.accessibility("id:skip-marker")?.name).toBe("Skip intro");
  expect(app.shows("id:up-next")).toBe(false);
  await app.press("id:skip-marker");
  await app.waitFor("id:skip-marker", { state: "gone", timeout: 10000 });
  await controls(app, "id:close-player");
  // The credits start at 0:29. From 0:21, ten seconds on restarts the stream at 0:31.
  await phone.progress(pilot, 21_000);
  await app.waitFor("id:play-" + pilot, { timeout: 10000 });
  await app.press("id:play-" + pilot);
  await player(app);
  expect(app.shows("id:up-next")).toBe(false);
  await app.keyboard.press("right");
  if (serverTarget() === "macos") {
    // libmpv plays the Matroska file directly and seeks in it. It plays on
    // from 0:31, so the card shows, then the next episode starts by itself.
    await app.waitUntil(() => app.shows("id:up-next") || shown(app, "S1 E1"), { timeout: 15000 });
    expect(plays(app).some((c) => c.path.endsWith("/renew"))).toBe(false);
    return;
  }
  // Skip intro renewed the stream before, so wait for the renewal of this jump.
  await app.waitUntil(
    () =>
      plays(app).filter((c) => c.path.endsWith("/renew")).at(-1)?.body.part_position_ms === 31_000,
    { timeout: 10000 },
  );
  if (!serverTarget()) return;
  await app.waitFor("id:up-next", { timeout: 10000 });
  expect(shown(app, "First Watch")).toBe(true);
});

serverTest("Play version opens the other file of the same film", async () => {
  await fresh("glass-horizon");
  const app = await open();
  await find(app, "Glass Horizon", "glass-horizon");
  await app.press("id:hero-play");
  await player(app);
  await app.press("id:video-version");
  // The server picks which version plays first; choose the other one.
  await app.waitUntil(() => !!unchecked(app), { timeout: 5000 });
  await app.press("text:" + unchecked(app));
  await app.waitUntil(() => opened(app).length === 2, { timeout: 10000 });
  expect(opened(app)[1].body).toMatchObject({ item: id("glass-horizon"), intent: "resume" });
  expect(opened(app)[1].body.file_id).toMatch(/^[0-9a-f-]{36}$/);
});

serverTest(
  "the server's refusals name the problem, and a changed file offers Try again",
  async () => {
    await fresh("glass-horizon");
    const app = await open();
    await find(app, "Glass Horizon", "glass-horizon");
    try {
      await setFaults({ method: "POST", path: "/v1/play", status: 404 });
      await app.press("id:hero-play");
      await app.waitUntil(() => shown(app, "This title is not available."), { timeout: 10000 });
      expect(app.shows("id:playback-retry")).toBe(false);
      await setFaults({ method: "POST", path: "/v1/play", status: 422 });
      await app.press("id:hero-play");
      await app.waitUntil(() => shown(app, "This title cannot play on this device."), {
        timeout: 10000,
      });
      await setFaults({ method: "POST", path: "/v1/play", status: 409 });
      await app.press("id:hero-play");
      await app.waitFor("id:playback-retry", { timeout: 10000 });
      expect(shown(app, "The file changed on the server.")).toBe(true);
    } finally {
      await setFaults();
    }
    await app.press("id:playback-retry");
    await player(app);
    expect(opened(app).at(-1)?.body).toMatchObject({ item: id("glass-horizon"), intent: "resume" });
  },
);

serverTest("the player renews its ticket before it expires", async () => {
  await fresh("glass-horizon");
  const app = await open({ clock: {} });
  await find(app, "Glass Horizon", "glass-horizon");
  await app.press("id:hero-play");
  await player(app);
  // Tickets last four hours. The player renews well before that.
  await app.clock!.fastForward(4 * 3600 * 1000 * 0.85);
  await app.waitUntil(() => plays(app).some((c) => c.path.endsWith("/renew")), { timeout: 10000 });
  // The renewal asks for the place the player has reached: the start, unless a real player played on.
  const renewed = plays(app).find((c) => c.path.endsWith("/renew"))!.body.part_position_ms;
  if (serverTarget()) expect(renewed).toBeLessThan(30_000);
  else expect(renewed).toBe(0);
  expect(app.shows("id:close-player")).toBe(true);
});
