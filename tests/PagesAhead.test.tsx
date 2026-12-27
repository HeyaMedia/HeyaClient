// A page that was open before shows at once, and the front pages load before anybody opens them.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

async function launch(kinds = ["movies"]) {
  const catalog = {
    libraries: kinds.map((kind, n) => ({ id: n ? "l" + n : "l", name: kind, kind, roots: 1 })),
    items: [{ id: "a", kind: "movie", library_id: "l", title: "Alien", year: 1979 }],
  } as unknown as Catalog;
  const network = browseNetwork(catalog);
  const get = network["GET " + origin + "/*"];
  const asked: string[] = [];
  let delay: number | undefined;
  network["GET " + origin + "/*"] = (r) => {
    const url = new URL(r.url);
    if (url.pathname !== "/v1/browse") return get(r);
    asked.push([url.searchParams.get("view"), url.searchParams.get("group")].join(" "));
    return { ...get(r), delay };
  };
  const app = await open("../App.tsx", {
    width: 1360,
    height: 800,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  await app.waitFor("id:tab-Movies");
  return { app, asked, slow: (ms: number) => (delay = ms) };
}

test("the front page of Movies is read before anybody opens it, and only once", async () => {
  const { app, asked } = await launch();
  await app.waitUntil(() => asked.includes("dashboard movies"), { timeout: 8000 });
  await app.wait(300);
  await app.press("id:tab-Movies");
  await app.waitFor("id:side-Library");
  await app.wait(300);
  expect(asked.filter((view) => view === "dashboard movies").length).toBe(1);
  // There is no TV library to read ahead.
  expect(asked).not.toContain("dashboard tv");
});

test("a library that was open before shows its titles while the server is slow", async () => {
  const { app, slow } = await launch();
  await app.press("id:tab-Movies");
  await app.waitFor("id:side-Library");
  await app.press("id:side-Library");
  await app.waitFor("id:result-a");
  slow(4000);
  await app.press("id:tab-Home");
  await app.waitFor("id:result-a", { state: "gone" });
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.waitFor("id:result-a", { timeout: 1000 });
  expect(app.shows("id:result-a")).toBe(true);
});

test("Coming up and the mixes are read ahead only for a library that shows them", async () => {
  const { app } = await launch();
  await app.wait(2500);
  const paths = app.requests().map((r) => new URL(r.url).pathname);
  expect(paths).not.toContain("/v1/upcoming");
  expect(paths).not.toContain("/v1/music/mixes");
});

test("Coming up and the mixes are there before their pages open", async () => {
  const { app } = await launch(["movies", "tv", "music"]);
  const asked = (path: string) =>
    app.requests().filter((r) => new URL(r.url).pathname === path).length;
  await app.waitUntil(() => asked("/v1/upcoming") === 1 && asked("/v1/music/mixes") === 1, {
    timeout: 8000,
  });
  await app.press("id:tab-TV");
  await app.press("id:tab-Music");
  await app.wait(300);
  expect([asked("/v1/upcoming"), asked("/v1/music/mixes")]).toEqual([1, 1]);
});
