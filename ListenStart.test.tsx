// The Podcasts and Radio start pages of an account that saved nothing yet:
// what is popular, and ways into the directories.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { signedInStorage } from "./fixtures/server";

const stationAt = (name: string, genre: string, country: string) => ({
  title: name,
  stream_url: "https://live.example.net/" + name.toLowerCase().replaceAll(" ", "-"),
  genre,
  country,
});

async function start(extra: Partial<Catalog>) {
  const catalog: Catalog = {
    libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
    items: [],
    radio: [],
    podcasts: [],
    episodes: {},
    ...extra,
  };
  const app = await open("./App.tsx", {
    width: 1440,
    height: 1400,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  return { app, catalog };
}

test("Radio starts with popular stations, and a genre opens the directory", async () => {
  const { app } = await start({
    stationDirectory: [
      stationAt("Bluebird", "Jazz", "USA"),
      stationAt("Harbour News", "News", "Norway"),
    ],
  });
  await app.press("id:tab-Radio");
  await app.waitFor("id:nearby-0");
  await app.waitFor("id:popular-1");
  // The device's region is the United States, so only one station is near.
  expect(app.shows("id:nearby-1")).toBe(false);
  await app.press("id:add-popular-1");
  await app.waitUntil(() => app.texts().includes("Added Harbour News to your stations."));
  await app.press("id:find-Jazz");
  await app.waitFor("id:directory-0");
  expect(app.accessibility("id:side-Discover")?.selected).toBe(true);
  expect(app.accessibility("id:filter-Jazz")?.selected).toBe(true);
  expect(app.shows("id:directory-1")).toBe(false);
});

test("Podcasts start with the chart, and a failed chart can be read again", async () => {
  const { app, catalog } = await start({});
  await app.press("id:tab-Podcasts");
  await app.waitFor("id:popular-shows-retry");
  catalog.podcastDirectory = [
    { title: "Tides", feed_url: "https://feeds.example.net/tides.xml", genre: "Science" },
    { title: "Goals", feed_url: "https://feeds.example.net/goals.xml", genre: "Sports" },
  ];
  await app.press("id:popular-shows-retry");
  await app.waitFor("id:popular-1");
  await app.press("id:popular-0");
  await app.waitFor("id:show-preview-subscribe");
  await app.press("id:close-show-preview");
  await app.press("id:find-science");
  await app.waitFor("id:directory-0");
  expect(app.accessibility("id:filter-Science")?.selected).toBe(true);
  expect(app.texts()).not.toContain("Goals");
});
