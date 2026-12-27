// Pages that somebody opens while the server is away, and the server's return.
import { expect } from "nsh/test";
import { openSockets, serverApp, serverRequest, serverTest, setAway } from "../support/server";
import { openArea } from "../support/settings";

const pages: [string, string[]][] = [
  ["All songs", ["id:tab-Music", "id:side-Songs"]],
  ["Movies", ["id:tab-Movies", "id:side-Library"]],
  ["Coming up", ["id:tab-TV", "id:side-Coming up"]],
  ["Podcasts", ["id:tab-Podcasts"]],
  ["Radio", ["id:tab-Radio"]],
  ["Search", ["id:search"]],
];

serverTest("a page that failed while the server was away loads by itself", async () => {
  const app = await serverApp();
  // The library has to be there once before the server goes away.
  await app.waitFor("id:home-hero", { timeout: 15000 });
  const failed = () => app.texts().some((t) => /does not answer/.test(t));
  for (const [name, presses] of pages) {
    await setAway(true);
    for (const press of presses) await app.press(press);
    if (name === "Search") await app.type("id:query", "blade");
    await app.waitUntil(failed, { timeout: 10000 });
    expect(app.texts()).not.toContain("LOADING…");
    await setAway(false);
    await app.waitUntil(() => !failed(), { timeout: 12000 });
  }
}, 120000);

serverTest("a cut connection hides no change, and the return asks for little", async () => {
  await openSockets();
  const app = await serverApp("./App.tsx", { account: "admin" });
  const token = app.storage()["heya.token"];
  const add = async (username: string) => {
    const { status } = await serverRequest("POST", "/v1/admin/users", token, {
      username,
      password: "a long enough password",
    });
    expect(status).toBe(201);
  };
  const slow = { timeout: 20000 };
  const asked = () => app.requests().filter((r) => !/artwork|previews/.test(r.url)).length;
  await app.waitFor("id:settings", slow);
  await app.press("id:settings");
  // Libraries stays behind as a kept answer. Accounts is on the screen when the line breaks.
  await openArea(app, "Libraries");
  await app.waitFor("text:Cinema", slow);
  await openArea(app, "Accounts");
  await app.waitFor("id:user-table", slow);
  await add("before-the-cut");
  await app.waitFor("text:before-the-cut", slow);

  await setAway(true);
  await app.wait(3000);
  await add("while-away");
  const { data: libraries } = await serverRequest<{ id: string; name: string }[]>(
    "GET",
    "/v1/admin/libraries",
    token,
  );
  const cinema = libraries.find((library) => library.name === "Cinema")!;
  const renamed = await serverRequest("PATCH", "/v1/admin/libraries/" + cinema.id, token, {
    name: "Cinema after the cut",
  });
  expect(renamed.status).toBe(204);
  await app.wait(3000);
  expect(app.shows("text:while-away")).toBe(false);

  const before = asked();
  await setAway(false);
  await app.waitFor("text:while-away", { timeout: 30000 });
  await app.wait(4000);
  console.log("COMEBACK requests", asked() - before);
  expect(asked() - before).toBeLessThan(40);
  await openArea(app, "Libraries");
  await app.waitFor("text:Cinema after the cut", slow);
  // Then it is quiet again.
  await app.wait(3000);
  const quiet = asked();
  await app.wait(8000);
  expect(asked() - quiet).toBeLessThan(6);
}, 120000);
