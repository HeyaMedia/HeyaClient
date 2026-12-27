// The Podcasts and Radio start pages of an account that saved nothing yet:
// what is popular, and ways into the directories.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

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
  const app = await open("../App.tsx", {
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

test("a playing station shows its song, and the directory counts it once", async () => {
  const stationuuid = "7b1d1c1e-0000-4000-8000-00000000d001";
  const station = { ...stationAt("Bluebird", "Jazz", "USA"), stationuuid };
  const { app, catalog } = await start({
    stationDirectory: [station],
    onAir: { [station.stream_url]: { title: "Low Tide", artist: "The Harbor Trio" } },
  });
  await app.press("id:tab-Radio");
  await app.waitFor("id:popular-0");
  await app.press("id:popular-0");
  // The song is the title of the player bar, the station below it.
  await app.waitUntil(() => app.texts().includes("The Harbor Trio  ·  Bluebird"));
  expect(app.texts()).toContain("Low Tide");
  expect(app.texts()).not.toContain("live.example.net");
  expect(app.requests().filter((r) => r.url.endsWith("/" + stationuuid + "/click")).length).toBe(1);
  expect(catalog.radioPlays?.map((p) => p.title)).toEqual(["Bluebird"]);
});

test("Radio shows the stations played before, also those that are not saved", async () => {
  const { app } = await start({
    radioPlays: [{
      title: "Night Harbor",
      stream_url: "https://live.example.net/night",
      played_at: "2026-12-23T22:00:00Z",
    }],
  });
  await app.press("id:tab-Radio");
  await app.waitFor("id:recent-stations");
  expect(app.texts()).toContain("Night Harbor");
});

test("a show lists its latest episodes before you subscribe", async () => {
  const feed_url = "https://feeds.example.net/tides.xml";
  const { app } = await start({
    podcastDirectory: [{ title: "Tides", feed_url, genre: "Science" }],
    feeds: {
      [feed_url]: {
        title: "Tides",
        publisher: "Harbor Radio",
        summary: "How the sea moves.",
        episodes: [{
          id: "7b1d1c1e-0000-4000-8000-00000000e001",
          title: "Spring tide",
          summary: "",
          audio_url: "https://media.example.net/1.mp3",
          duration_seconds: 1860,
          new: false,
          published_at: "2026-12-20T06:00:00Z",
        }],
      },
    },
  });
  await app.press("id:tab-Podcasts");
  await app.waitFor("id:popular-0");
  await app.press("id:popular-0");
  await app.waitUntil(() => app.texts().includes("Spring tide"));
  expect(app.texts()).toContain("How the sea moves.");
  expect(app.shows("id:subscribe")).toBe(true);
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
  await app.waitFor("id:subscribe");
  await app.press("id:back");
  await app.press("id:find-science");
  await app.waitFor("id:directory-0");
  expect(app.accessibility("id:filter-Science")?.selected).toBe(true);
  expect(app.texts()).not.toContain("Goals");
});
