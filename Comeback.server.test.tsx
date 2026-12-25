// Pages that somebody opens while the server is away, and the server's return.
import { expect } from "nsh/test";
import { serverApp, serverTest, setAway } from "./testing/server";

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
