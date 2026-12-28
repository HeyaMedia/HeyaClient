// Asking for a title that the library lacks, from the page of an actor.
import { expect, open, test } from "nsh/test";
import type { Schema } from "../api/client";
import type { Requests } from "../api/requests";
import { browseNetwork } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const mira = "00000000-0000-4000-8000-000000000009";
const outside = { id: 7, kind: "movie" as const, tmdb_id: 42, title: "Far Harbor" };

async function person(state: Requests["state"], allowed: boolean, search = false) {
  const answer: Requests = { state, allowed, requests: [] };
  const asked: unknown[] = [];
  const searched: string[] = [];
  const network = browseNetwork({
    libraries: [{ id: "films", name: "Films", kind: "movies", roots: 1 }],
    items: [{
      id: "a",
      title: "Harbor",
      year: 2010,
      kind: "movie",
      library_id: "films",
      children: 0,
      playable: true,
      details: { cast: [{ person: mira, name: "Mira Holt", character: "Ada" }] },
    }],
  }, (r) => {
    const path = new URL(r.url).pathname;
    if (path === "/v1/requests/search") {
      searched.push(new URL(r.url).searchParams.get("q") ?? "");
      return {
        body: {
          titles: [
            { kind: "series", record: "r1", title: "Night Ferry", released: "2021" },
            { kind: "album", release_group: "g1", title: "Night Ferry", artist: "Mira Holt" },
          ],
        },
      };
    }
    if (path === "/v1/requests") {
      if (r.method !== "POST") return { body: answer };
      const wanted = typeof r.body === "string" ? JSON.parse(r.body) : r.body;
      asked.push(wanted);
      const wish = {
        ...outside,
        id: asked.length,
        ...(wanted.record && { title: "Night Ferry", record: wanted.record, tmdb_id: undefined }),
        ...(wanted.release_group &&
          { title: "Night Ferry", release_group: wanted.release_group, tmdb_id: undefined }),
        kind: wanted.kind,
        seasons: [],
        state: "asked" as const,
        asked_at: "2026-12-28",
      };
      answer.requests = [...answer.requests, wish];
      return { body: wish };
    }
    if (path !== "/v1/people/" + mira) return undefined;
    const body: Partial<Schema["Person"]> = {
      state: "ready",
      name: "Mira Holt",
      photos: [],
      also_known_as: [],
      links: [],
      known_for: [
        { title: "Far Harbor", year: 2020, kind: "movie", role: "cast", tmdb_id: 42 },
      ] as Schema["Person"]["known_for"],
    };
    return { body };
  });
  network["GET " + origin + "/v1/people/" + mira + "/photos/*"] = () => ({ status: 404 });
  const app = await open("../App.tsx", {
    width: 1360,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  if (search) return { app, asked, searched };
  await app.press("id:tab-Movies");
  await app.waitFor("text:Harbor");
  await app.press("text:Harbor");
  await app.waitFor("text:Mira Holt");
  await app.press("text:Mira Holt");
  await app.waitFor("id:known-42");
  return { app, asked, searched };
}

test("a title outside the library can be requested once", async () => {
  const { app, asked } = await person("ready", true);
  await app.waitFor("id:request-movie-42");
  await app.press("id:request-movie-42");
  await app.waitFor("id:request-state-movie-42");
  expect(asked).toEqual([{ kind: "movie", tmdb_id: 42 }]);
  expect(app.texts()).toContain("Requested");
});

test("without HeyArr no button shows", async () => {
  const { app } = await person("not_connected", true);
  expect(app.texts()).not.toContain("Request");
});

test("without the right no button shows", async () => {
  const { app } = await person("ready", false);
  expect(app.texts()).not.toContain("Request");
});

test("a search looks outside the library only after a press", async () => {
  const { app, asked, searched } = await person("ready", true, true);
  await app.press("id:search");
  await app.waitFor("id:query");
  await app.type("id:query", "ferry");
  await app.waitFor("id:outside-look");
  expect(searched).toEqual([]);
  await app.press("id:outside-look");
  await app.waitFor("id:request-series-r1");
  expect(searched).toEqual(["ferry"]);
  await app.press("id:request-series-r1");
  await app.waitFor("id:request-state-series-r1");
  expect(asked).toEqual([{ kind: "series", record: "r1" }]);
  // An album of the same name is a title of its own.
  await app.press("id:request-album-g1");
  await app.waitFor("id:request-state-album-g1");
  expect(asked[1]).toEqual({ kind: "album", release_group: "g1" });
});
