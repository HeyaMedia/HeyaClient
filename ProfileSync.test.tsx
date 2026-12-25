import { type ClockOptions, expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { origin, signedInStorage } from "./fixtures/server";
import { mode } from "./api/client";
import {
  isLovedAlbum,
  isLovedArtist,
  lovedAlbums,
  lovedArtists,
  toggleLovedAlbum,
  toggleLovedArtist,
} from "./store";
import { choose } from "./testing/menu";

test("loved albums and artists keep separate local state and roll back failed writes", async () => {
  const previous = { mode: mode(), albums: lovedAlbums(), artists: lovedArtists() };
  try {
    mode.set("fixtures");
    lovedAlbums.set([]);
    lovedArtists.set([]);
    const first = toggleLovedAlbum("album-one");
    expect(isLovedAlbum("album-one")).toBe(true);
    expect(isLovedArtist("album-one")).toBe(false);
    expect(await first).toBe(null);
    expect(await toggleLovedAlbum("album-two")).toBe(null);
    expect(lovedAlbums()).toEqual(["album-two", "album-one"]);
    expect(await toggleLovedArtist("artist-one")).toBe(null);
    expect(await toggleLovedAlbum("album-one")).toBe(null);
    expect(lovedAlbums()).toEqual(["album-two"]);
    expect(lovedArtists()).toEqual(["artist-one"]);

    // With no session, the server operation fails after the optimistic display.
    mode.set("server");
    const removal = toggleLovedArtist("artist-one");
    expect(isLovedArtist("artist-one")).toBe(false);
    expect((await removal)?.text).toContain("Could not update Loved artists.");
    expect(isLovedArtist("artist-one")).toBe(true);
  } finally {
    mode.set(previous.mode);
    lovedAlbums.set(previous.albums);
    lovedArtists.set(previous.artists);
  }
});

function catalog(): Catalog {
  return {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [
      {
        id: "movie1",
        kind: "movie",
        title: "User movie",
        library_id: "l",
        children: 0,
        artwork: { backdrop: "/art/one.jpg" },
        playable: true,
      },
    ],
  };
}

test("a delayed profile poll cannot replace the full read after a grant change", async () => {
  const shared: Catalog = {
    libraries: [
      { id: "records", name: "Records", kind: "music", roots: 1 },
      { id: "shelf", name: "Shelf", kind: "books", roots: 1 },
    ],
    items: [{ id: "song", kind: "track", title: "A song", library_id: "records", children: 0 }],
    profile: { loved: { song: true }, playlists: { mix: { name: "Grant mix", tracks: ["song"] } } },
  };
  const network = browseNetwork(shared);
  const get = network["GET " + origin + "/*"];
  const revision = () => ({ content: "0", grants: String(shared.libraries.length) });
  let delayPoll = false;
  let pendingPoll = false;
  const reads: number[] = [];
  network["GET " + origin + "/*"] = (r) => {
    const url = new URL(r.url);
    if (url.pathname === "/v1/browse/revision") return { body: revision() };
    const answer = get(r);
    if (url.pathname === "/v1/browse" && url.searchParams.get("view") === "home") {
      return { ...answer, body: { ...(answer.body as object), revision: revision() } };
    }
    if (url.pathname === "/v1/profile/changes") {
      // Every check now reads a full snapshot. Record which grant set it saw.
      reads.push(shared.libraries.length);
      if (delayPoll) {
        delayPoll = false;
        pendingPoll = true;
        return {
          delay: 8000,
          body: {
            cursor: "delayed",
            sections: {
              playlists: {
                revision: "1",
                entries: { mix: { name: "Obsolete mix", tracks: [], count: 0 } },
                next: null,
              },
            },
          },
        };
      }
    }
    return answer;
  };
  const app = await open("./App.tsx", {
    width: 1400,
    height: 920,
    storage: signedInStorage,
    network,
    platform: "macos",
    clock: {},
  });
  await app.waitFor("id:tab-Music");
  await app.press("id:tab-Music");
  await app.waitFor("text:Grant mix");
  await app.waitFor("text:1 song");

  await app.clock!.runFor(24000);
  delayPoll = true;
  await app.wake();
  await app.waitUntil(() => pendingPoll);
  // The catalog sees the new grants at 30 seconds, before the old poll answers.
  shared.libraries.pop();
  await app.clock!.runFor(6000);
  await app.waitUntil(() =>
    app.requests().filter((r) => r.url === origin + "/v1/browse?view=home&part=outline").length > 1
  );
  await app.waitUntil(() => reads.includes(1));
  expect(reads.at(-2)).toBe(2);
  expect(reads.at(-1)).toBe(1);
  await app.clock!.runFor(10000);
  expect(reads.at(-1)).toBe(1);

  await app.press("id:tab-Music");
  await app.waitFor("text:Grant mix");
  await app.waitFor("text:1 song");
  expect(app.texts()).not.toContain("Obsolete mix");
  app.dispose();
});

test("a check asks only for what is new, and reads everything now and then", async () => {
  const shared = catalog();
  shared.profile = { playlists: { mix: { name: "First name", tracks: [] } } };
  const network = browseNetwork(shared);
  const get = network["GET " + origin + "/*"];
  const asked: (string | null)[] = [];
  const empty: boolean[] = [];
  network["GET " + origin + "/*"] = (r) => {
    const url = new URL(r.url);
    const answer = get(r);
    if (url.pathname !== "/v1/profile/changes") return answer;
    asked.push(url.searchParams.get("since"));
    empty.push(!Object.keys((answer.body as { sections: object }).sections).length);
    return answer;
  };
  const app = await open("./App.tsx", {
    width: 1400,
    height: 920,
    storage: signedInStorage,
    network,
    platform: "macos",
    clock: {},
  });
  await app.waitFor("id:tab-Music");
  await app.press("id:tab-Music");
  await app.waitFor("text:First name");
  await app.clock!.runFor(11_000);
  await app.waitUntil(() => asked.length >= 2);
  expect(asked[0]).toBe(null);
  expect(asked[1]).toMatch(/^state-/);
  expect(empty.slice(0, 2)).toEqual([false, true]);
  // An empty answer keeps what is on screen.
  expect(app.shows("text:First name")).toBe(true);

  shared.profile = { playlists: { mix: { name: "Second name", tracks: [] } } };
  shared.profileRevisions = { playlists: 5 };
  await app.clock!.runFor(11_000);
  await app.waitFor("text:Second name");

  const before = asked.length;
  await app.clock!.runFor(130_000);
  await app.waitUntil(() => asked.slice(before).includes(null));
  expect(asked.slice(before).filter((s) => s === null).length).toBeLessThan(3);
  app.dispose();
}, 40000);

const device = (c: Catalog, clock?: ClockOptions) =>
  open("./App.tsx", {
    width: 1400,
    height: 920,
    storage: signedInStorage,
    network: browseNetwork(c),
    clock,
    platform: "macos",
  });

test("saved titles and preferences follow an account to a fresh client", async () => {
  const shared = catalog();
  const first = await device(shared);
  await first.waitFor("id:add-to-list");
  await first.press("id:add-to-list");
  await choose(first, "My list");
  await first.waitUntil(() => shared.saved?.includes("movie1") ?? false);
  await first.press("id:settings");
  await first.press("id:side-Appearance");
  await first.press("id:Ambient artwork");
  await first.waitUntil(() => shared.profile?.preferences?.ambient === false);
  const second = await device(shared);
  await second.waitFor("id:add-to-list");
  await second.waitUntil(() =>
    !!second.accessibility("id:add-to-list")?.name.endsWith("is in My list")
  );
  await second.press("id:settings");
  await second.press("id:side-Appearance");
  expect(second.accessibility("id:Ambient artwork")?.selected).toBe(false);
  expect(second.requests().some((r) => r.method === "PATCH")).toBe(false);
  const other = await device(catalog());
  await other.waitFor("id:add-to-list");
  expect(other.accessibility("id:add-to-list")?.name).toMatch(/^Add /);
  await other.press("id:settings");
  await other.press("id:side-Appearance");
  expect(other.accessibility("id:Ambient artwork")?.selected).toBe(true);
});

const settings = async (server: Catalog, clock?: ClockOptions) => {
  const app = await device(server, clock);
  await app.waitFor("id:settings");
  await app.press("id:settings");
  await app.press("id:side-Appearance");
  await app.waitFor("id:Compact grid");
  return app;
};

test("a stale edit retries only the local keys and preserves the other device's choices", async () => {
  const shared = catalog();
  const app = await settings(shared);
  shared.profile = { preferences: { ambient: false, accent: "blue" } };
  shared.profileRevisions = { preferences: 1 };
  await app.press("id:Compact grid");
  await app.waitUntil(() => shared.profile?.preferences?.compactGrid === true);
  expect(shared.profile.preferences).toEqual({ ambient: false, accent: "blue", compactGrid: true });
  const edits = app.requests()
    .filter((r) => r.method === "PATCH" && r.url.endsWith("/profile/preferences"))
    .map((r) => JSON.parse(r.body ?? "{}"));
  expect(edits).toEqual([
    { revision: "0", set: { compactGrid: true }, remove: [] },
    { revision: "1", set: { compactGrid: true }, remove: [] },
  ]);
  expect(app.accessibility("id:Ambient artwork")?.selected).toBe(false);
  expect(app.accessibility("id:Compact grid")?.selected).toBe(true);
  app.dispose();
});

test("a title saved after an unrelated account change is sent again", async () => {
  const shared = catalog();
  const app = await device(shared);
  await app.waitFor("id:add-to-list");
  shared.profileRevisions = { saved: 1 };
  await app.press("id:add-to-list");
  await choose(app, "My list");
  await app.waitUntil(() => shared.saved?.includes("movie1") ?? false);
  const edits = app.requests()
    .filter((r) => r.method === "PATCH" && r.url.endsWith("/profile/saved"))
    .map((r) => JSON.parse(r.body ?? "{}").revision);
  expect(edits).toEqual(["0", "1"]);
  expect(app.accessibility("id:add-to-list")?.name).toMatch(/is in My list$/);
  app.dispose();
});

test("a second conflict keeps the draft and waits for another user edit", async () => {
  const shared = catalog();
  let attempts = 0;
  const network = browseNetwork(shared);
  const patch = network["PATCH " + origin + "/*"];
  network["PATCH " + origin + "/*"] = (r) => {
    if (r.url.endsWith("/profile/preferences") && ++attempts <= 2) {
      shared.profileRevisions = { preferences: attempts };
      shared.profile = { preferences: { ambient: false } };
    }
    return patch(r);
  };
  const app = await open("./App.tsx", {
    width: 1400,
    height: 920,
    storage: signedInStorage,
    network,
    platform: "macos",
    clock: {},
  });
  await app.waitFor("id:settings");
  await app.press("id:settings");
  await app.press("id:side-Appearance");
  await app.press("id:Compact grid");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Could not save your settings")));
  await app.clock!.runFor(5500);
  expect(attempts).toBe(2);
  expect(app.accessibility("id:Compact grid")?.selected).toBe(true);
  await app.press("id:Ambient artwork");
  await app.waitUntil(() => shared.profile?.preferences?.ambient === true);
  expect(shared.profile?.preferences?.compactGrid).toBe(true);
  expect(attempts).toBe(3);
  app.dispose();
});

test("settings outlast a server restart, and a refused one does not hold back the others", async () => {
  const shared = catalog();
  let away = true;
  let attempts = 0;
  const network = browseNetwork(shared);
  const patch = network["PATCH " + origin + "/*"];
  network["PATCH " + origin + "/*"] = (r) => {
    if (r.url.endsWith("/profile/preferences")) {
      attempts++;
      if (away) return { status: 503, body: { code: "unavailable" } };
      if (r.body!.includes('"ambient"')) return { status: 400, body: { code: "invalid" } };
    }
    return patch(r);
  };
  const app = await open("./App.tsx", {
    width: 1400,
    height: 920,
    storage: signedInStorage,
    network,
    platform: "macos",
    clock: {},
  });
  // Second by second, so that each answer arrives before the next timer.
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) await app.clock!.runFor(1000);
  };
  const says = (text: string) => app.texts().some((t) => t.includes(text));
  await app.waitFor("id:settings");
  await app.press("id:settings");
  await app.press("id:side-Appearance");
  await app.press("id:Compact grid");
  await app.clock!.runFor(1000);
  await app.waitUntil(() => attempts > 0);
  await pass(20);
  expect(attempts).toBeGreaterThan(3);
  expect(says("Could not save")).toBe(false);
  await pass(80);
  expect(says("Heya keeps trying")).toBe(true);
  // Back again: the change arrives by itself, and the message goes.
  away = false;
  await app.press("id:Ambient artwork");
  await pass(40);
  await app.waitUntil(() => shared.profile?.preferences?.compactGrid === true);
  await app.waitUntil(() => says("The others are saved"));
  expect(says("Heya keeps trying")).toBe(false);
  expect(shared.profile?.preferences?.ambient).toBe(undefined);
  app.dispose();
});
