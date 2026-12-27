// A film over a bad line, as with a server at home and a viewer elsewhere: a
// slow start, and files that go away in the middle and come back.
// HEYA_NATIVE_VIDEO_TESTS=1 and HEYA_NATIVE_AUDIO_TESTS=1 play for real, without
// a window and without sound.
import { expect } from "nsh/test";
import type { BrowsePage } from "../../api/catalog";
import type { Offline } from "../support/OfflineApp";
import { type App, openSeries, shown } from "../support/progress";
import {
  controlUrl,
  seededItem,
  serverAction,
  serverApp,
  serverRequest,
  serverTarget,
  serverTest,
  setMedia,
  tell,
} from "../support/server";

const played = (app: App) => {
  const time = app.texts().map((t) => /^(\d+):(\d\d)$/.exec(t)).find(Boolean);
  return time ? Number(time[1]) * 60 + Number(time[2]) : -1;
};
// The controls hide while a film plays, so each look moves the pointer.
async function until(app: App, what: string, check: () => boolean, timeout = 30_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    await app.hover("id:video-player").catch(() => {});
    if (check()) return;
    await app.wait(300);
  }
  throw new Error("Not reached: " + what + ". " + app.texts().join(" | "));
}

serverTest(
  "a film waits for files that go away in the middle, goes on by itself and is not finished",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await serverApp("./tests/support/MutedApp.tsx", {
      platform: "macos",
      width: 1300,
      height: 840,
    });
    const episode = seededItem("harbor-signal-s1e1");
    await openSeries(app, seededItem("harbor-signal"));
    await app.waitFor("id:episode-" + episode, { timeout: 10_000 });
    await app.press("id:episode-" + episode);
    await app.waitFor("id:hero-play", { timeout: 10_000 });
    try {
      // About as fast as the film plays, so little of it waits in the buffer.
      await setMedia({ rate: 11_000 });
      await app.press("id:hero-play");
      await app.waitFor("text:OPENING…", { timeout: 10_000 });
      await until(app, "the film plays", () => played(app) >= 5);
      await setMedia({ gone: true });
      await until(app, "the player waits", () => shown(app, "Waiting for the connection"));
      const cut = played(app);
      expect(shown(app, "The server cannot reach its files.")).toBe(true);
      expect(shown(app, "Up next")).toBe(false);
      const { data } = await serverRequest<{ item: { finished?: boolean } }>(
        "GET",
        "/v1/items/" + episode,
        app.storage()["heya.token"],
      );
      expect(!!data.item.finished).toBe(false);
      await setMedia({ rate: 60_000 });
      await until(app, "the film goes on", () => played(app) > cut + 2 && played(app) < cut + 15);
      expect(shown(app, "Waiting for the connection")).toBe(false);
    } finally {
      await setMedia();
    }
  },
  90_000,
);

serverTest(
  "a line that is too slow offers a lower quality",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await serverApp("./tests/support/MutedApp.tsx", {
      platform: "macos",
      width: 1300,
      height: 840,
    });
    const episode = seededItem("harbor-signal-s1e1");
    // The test before this one leaves a place in the episode.
    const { status } = await serverRequest(
      "PUT",
      "/v1/items/" + episode + "/watched",
      app.storage()["heya.token"],
      { finished: false },
    );
    expect(status).toBeLessThan(300);
    await openSeries(app, seededItem("harbor-signal"));
    await app.waitFor("id:episode-" + episode, { timeout: 10_000 });
    await app.press("id:episode-" + episode);
    await app.waitFor("id:hero-play", { timeout: 10_000 });
    try {
      await setMedia({ rate: 11_000 });
      await app.press("id:hero-play");
      // The line gets slow after the first picture: opening does not count.
      await until(
        app,
        "the film plays from the start",
        () => !shown(app, "OPENING…") && played(app) >= 2 && played(app) < 9,
      );
      await setMedia({ rate: 3_000 });
      await until(app, "the player says why", () => app.shows("id:slow-line"), 50_000);
      expect(shown(app, "Waiting for the connection")).toBe(false);
      await app.press("id:lower-quality");
      await setMedia();
      await until(app, "the lower quality plays", () => shown(app, "240p"), 30_000);
      const at = played(app);
      await until(app, "the film goes on", () => played(app) > at + 1);
      expect(app.shows("id:slow-line")).toBe(false);
    } finally {
      await setMedia();
    }
  },
  90_000,
);

serverTest(
  "the next episode starts although the server restarted",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await serverApp("./tests/support/MutedApp.tsx", {
      platform: "macos",
      width: 1300,
      height: 840,
    });
    const episode = seededItem("harbor-signal-s1e1");
    await openSeries(app, seededItem("harbor-signal"));
    await app.waitFor("id:episode-" + episode, { timeout: 10_000 });
    await app.press("id:episode-" + episode);
    await app.waitFor("id:hero-play", { timeout: 10_000 });
    await app.press("id:hero-play");
    await until(app, "the episode plays", () => played(app) >= 4);
    await serverAction("restart_server");
    await until(
      app,
      "the next one plays",
      () => shown(app, "Incoming Tide  ·  ") && !shown(app, "First Watch") && played(app) >= 2,
      60_000,
    );
  },
  120_000,
);

