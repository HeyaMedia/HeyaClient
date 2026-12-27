// Playlists that several people have: who takes part, who may change them, and leaving.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const slow = { timeout: 8000 };
const owner = { id: "me", name: "Ann" };
const ben = { id: "ben", name: "Ben", may_change: false };
const song = (id: string, title: string) => ({
  id,
  library_id: "s",
  kind: "track",
  title,
  parent_id: "al",
  children: 0,
});

async function playlist(shared: object | undefined, people: object[] = []) {
  const catalog: Catalog = {
    libraries: [{ id: "s", name: "Music", kind: "music", roots: 1 }],
    items: [
      { id: "ar", library_id: "s", kind: "artist", title: "Nightwish", children: 1 },
      { id: "al", library_id: "s", kind: "album", title: "Once", parent_id: "ar", children: 2 },
      song("t1", "Nemo"),
      song("t2", "Planet Hell"),
    ],
    lists: { p1: ["t1", "t2"] },
    profile: {
      playlists: { p1: { name: "Road trip", tracks: ["t1", "t2"], count: 2, shared } },
    } as never,
  };
  const now = {
    owner: { ...owner, may_change: true },
    mine: (shared as { mine?: boolean })?.mine ?? true,
    people: [...people] as { id: string; may_change: boolean }[],
  };
  const path = origin + "/v1/playlists/p1/people";
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    storage: signedInStorage,
    network: {
      ["GET " + path + "/found*"]: { body: { people: [{ id: "ben", name: "Ben" }] } },
      ["GET " + path]: () => ({ body: now }),
      ["PUT " + path + "/ben"]: (r) => {
        now.people = [{ ...ben, ...JSON.parse(r.body!) }];
        return { body: now };
      },
      ["DELETE " + path + "/ben"]: () => {
        now.people = [];
        return { status: 204 };
      },
      ...browseNetwork(catalog),
    },
  });
  await app.waitFor("id:tab-Music", slow);
  await app.press("id:tab-Music");
  await app.waitFor("text:Road trip", slow);
  await app.press("text:Road trip >> nth=0");
  await app.waitFor("id:playlist-actions", slow);
  return app;
}

test("the owner adds somebody, sets what they may do, and removes them", async () => {
  const app = await playlist(undefined);
  await app.press("id:playlist-actions");
  await app.press("text:Share with people");
  await app.waitFor("id:person-add-ben", slow);
  await app.press("id:person-add-ben");
  await app.waitFor("id:person-remove-ben", slow);
  expect(app.shows("id:person-add-ben")).toBe(false);
  await app.press("id:person-may-ben-listen");
  const sent = () =>
    app.requests().filter((r) => r.method === "PUT" && r.url.endsWith("/people/ben"))
      .map((r) => JSON.parse(r.body!));
  await app.waitUntil(() => sent().length === 2);
  expect(sent()).toEqual([{ may_change: true }, { may_change: false }]);
  await app.press("id:person-remove-ben");
  await app.waitFor("id:person-add-ben", slow);
});

const theirs = { owner, mine: false, people: 2, hidden: 3, added: { t2: "Ben" } };

test("somebody who only listens sees who made it, and can leave but not change it", async () => {
  const app = await playlist({ ...theirs, may_change: false }, [ben]);
  await app.waitFor("text:Planet Hell", slow);
  expect(app.texts()).toContain("Ann");
  expect(app.shows("text:HIDDEN FROM YOU")).toBe(true);
  expect(app.shows("text:Added by Ben")).toBe(true);
  expect(app.shows("label:Remove Nemo from this playlist")).toBe(false);
  await app.press("id:playlist-actions");
  expect(app.shows("text:Rename")).toBe(false);
  expect(app.shows("text:Delete playlist")).toBe(false);
  await app.press("text:People");
  await app.waitFor("id:person-ben", slow);
  expect(app.shows("id:person-remove-ben")).toBe(false);
  expect(app.shows("id:people-find")).toBe(false);
  await app.press("id:people-close");
  await app.press("id:playlist-actions");
  await app.press("text:Leave playlist");
  expect(app.texts().join(" ")).toContain("The others keep it");
});

test("somebody who may change it moves and removes songs, and still cannot delete it", async () => {
  const app = await playlist({ ...theirs, may_change: true }, [{ ...ben, may_change: true }]);
  await app.waitFor("label:Remove Nemo from this playlist", slow);
  await app.press("id:playlist-actions");
  expect(app.shows("text:Rename")).toBe(true);
  expect(app.shows("text:Leave playlist")).toBe(true);
  expect(app.shows("text:Delete playlist")).toBe(false);
  expect(app.shows("text:Sync with ListenBrainz")).toBe(false);
});
