import { expect, open, test } from "nsh/test";
import { network, origin, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

const second = "http://second.test:3070";
const third = "http://away.test:3070";
const wide = { width: 1360, height: 890, platform: "macos" as const };

test("a device signs in to a second server and switches back without signing out", async () => {
  const first = network(serverState());
  type Handler = Extract<(typeof first)[string], (r: never) => unknown>;
  const main = Object.values(first)[0] as Handler;
  const secret = "second-token";
  const seen: string[] = [];
  const other = ((r: Parameters<Handler>[0]) => {
    const authorization = r.headers.authorization ?? r.headers.Authorization ?? "";
    if (authorization) seen.push(authorization);
    if (r.url === second + "/v1/sessions" && r.method === "POST") {
      return { status: 201, body: { token: secret } };
    }
    if (authorization !== "Bearer " + secret) {
      return { status: 401, body: { code: "invalid_session" } };
    }
    const token = signedInStorage["heya.token"];
    return main(
      {
        ...r,
        url: r.url.replace(second, origin),
        headers: { authorization: "Bearer " + token },
      } as never,
    );
  }) as Handler;
  const app = await open("../App.tsx", {
    ...wide,
    network: {
      ...first,
      ...Object.fromEntries(
        Object.keys(first).map((key) => [key.replace(origin, second), other]),
      ),
    },
    storage: {
      ...signedInStorage,
      "heya.servers": JSON.stringify([{ address: third, username: "owner", token: "away" }]),
    },
  });
  await app.press("id:settings");
  await openArea(app, "Server");
  await app.waitFor("id:server-in-use");

  // A server that does not answer changes nothing.
  await app.press("id:switch-" + third);
  await app.waitFor("id:switch-error");
  expect(app.storage()["heya.server"]).toBe(origin);

  await app.press("id:add-server");
  await app.waitFor("id:server-address");
  await app.type("id:server-address", second);
  await app.type("id:server-password", "a long password");
  await app.press("id:sign-in");
  await app.waitUntil(() => app.storage()["heya.server"] === second);
  expect(app.storage()["heya.token"]).toBe(secret);
  await app.waitFor("id:switch-" + origin);
  await app.press("id:switch-" + origin);
  await app.waitUntil(() => app.storage()["heya.server"] === origin);
  expect(app.storage()["heya.token"]).toBe(signedInStorage["heya.token"]);
  await app.waitFor("id:switch-" + second);

  // Each server hears only its own session.
  expect(seen.every((authorization) => authorization === "Bearer " + secret)).toBe(true);
  expect(
    app.requests().some((r) =>
      r.url.startsWith(origin) && JSON.stringify(r.headers).includes(secret)
    ),
  ).toBe(false);
});
