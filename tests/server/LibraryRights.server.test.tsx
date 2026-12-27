// What an open app does when its account gets or loses a library.
import { expect } from "nsh/test";
import type { BrowsePage } from "../../api/catalog";
import type { QueueEntry } from "../../api/profile";
import { openSockets, serverApp, serverRequest, serverTest } from "../support/server";

type App = Awaited<ReturnType<typeof serverApp>>;
type User = { id: string; username: string; library_ids: string[] };
const slow = { timeout: 15_000 };
const call = <T,>(app: App, method: string, path: string, body?: unknown) =>
  serverRequest<T>(method, path, app.storage()["heya.token"], body);

serverTest(
  "A library that comes or goes leaves the page and the song, and its titles are gone",
  async () => {
    await openSockets();
    const admin = await serverApp("./App.tsx", { account: "admin" });
    const app = await serverApp("./tests/support/MutedApp.tsx");
    const { data: users } = await call<User[]>(admin, "GET", "/v1/admin/users");
    const user = users.find((row) => row.username === app.storage()["heya.username"])!;
    const { data: home } = await call<BrowsePage>(app, "GET", "/v1/browse?view=home");
    const movies = home.libraries.find((library) => library.kind === "movies")!.id;
    const title = home.items.find((item) => item.kind === "movie")!.title;
    /** Goes down Home until the row shows. Home reads its rows on the way. */
    const reach = async (selector: string) => {
      await app.waitFor("id:page", slow);
      for (let i = 0; i < 40 && !app.shows(selector); i++) {
        await app.scroll("id:page", 500).catch(() => {});
        await app.wait(150);
      }
      await app.waitFor(selector, slow);
    };
    const grants = async (ids: string[]) => {
      const path = "/v1/admin/users/" + user.id;
      expect((await call(admin, "PATCH", path, { library_ids: ids })).status).toBe(204);
    };
    const songs = async () =>
      (await call<{ entries: { active?: QueueEntry } }>(
        app,
        "GET",
        "/v1/profile/queue?format=operations",
      )).data.entries.active?.items;
    const homeReads = () =>
      app.requests().filter((r) => {
        const url = new URL(r.url);
        return url.pathname === "/v1/browse" && url.searchParams.get("view") === "home";
      }).length;
    const stays = () => {
      expect(app.shows("id:side-Playback")).toBe(true);
      expect(app.shows("text:Nothing playing")).toBe(false);
    };
    await app.waitFor("id:tab-Music", slow);
    await app.press("id:tab-Music");
    await app.waitFor("id:side-Songs", slow);
    await app.press("id:side-Songs");
    await app.waitFor("id:songs-play", slow);
    await app.press("id:songs-play");
    await app.waitFor("text:Nothing playing", { state: "gone", ...slow });
    await app.waitFor("id:audio-opening", { state: "gone", ...slow });
    const queued = await songs();
    expect(queued?.length).toBeGreaterThan(1);
    await app.press("id:settings");
    await app.waitFor("id:side-Playback", slow);
    try {
      let before = homeReads();
      await grants(user.library_ids.filter((id) => id !== movies));
      await app.waitUntil(() => homeReads() > before, slow);
      await app.wait(1500);
      stays();
      expect(await songs()).toEqual(queued);
      await app.press("id:tab-Home");
      await reach("id:albums-heading");
      expect(app.shows("id:movies-heading")).toBe(false);
      expect(app.texts().includes(title)).toBe(false);

      await app.press("id:settings");
      await app.waitFor("id:side-Playback", slow);
      before = homeReads();
      await grants(user.library_ids);
      await app.waitUntil(() => homeReads() > before, slow);
      await app.wait(1500);
      stays();
      await app.press("id:tab-Home");
      await reach("id:movies-heading");
    } finally {
      await grants(user.library_ids);
    }
  },
  90000,
);
