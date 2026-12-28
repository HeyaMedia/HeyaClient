// The large pictures of an artist's page, and that a page without them stays as it was.
import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const story = "Mira Vale wrote her first songs on the night ferry. ".repeat(12);
const art = (id: string) => "http://pictures.test/" + id;
const wiki = {
  name: "Wikipedia",
  url: "https://en.wikipedia.org/wiki/Mira_Vale",
  license: "CC BY-SA 4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
};
const items = (extra: Partial<ServerItem>): ServerItem[] => [
  {
    id: "a1",
    library_id: "records",
    kind: "artist",
    title: "Mira Vale",
    overview: story,
    children: 1,
    ...extra,
  },
  { id: "al1", library_id: "records", kind: "album", title: "Tides", parent_id: "a1", children: 1 },
  {
    id: "t1",
    library_id: "records",
    kind: "track",
    title: "Night Ferry",
    parent_id: "al1",
    number: 1,
    children: 0,
  },
];
async function artist(extra: Partial<ServerItem>, storage = {}) {
  const app = await open("../App.tsx", {
    width: 1360,
    height: 860,
    platform: "macos",
    clock: {},
    storage: { ...signedInStorage, ...storage },
    network: browseNetwork(
      {
        libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
        items: items(extra),
      },
      (r) =>
        r.url.endsWith("/backdrops")
          ? { body: { pictures: [art("one"), art("two")] } }
          : r.url.endsWith("/v1/music/query")
          ? { body: { ids: [], reason: "", approximate: false } }
          : r.url.includes("/biography?language=en")
          ? { body: { state: "ready", text: "She sings.", language: "en", source: wiki } }
          : undefined,
    ),
  });
  await app.press("text:Music");
  await app.press("text:Artists >> nth=0");
  await app.press("text:Mira Vale >> nth=0");
  await app.waitFor("id:artist-name");
  return app;
}

test("an artist shows a logo, a figure, moods and their source, and backgrounds change", async () => {
  const app = await artist(
    {
      artwork: { backdrop: art("one"), logo: art("logo"), cutout: art("figure") },
      details: { moods: ["Dreamy"] },
      artwork_sources: { cutout: { name: "TheAudioDB", url: "https://www.theaudiodb.com/" } },
      overview_source: { name: "TheAudioDB", url: "https://www.theaudiodb.com/" },
    } as Partial<ServerItem>,
  );
  expect(app.accessibility("id:artist-name")?.label).toBe("Mira Vale");
  await app.waitFor("id:artist-logo");
  await app.waitFor("id:artist-figure");
  await app.waitFor("text:Pictures and text: TheAudioDB");
  await app.press("id:biography-more");
  await app.waitFor("text:Show less");
  // A mood asks for songs that sound like it.
  await app.press("id:mood-Dreamy");
  const asked = () => app.requests().find((r) => r.url.endsWith("/v1/music/query"));
  await app.waitUntil(() => !!asked());
  expect(JSON.parse(asked()!.body!)).toEqual({ text: "Dreamy" });
  // The next background comes by itself, and its layer covers the one before it.
  expect(app.count("id:backdrop-sharp")).toBe(1);
  await app.clock!.runFor(25_000);
  await app.waitUntil(() => app.count("id:backdrop-sharp") === 2);
});

test("an artist without them shows the name and nothing else", async () => {
  const app = await artist({ artwork: { backdrop: art("one") } });
  for (const id of ["artist-logo", "artist-figure", "artist-moods", "artist-sources"]) {
    expect(app.count("id:" + id)).toBe(0);
  }
});

test("the artist's background stands behind the spectrum when one asks for it", async () => {
  const app = await artist({ artwork: { backdrop: art("one") } });
  await app.press("id:play-artist");
  await app.press("id:open-now-playing");
  await app.press("id:open-visualizer");
  await app.waitFor("id:visualizer-back");
  const behind = () => app.count("id:visualizer >> id:backdrop-sharp");
  expect(behind()).toBe(0);
  await app.press("id:visualizer-back");
  await app.waitUntil(() => behind() > 0);
  await app.press("id:visualizer-back");
  await app.waitUntil(() => behind() === 0);
});

test("a biography in another language gives way to one in the reader's", async () => {
  const app = await artist(
    { overview: "Sie singt.", overview_language: "de" } as Partial<ServerItem>,
  );
  await app.waitFor("text:She sings.");
  await app.waitFor("text:Text: Wikipedia");
  await app.waitFor("id:text-license");
  expect(app.count("text:Sie singt.")).toBe(0);
});
