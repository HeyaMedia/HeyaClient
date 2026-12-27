// Music without the server, from the first download to signing out: the real
// engine, the real files on disk, and a server that goes away and comes back.
import { expect } from "nsh/test";
import type { BrowsePage } from "../../api/catalog";
import type { Offline } from "../support/OfflineApp";
import {
  controlUrl,
  serverApp,
  serverRequest,
  serverTarget,
  serverTest,
  setAway,
  tell,
} from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
const slow = { timeout: 20_000 };
const state = (app: App) => JSON.parse(app.storage()["test.offline"] ?? "{}") as Offline;

serverTest(
  "an album plays on without the server, its plays arrive later, and signing out deletes the songs",
  async () => {
    if (serverTarget() !== "macos") return;
    const app = await serverApp("./tests/support/OfflineApp.tsx", {
      storage: { "test.control": controlUrl() },
    });
    const token = app.storage()["heya.token"];
    const until = async (what: string, check: (now: Offline) => boolean, timeout = 20_000) => {
      try {
        await app.waitUntil(() => check(state(app)), { timeout });
      } catch {
        throw new Error("Not reached: " + what + ". " + JSON.stringify(state(app)));
      }
      return state(app);
    };
    const hears = (title: string) =>
      until(
        title + " sounds",
        (now) => now.title === title && now.position > 0.5 && !now.waiting && !now.paused,
      );

    const { data: shelf } = await serverRequest<BrowsePage>(
      "GET",
      "/v1/browse?view=library&group=albums&q=Donuts",
      token,
    );
    const album = shelf.items.find((row) => row.kind === "album" && row.title === "Donuts")!;
    await app.waitFor("id:tab-Music", slow);
    await app.press("id:tab-Music");
    await app.waitFor("id:side-Albums", slow);
    await app.press("id:side-Albums");
    await app.waitFor("id:album-" + album.id, slow);
    await app.press("id:album-" + album.id);
    await app.waitFor("id:album-play", slow);
    await app.press("id:album-play");

    // The playing song and the next five.
    const ready = await until("six songs on disk", (now) => now.stored?.length >= 6, 40_000);
    const titles = ready.queue;
    expect(titles.length).toBe(8);
    expect(ready.stored).toEqual(titles.slice(0, 6));

    await setAway(true);
    try {
      const before = (await hears(titles[0])).position;
      await until("the song plays on", (now) => now.position > before + 3);

      // The end of a song starts the next one.
      await tell("end");
      await hears(titles[1]);
      await app.waitFor("id:audio-offline", slow);
      await until("seven seconds of it", (now) => now.position > 7);

      // Skipping, up to the last song on disk.
      for (const title of titles.slice(2, 6)) {
        await app.press("id:next-item");
        await hears(title);
      }
      await until("seven seconds of the last one", (now) => now.position > 7);

      // Past it the song plays on, and Heya says why.
      await app.press("id:next-item");
      await app.waitFor(
        "text:The next song is not on this device. The server does not answer.",
        slow,
      );
      await hears(titles[5]);
      await app.press("id:previous-item");
      await hears(titles[4]);
      await app.press("id:next-item");
      await hears(titles[5]);

      // At its end the music waits, and goes on when the server is back.
      await tell("end");
      await until("the music waits", (now) => now.waiting && !now.paused);
    } finally {
      await setAway(false);
    }
    await hears(titles[6]);
    await until("all plays are sent", (now) => now.unsent === 0);
    const { data: plays } = await serverRequest<{ entries: unknown[] }>(
      "GET",
      "/v1/profile/plays?limit=50",
      token,
    );
    const counted = (title: string) =>
      plays.entries.filter((play) => JSON.stringify(play).includes('"' + title + '"')).length;
    expect(counted(titles[1])).toBe(1);
    expect(counted(titles[5])).toBeGreaterThan(0);

    // Less space: the songs played longest ago go first, the wanted ones stay.
    await tell("space 60");
    const small = await until(
      "60 MB",
      (now) => now.bytes <= 60_000_000 && now.stored.includes(now.title),
    );
    expect(small.stored).toContain(small.title);
    expect(small.stored).not.toContain(titles[0]);

    await app.press("id:settings");
    await app.waitFor("id:side-Server", slow);
    await app.press("id:side-Server");
    await app.waitFor("id:sign-out", slow);
    // The page builds up around the button, and a click needs it to stand still.
    await app.wait(1000);
    await app.press("id:sign-out");
    await until("nothing on disk", (now) => now.songs === 0 && now.bytes === 0);
  },
  180_000,
);
