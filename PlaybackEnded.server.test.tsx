// The server tells the app that plays when its playback ended.
import { expect } from "nsh/test";
import type { Schema } from "./api/client";
import type { App } from "./testing/progress";
import {
  accounts,
  openSockets,
  seededItem,
  serverApp,
  serverRequest,
  serverTarget,
  serverTest,
} from "./testing/server";

const slow = { timeout: 15_000 };
const checks = (app: App) =>
  app.requests().filter((r) =>
    r.method === "GET" && /^\/v1\/playback\/[^/]+$/.test(new URL(r.url).pathname)
  );

serverTest(
  "a film that an administrator stops closes at once, without asking all the time",
  async () => {
    await openSockets();
    const app = await serverApp(
      serverTarget() === "macos" ? "./testing/MutedApp.tsx" : "./App.tsx",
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

    // A server that did not tell would be asked by now.
    await app.wait(13_000);
    expect(checks(app)).toHaveLength(0);
    expect(app.shows("id:close-player")).toBe(true);

    const { admin } = await accounts();
    const { data: session } = await serverRequest<{ token: string }>(
      "POST",
      "/v1/sessions",
      undefined,
      { ...admin, client_name: "Playback tests" },
    );
    const { data } = await serverRequest<Schema["Playback"][]>(
      "GET",
      "/v1/admin/playback",
      session.token,
    );
    const mine = data.filter((row) => row.entity_id === film);
    expect(mine).toHaveLength(1);
    await serverRequest("DELETE", "/v1/admin/playback/" + mine[0].id, session.token);
    await app.waitFor("id:close-player", { state: "gone", timeout: 9000 });
  },
  90000,
);
