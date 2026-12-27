// Credits in Music: people by role, one person's page, and works with their recordings.
import { expect, open, test } from "nsh/test";
import type { Schema } from "../api/client";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const base = { library_id: "records", playable: true };
const named = (role: Schema["MusicRole"], name: string, tracks: number, albums: number) => ({
  key: "name:" + name.toLowerCase(),
  name,
  role,
  tracks,
  albums,
  artist_id: null,
  mbid: null,
});
const everyone = [
  named("composer", "Claude Debussy", 1, 1),
  named("composer", "Maurice Ravel", 3, 2),
  named("composer", "AC/DC", 1, 1),
  named("conductor", "Pierre Boulez", 3, 2),
];
const album = (id: string, title: string, year: number) => ({
  ...base,
  id,
  kind: "album",
  title,
  parent_id: "a1",
  year,
  children: 2,
  release_type: "Album",
});
const track = (id: string, parent: string, number: number, title: string) => ({
  ...base,
  id,
  kind: "track",
  title,
  parent_id: parent,
  number,
  children: 0,
  duration_ms: 200_000,
});
export const catalog: Catalog = {
  libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
  items: [
    { ...base, id: "a1", kind: "artist", title: "Berliner Philharmoniker", children: 2 },
    album("al1", "Ravel & Debussy", 1994),
    track("t1", "al1", 1, "Ma mère l’Oye: Pavane"),
    track("t2", "al1", 2, "Syrinx"),
    album("al2", "Ravel: Orchestral Works", 2004),
    track("t3", "al2", 1, "Ma mère l’Oye: Pavane"),
    track("t4", "al2", 2, "Ma mère l’Oye: Petit Poucet"),
  ] as Catalog["items"],
  people: {
    credits: () => ({
      roles: [{ role: "composer", people: 3 }, { role: "conductor", people: 1 }],
      works: 1,
    }),
    people: (q) => {
      const people = everyone.filter((p) =>
        p.role === q.get("role") && p.name.toLowerCase().includes((q.get("q") ?? "").toLowerCase())
      ).sort((a, b) =>
        q.get("sort") === "tracks" ? b.tracks - a.tracks : a.name.localeCompare(b.name)
      );
      return {
        people,
        total: people.length,
        next: null,
      };
    },
    person: (q) => {
      const found = everyone.filter((p) => p.key === q.get("key"));
      if (!found.length) return undefined;
      const offset = Number(q.get("offset") ?? 0);
      return {
        key: found[0].key,
        name: found[0].name,
        artist_id: null,
        mbid: null,
        roles: found.map(({ role, tracks, albums }) => ({ role, tracks, albums })),
        album_ids: ["al2", "al1"],
        track_ids: offset ? ["t3", "t4"] : ["t1"],
        next: offset ? null : 1,
      };
    },
    works: () => ({
      works: [{
        key: "name:ma mère l’oye",
        title: "Ma mère l’Oye",
        composers: ["Maurice Ravel"],
        recordings: 2,
        movements: 2,
        mbid: null,
      }],
      total: 1,
      next: null,
    }),
    work: () => ({
      key: "name:ma mère l’oye",
      title: "Ma mère l’Oye",
      mbid: null,
      composers: [{ key: "name:maurice ravel", name: "Maurice Ravel" }],
      recordings: [
        {
          album_id: "al2",
          tracks: [{ id: "t3", number: 1, movement: "Pavane" }, {
            id: "t4",
            number: 2,
            movement: "Petit Poucet",
          }],
        },
        { album_id: "al1", tracks: [{ id: "t1", number: 1, movement: "Pavane" }] },
      ],
    }),
  },
};

test("credits browse people by role and works by their recordings", async () => {
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  await app.press("label:Music");
  await app.press("id:side-Credits");
  await app.waitFor("Maurice Ravel");
  expect(app.shows("2 albums  ·  3 songs")).toBe(true);
  // Only the roles the library has.
  expect(app.shows("Conductors")).toBe(true);
  expect(app.shows("Lyricists")).toBe(false);

  await app.press("Conductors");
  await app.waitFor("Pierre Boulez");
  await app.waitUntil(() => !app.shows("Maurice Ravel"));
  await app.press("Composers");
  // A name with a slash still has an address.
  await app.press("id:person-name:ac/dc");
  await app.waitFor("id:music-person");
  await app.waitFor("AC/DC");
  await app.press("label:Back");

  await app.press("id:person-name:maurice ravel");
  await app.waitFor("id:person-play");
  await app.waitFor("Ravel: Orchestral Works");
  expect(app.shows("Ma mère l’Oye: Petit Poucet")).toBe(false);
  expect(app.shows("2 albums  ·  3 songs")).toBe(true);
  await app.press("label:Show more");
  await app.waitFor("Ma mère l’Oye: Petit Poucet");
  await app.press("label:Back");

  await app.press("Works");
  await app.press("id:work-name:ma mère l’oye");
  await app.waitFor("2 recordings in your library");
  expect(app.shows("Movement 2  ·  Petit Poucet")).toBe(true);
  await app.press("id:work-composer-name:maurice ravel");
  await app.waitFor("id:music-person");
});
