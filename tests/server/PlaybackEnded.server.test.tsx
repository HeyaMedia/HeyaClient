// The server tells the app that plays when its playback ended.
import { expect } from "nsh/test";
import type { Schema } from "../../api/client";
import type { App } from "../support/progress";
import {
  accounts,
  openSockets,
  seededItem,
  serverApp,
  serverRequest,
  serverTarget,
  serverTest,
} from "../support/server";

const slow = { timeout: 15_000 };
const checks = (app: App) =>
  app.requests().filter((r) =>
    r.method === "GET" && /^\/v1\/playback\/[^/]+$/.test(new URL(r.url).pathname)
  );

/** Starts a film as the viewer. */
async function playFilm() {
  await openSockets();
  const app = await serverApp(
    serverTarget() === "macos" ? "./tests/support/MutedApp.tsx" : "./App.tsx",
    { platform: "web" },
  );
  const film = seededItem("zebra");
  await app.waitFor("id:search", slow);
  await app.press("id:search");
  await app.waitFor("id:query", slow);
  await app.type("id:query", "zebra");
  await app.waitFor("id:result-" + film, slow);
  await app.press("id:result-" + film);
  await app.waitUntil(() => !!app.layout("id:hero-play"), slow);
  await app.press("id:hero-play");
  await app.waitFor("id:close-player", slow);
  return { app, film };
}
/** The token of a sign-in of the administrator. */
async function adminToken() {
  const { admin } = await accounts();
  const { data } = await serverRequest<{ token: string }>("POST", "/v1/sessions", undefined, {
    ...admin,
    client_name: "Playback tests",
  });
  return data.token;
}

serverTest(
  "a film that an administrator stops closes at once, without asking all the time",
  async () => {
    const { app, film } = await playFilm();

    // A server that did not tell would be asked by now.
    await app.wait(13_000);
    expect(checks(app)).toHaveLength(0);
    expect(app.shows("id:close-player")).toBe(true);

    const token = await adminToken();
    // The server lists only players that say something. The video of the test does not move, so
    // the test reports for it.
    const report: Schema["Playing"] = {
      item: film,
      paused: false,
      position_ms: 1000,
      duration_ms: 120_000,
      volume: 1,
    };
    const said = await serverRequest(
      "PUT",
      "/v1/players/current",
      app.storage()["heya.token"],
      report,
    );
    expect(said.status).toBeLessThan(300);
    const { data } = await serverRequest<Schema["Playback"][]>(
      "GET",
      "/v1/admin/playback",
      token,
    );
    const mine = data.filter((row) => row.entity_id === film);
    expect(mine).toHaveLength(1);
    await serverRequest("DELETE", "/v1/admin/playback/" + mine[0].id, token);
    await app.waitFor("id:close-player", { state: "gone", timeout: 9000 });
  },
  90000,
);

serverTest(
  "a film closes at once when its library is taken away, without being asked before",
  async () => {
    const { app } = await playFilm();
    const token = await adminToken();
    const { viewer } = await accounts();
    const { data: users } = await serverRequest<Schema["User"][]>("GET", "/v1/admin/users", token);
    const user = users.find((row) => row.username === viewer.username)!;
    const grant = (library_ids: string[]) =>
      serverRequest("PATCH", "/v1/admin/users/" + user.id, token, { library_ids });
    await app.wait(12_000);
    expect(checks(app)).toHaveLength(0);
    try {
      expect((await grant([])).status).toBe(204);
      await app.waitFor("id:close-player", { state: "gone", timeout: 12_000 });
    } finally {
      await grant(user.library_ids);
    }
  },
  90000,
);
