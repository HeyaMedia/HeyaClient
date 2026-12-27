// Series of albums in Music: the list, and one series with its years and missing volumes.
import { expect, open, test } from "nsh/test";
import { type CollectionEntry, type MusicCollectionPage } from "../api/musicCollections";
import { browseAnswer, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const volume = (n: number, year: number | null): CollectionEntry => ({
  position: n,
  label: "Vol. " + n,
  title: "Night Drive " + n,
  year,
  album_id: year ? "drive-" + n : null,
  artist_id: year ? "various" : null,
  artist: year ? "Various Artists" : null,
  songs: year ? 20 + n : null,
  known_as: null,
  editions: [],
});
const series: MusicCollectionPage = {
  id: "drive",
  title: "Night Drive",
  artist: null,
  owned: 5,
  total: 6,
  songs: 110,
  duration_ms: 6 * 3_600_000,
  first_year: 1999,
  last_year: 2003,
  covers: ["drive-1", "drive-2", "drive-4", "drive-5"],
  shelves: [
    {
      kind: "main",
      title: null,
      entries: [
        volume(1, 1999),
        volume(2, 1999),
        volume(3, null),
        volume(4, 2001),
        volume(5, 2003),
      ],
    },
    {
      kind: "special",
      title: null,
      entries: [{ ...volume(9, 2002), position: null, label: null, title: "Night Drive Best Of" }],
    },
  ],
};
const other: MusicCollectionPage = {
  ...series,
  id: "ambient",
  title: "Ambient Rooms",
  owned: 3,
  total: null,
  shelves: [],
};

async function launch(collections?: MusicCollectionPage[]) {
  const catalog = {
    libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
    items: [],
    collections: collections ?? [series, other],
    queues: { "collection:series": [], "collection:radio": [], "collection:trip": [] },
  } as unknown as Catalog;
  const seeds: unknown[] = [];
  const answer = (r: { method: string; url: string; body?: string | null }) => {
    if (new URL(r.url).pathname === "/v1/music/mix") seeds.push(JSON.parse(r.body!).seed);
    return browseAnswer(catalog, r as never) ?? { status: 404, body: {} };
  };
  const app = await open("../App.tsx", {
    width: 1300,
    height: 1100,
    platform: "macos",
    storage: { ...signedInStorage, "heya.sidebar.closed": '{"Library":false}' },
    network: { ["GET " + origin + "/*"]: answer, ["POST " + origin + "/*"]: answer },
  });
  await app.waitFor("id:tab-Music");
  await app.press("id:tab-Music");
  await app.press("id:side-Collections");
  return { app, seeds };
}

test("Collections lists the series, and finds and sorts them", async () => {
  const { app } = await launch();
  await app.waitFor("id:collection-drive");
  expect(app.accessibility("id:collection-drive")?.name).toBe(
    "Night Drive, 1999–2003, 5 of 6 albums",
  );
  // Without a known total only the albums here count.
  expect(app.accessibility("id:collection-ambient")?.name).toBe(
    "Ambient Rooms, 1999–2003, 3 albums",
  );
  await app.type("id:collections-search", "ambient");
  await app.waitUntil(() => !app.shows("id:collection-drive"));
  expect(app.shows("id:collection-ambient")).toBe(true);
});

test("a series shows its volumes in order, with the missing one in its place", async () => {
  const { app } = await launch();
  await app.press("id:collection-drive");
  await app.waitFor("id:album-drive-5");
  const texts = app.texts().map((text) => text.replaceAll("\u00a0", " "));
  expect(texts).toContain("1999–2003  ·  5 of 6 albums  ·  110 songs  ·  6 hr");
  const order = app.texts().filter((text) => /^VOL\. \d$|^Vol\. \d$/.test(text));
  expect(order).toEqual(["VOL. 1", "VOL. 2", "Vol. 3", "VOL. 4", "VOL. 5"]);
  expect(app.texts()).toContain("Not in your library");
  expect(app.texts()).toContain("BEST OF AND SPECIAL EDITIONS");
  // Every album has the same artist, so its name would say nothing.
  expect(texts).toContain("1999  ·  21 songs");
});

test("chosen years narrow the covers and what the buttons play", async () => {
  const { app, seeds } = await launch();
  await app.press("id:collection-drive");
  await app.waitFor("id:year-2001");
  await app.press("id:collection-play");
  await app.waitUntil(() => seeds.length === 1);
  expect(seeds[0]).toEqual({ kind: "collection", id: "drive", order: "series" });

  await app.press("id:year-2003");
  await app.press("id:year-2001");
  await app.waitUntil(() => !app.shows("id:album-drive-1"));
  expect(app.shows("id:album-drive-4")).toBe(true);
  expect(app.shows("id:album-drive-9")).toBe(true);
  await app.press("id:collection-radio");
  await app.waitUntil(() => seeds.length === 2);
  await app.press("id:collection-trip");
  await app.waitUntil(() => seeds.length === 3);
  const years = { kind: "collection", id: "drive", from_year: 2001, to_year: 2003 };
  expect(seeds.slice(1)).toEqual([{ ...years, order: "radio" }, { ...years, order: "trip" }]);

  await app.press("id:collection-all-years");
  await app.waitFor("id:album-drive-1");
});

test("a series of special editions alone has its years and covers too", async () => {
  const [best] = series.shelves[1]!.entries;
  const special = {
    ...series.shelves[1]!,
    entries: [best!, { ...best!, album_id: "drive-10", title: "Night Drive Classics", year: 2005 }],
  };
  const { app } = await launch([{ ...series, owned: 2, total: null, shelves: [special] }]);
  await app.press("id:collection-drive");
  await app.waitFor("id:album-drive-9");
  expect(app.shows("id:year-2002")).toBe(true);
  expect(app.shows("id:year-2005")).toBe(true);
});

test("a library without a series says so", async () => {
  const { app } = await launch([]);
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("No collections yet.")));
});
