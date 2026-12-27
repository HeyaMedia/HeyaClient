// Grant changes on a disposable server. This file has its own database, so
// removing the viewer's TV grant cannot affect the other progress tests.
import { expect } from "nsh/test";
import { seededItem, serverApp, serverTest } from "../support/server";
import { device, openSeries, shown, startPlayer, writes } from "../support/progress";

type User = { id: string; username: string; library_ids: string[] };

/** Removes the viewer's Shows grant and returns a function that restores it. */
async function revokeShows() {
  const admin = await device("admin");
  const viewer = (await admin.call<User[]>("GET", "/v1/admin/users")).find((u) =>
    u.username === "test-viewer"
  )!;
  const shows =
    (await (await device()).call<{ id: string; name: string }[]>("GET", "/v1/libraries")).find(
      (l) => l.name === "Shows",
    )!.id;
  const change = (library_ids: string[]) =>
    admin.call("PATCH", "/v1/admin/users/" + viewer.id, { library_ids });
  await change(viewer.library_ids.filter((id) => id !== shows));
  return () => change(viewer.library_ids);
}

serverTest(
  "after the TV grant is removed, its write is refused and Continue drops the series",
  async () => {
    const phone = await device();
    const series = "id:resume-" + seededItem("severance");
    const film = "id:resume-" + seededItem("zebra");
    await phone.progress(seededItem("severance-s1e2"), 600_000);
    await phone.progress(seededItem("zebra"), 40_000);
    const app = await serverApp();
    await app.waitFor(series, { timeout: 10000 });
    expect(app.shows(film)).toBe(true);

    const restore = await revokeShows();
    try {
      // The card is from the last shelf. The server refuses its write, and the next shelf omits it.
      await app.rightClick(series);
      await app.press("id:action-Mark as watched");
      await app.waitFor(series, { state: "gone", timeout: 10000 });
      expect(app.shows(film)).toBe(true);
      expect(writes(app).map((w) => w.path)).toContain(
        "/v1/items/" + seededItem("severance-s1e2") + "/watched?return_item=true",
      );
      const again = await serverApp();
      await again.waitFor(film, { timeout: 10000 });
      expect(again.shows(series)).toBe(false);
      again.dispose();
    } finally {
      await restore();
    }
    // The refused write changed nothing on the server.
    expect((await phone.item(seededItem("severance-s1e2"))).watch_state).toBe("in_progress");
  },
);

serverTest(
  "revoking the grant during playback ends the stream and keeps the server's last place",
  async () => {
    const phone = await device();
    const episode = seededItem("battlestar-1978-s1e1");
    await phone.progress(episode, 30_000);
    // The headless engine plays through the browser path; the hosts use their own.
    const app = await serverApp("./App.tsx", { platform: "web" });
    await openSeries(app, seededItem("battlestar-1978"));
    if (!(await startPlayer(app))) return;
    const restore = await revokeShows();
    try {
      // The session check runs every ten seconds, paused or not.
      await app.waitUntil(() => shown(app, "Playback ended"), { timeout: 25000 });
      expect(app.shows("id:close-player")).toBe(false);
    } finally {
      await restore();
    }
    const item = await phone.item(episode);
    expect(item.watch_state).toBe("in_progress");
    expect(item.resume_position).toBeGreaterThanOrEqual(30_000);
  },
  60000,
);