serverTest(
  "a jump past the buffer says soon that the files are away, and goes on there",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await serverApp("./tests/support/MutedApp.tsx", {
      platform: "macos",
      width: 1300,
      height: 840,
    });
    const episode = seededItem("harbor-signal-s1e1");
    await serverRequest(
      "PUT",
      "/v1/items/" + episode + "/watched",
      app.storage()["heya.token"],
      { finished: false },
    );
    await openSeries(app, seededItem("harbor-signal"));
    await app.waitFor("id:episode-" + episode, { timeout: 10_000 });
    await app.press("id:episode-" + episode);
    await app.waitFor("id:hero-play", { timeout: 10_000 });
    try {
      await setMedia({ rate: 11_000 });
      await app.press("id:hero-play");
      await until(app, "the film plays", () => played(app) >= 2);
      await setMedia({ gone: true });
      const from = played(app);
      await app.keyboard.press("right");
      const asked = Date.now();
      await until(app, "the player waits", () => shown(app, "Waiting for the connection"));
      const told = Date.now() - asked;
      console.log("The message came after " + told + " ms.");
      expect(told).toBeLessThan(6000);
      await setMedia({ rate: 60_000 });
      await until(app, "the film goes on", () => played(app) > from + 7);
    } finally {
      await setMedia();
    }
  },
  90_000,
);

const song = (app: App) => JSON.parse(app.storage()["test.offline"] ?? "{}") as Offline;
async function openAlbum() {
  const app = await serverApp("./tests/support/OfflineApp.tsx", {
    storage: { "test.control": controlUrl() },
  });
  const { data: shelf } = await serverRequest<BrowsePage>(
    "GET",
    "/v1/browse?view=library&group=albums&q=Donuts",
    app.storage()["heya.token"],
  );
  const album = shelf.items.find((row) => row.kind === "album" && row.title === "Donuts")!;
  for (const step of ["tab-Music", "side-Albums", "album-" + album.id]) {
    await app.waitFor("id:" + step, { timeout: 20_000 });
    await app.press("id:" + step);
  }
  await app.waitFor("id:album-play", { timeout: 20_000 });
  return app;
}

serverTest(
  "the next episode waits for files that are away and starts by itself",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await serverApp("./tests/support/MutedApp.tsx", {
      platform: "macos",
      width: 1300,
      height: 840,
    });
    const episode = seededItem("harbor-signal-s1e1");
    await openSeries(app, seededItem("harbor-signal"));
    await app.waitFor("id:episode-" + episode, { timeout: 10_000 });
    await app.press("id:episode-" + episode);
    await app.waitFor("id:hero-play", { timeout: 10_000 });
    try {
      await app.press("id:hero-play");
      // By now the whole episode is in the buffer.
      await until(app, "the episode plays", () => played(app) >= 4);
      await setMedia({ gone: true });
      await until(
        app,
        "the next one waits",
        () => shown(app, "Incoming Tide") && shown(app, "Waiting for the connection"),
        60_000,
      );
      expect(shown(app, "First Watch")).toBe(false);
      await setMedia();
      await until(app, "the next one plays", () => played(app) >= 2);
      expect(shown(app, "Incoming Tide")).toBe(true);
    } finally {
      await setMedia();
    }
  },
  150_000,
);

serverTest(
  "a song that breaks off goes on at the same place, and songs on disk play without the files",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await openAlbum();
    try {
      // A little faster than the song plays, so most of it is still to come.
      await setMedia({ rate: 130_000 });
      await app.press("id:album-play");
      await app.waitUntil(() => song(app).position > 2, { timeout: 30_000 });
      const first = song(app).title;
      await setMedia({ gone: true });
      await app.waitFor("id:audio-waiting", { timeout: 40_000 });
      const cut = song(app).position;
      for (let i = 0; i < 10; i++) {
        await app.wait(1000);
        expect(song(app).title).toBe(first);
        expect(song(app).position).toBe(cut);
      }
      await setMedia();
      await app.waitUntil(() => song(app).position > cut, { timeout: 20_000 });
      expect(song(app).position).toBeLessThan(cut + 3);

      await app.waitUntil(() => song(app).stored.length >= 6, { timeout: 30_000 });
      await setMedia({ gone: true });
      await tell("end");
      const second = song(app).queue[1];
      await app.waitUntil(() => song(app).title === second && song(app).position > 1, {
        timeout: 20_000,
      });
      expect(app.shows("id:audio-waiting")).toBe(false);
    } finally {
      await setMedia();
    }
  },
  150_000,
);

serverTest(
  "a song waits for files that are away and is not skipped",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await openAlbum();
    const now = () => song(app);
    try {
      await setMedia({ gone: true });
      await app.press("id:album-play");
      await app.waitUntil(() => now().queue?.length > 0 && now().waiting, { timeout: 15_000 });
      const first = now().queue[0];
      for (let i = 0; i < 12; i++) {
        await app.wait(1000);
        expect(now().title).toBe(first);
        expect(now().paused).toBe(false);
        expect(shown(app, "Could not play")).toBe(false);
      }
      expect(app.shows("id:audio-waiting")).toBe(true);
      await setMedia();
      await app.waitUntil(() => now().title === first && now().position > 1 && !now().waiting, {
        timeout: 20_000,
      });
    } finally {
      await setMedia();
    }
  },
  90_000,
);
