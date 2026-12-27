import { expect, open, test } from "nsh/test";
import { origin, signedInStorage, testToken } from "../fixtures/server";
import { browseNetwork } from "../fixtures/browse";

const desktop = { width: 1380, height: 900, platform: "macos" as const };
test("first launch asks for the server", async () => {
  const app = await open("../App.tsx", { ...desktop, network: {} });
  await app.waitFor("id:server-address");
  expect(app.shows("id:tab-Movies")).toBe(false);
  await app.press("id:use-local");
  expect(app.value("id:server-address")).toBe("http://127.0.0.1:3070");
  expect(app.requests()).toEqual([]);
});

test("a server without accounts offers to create its administrator with the code", async () => {
  const signed = browseNetwork({ libraries: [], items: [] });
  const accounts: unknown[] = [];
  const app = await open("../App.tsx", {
    ...desktop,
    storage: { "heya.server": origin },
    network: {
      ["GET " + origin + "/v1/setup"]: () =>
        accounts.length ? { status: 404, body: { code: "not_found" } } : { body: { needed: true } },
      ["POST " + origin + "/v1/setup"]: ({ body }: { body?: unknown }) => {
        const account = JSON.parse(String(body)) as { code: string };
        if (account.code !== "ABCD-EFGH") return { status: 403, body: { code: "wrong_code" } };
        accounts.push(account);
        return { status: 201 };
      },
      ["POST " + origin + "/v1/sessions"]: { status: 201, body: { token: testToken } },
      ...signed,
    },
  });
  await app.waitFor("id:setup-code");
  expect(app.texts()).toContain("Create the administrator");
  expect(app.shows("id:setup-online")).toBe(true);
  await app.type("id:setup-code", "nope");
  await app.type("id:server-username", "owner");
  await app.type("id:server-password", "a good password");
  await app.press("id:sign-in");
  expect(app.texts()).toContain("The two passwords differ.");
  await app.type("id:setup-password-again", "a good password");
  await app.press("id:sign-in");
  await app.waitFor("text:The code is not right. Copy the newest one from the server log.");
  await app.clear("id:setup-code");
  await app.type("id:setup-code", "ABCD-EFGH");
  await app.press("id:sign-in");
  await app.waitUntil(() => app.storage()["heya.token"] === testToken);
  expect(accounts).toEqual([
    { code: "ABCD-EFGH", username: "owner", password: "a good password" },
  ]);
});

test("a server outage keeps the account and says that the server does not answer", async () => {
  const app = await open("../App.tsx", {
    ...desktop,
    storage: signedInStorage,
    network: { ["GET " + origin + "/*"]: { error: "offline" } },
  });
  await app.waitFor("id:tab-Music");
  await app.press("id:tab-Music");
  await app.waitUntil(() => app.texts().some((t) => t.includes("does not answer")));
  expect(app.shows("id:album-play")).toBe(false);
  expect(app.storage()["heya.token"]).toBe(testToken);
  await app.press("id:profile");
  expect(app.texts()).toContain("owner");
  expect(app.requests().every((r) => r.url.startsWith(origin + "/v1/"))).toBe(true);
});

test("an empty account gets a usable Home screen without sample rows", async () => {
  const app = await open("../App.tsx", {
    ...desktop,
    storage: signedInStorage,
    network: browseNetwork({ libraries: [], items: [] }),
  });
  const homes = () =>
    app.requests().filter((r) => /\/v1\/browse\?.*part=outline/.test(r.url)).length;
  await app.waitUntil(() => app.texts().includes("No shared libraries"));
  expect(app.shows("id:hero-play")).toBe(false);
  await app.press("Refresh");
  await app.waitUntil(() => homes() === 2);
  expect(app.shows("id:tab-Movies")).toBe(true);
});
