// A television that the app reports to a real server. Nothing answers at its address.
import { expect } from "nsh/test";
import type { Schema } from "../../api/client";
import {
  accounts,
  openSockets,
  seededItem,
  serverApp,
  serverFixture,
  serverRequest,
  serverTarget,
  serverTest,
} from "../support/server";

const slow = { timeout: 15_000 };

serverTest(
  "a film goes to a television through the server, which says that it cannot be reached",
  async () => {
    await openSockets();
    const app = await serverApp(
      serverTarget() === "macos" ? "./tests/support/MutedApp.tsx" : "./App.tsx",
      { platform: "web" },
    );
    // Another app of the account has found the device.
    const { viewer } = await accounts();
    const { data: other } = await serverRequest<{ token: string }>(
      "POST",
      "/v1/sessions",
      undefined,
      {
        ...viewer,
        client_name: "Casting tests",
      },
    );
    const device = { kind: "cast", key: "den", name: "Den", model: "A television" };
    const address = serverFixture("receiver");
    const port = address === "127.0.0.1" ? 9 : 8009;
    const told = await serverRequest("PUT", "/v1/players/nearby", other.token, {
      server: "http://127.0.0.1",
      devices: [{ ...device, address, port, video: true }],
    });
    expect(told.status).toBe(204);
    const players = async () =>
      (await serverRequest<Schema["Players"]>("GET", "/v1/players", other.token)).data.players;
    const den = (await players()).find((player) => player.name === "Den")!;
    expect([den.kind, den.video]).toEqual(["cast", true]);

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
    await app.waitFor("id:film-party-button", slow);
    await app.press("id:film-party-button");
    await app.waitFor("id:device-" + den.id, slow);
    await app.press("id:device-" + den.id);
    const commands = () =>
      app.requests().filter((r) => r.url.endsWith("/v1/players/" + den.id + "/commands"));
    await app.waitUntil(() => commands().length === 1, slow);
    expect(JSON.parse(String(commands()[0].body))).toMatchObject({ command: "open", item: film });
    let state: string | null | undefined;
    for (let left = 60; left && state !== "unreachable"; left--) {
      await app.wait(500);
      state = (await players()).find((player) => player.id === den.id)?.state;
    }
    expect(state).toBe("unreachable");
    // The film stays here, because it did not start there.
    expect(app.shows("id:close-player")).toBe(true);
  },
  90000,
);
