// A signed-in server's radio stations, podcasts and sessions on the same
// Radio, Podcasts and Settings › Server screens as the sample library.
// fixtures/browse.ts answers as backend/docs/listen.md describes.
import { expect, open, test } from "nsh/test";
import { officialCountry, usualCountry } from "../api/countries";
import { decodeSocket } from "../api/events";
import type { MediaSource, ServerItem } from "../api/library";
import { arrivalText } from "../api/newEpisodes";
import { noticesFor } from "../api/podcastNotices";
import type { EpisodeRecord, PodcastDetail, PodcastShow } from "../api/podcasts";
import type { RadioStation } from "../api/radio";
import type { DeviceSession } from "../api/sessions";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { choose } from "./support/menu";

const station = (
  id: string,
  title: string,
  genre: string | null,
  favorite = false,
): RadioStation => ({
  id,
  title,
  stream_url: "https://streams.example.net/" + id + ".mp3",
  genre,
  description: null,
  favorite,
});
const show = (id: string, title: string, subscribed: boolean): PodcastShow => ({
  id,
  title,
  feed_url: "https://feeds.example.net/" + id + ".xml",
  publisher: "Example Radio",
  summary: "A show about " + title.toLowerCase() + ".",
  image_url: null,
  language: "en",
  categories: [],
  subscribed,
});
// Forty-five episodes, newest first. The second one was left at 0:20.
const episodes = (prefix: string): EpisodeRecord[] =>
  Array.from({ length: 45 }, (_, n) => ({
    id: prefix + "-" + n,
    title: "Field note " + (45 - n),
    summary: "Notes for part " + (45 - n) + ".",
    published_at: "2026-" + String(12 - Math.floor(n / 28)).padStart(2, "0") + "-" +
      String(28 - (n % 28)).padStart(2, "0") + "T08:00:00Z",
    duration_seconds: 1800,
    audio_url: "https://cdn.example.net/" + prefix + "/" + n + ".mp3",
    // Two arrived since the show was followed.
    new: n === 0 || n === 2,
    progress: n === 1
      ? { position_ms: 20_000, finished: false, updated_at: "2026-12-19T20:00:00Z" }
      : null,
  }));
const sessions = (): DeviceSession[] => [
  {
    id: "s-desk",
    client_name: "Heya Desktop",
    current: true,
    created_at: "2026-12-19T08:00:00Z",
    expires_at: "2027-01-18T08:00:00Z",
    valid_tickets: 2,
  },
  {
    id: "s-phone",
    client_name: null,
    current: false,
    created_at: "2026-12-10T19:30:00Z",
    expires_at: "2027-01-09T19:30:00Z",
    valid_tickets: 0,
  },
];

async function client(extra: Partial<Catalog> = {}, clock = false) {
  const catalog: Catalog = {
    libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
    items: [],
    radio: [
      station("r-jazz", "Night Jazz", "Jazz"),
      station("r-news", "City News", "Talk", true),
      station("r-ambient", "Deep Drift", "Ambient"),
    ],
    podcasts: [show("p-field", "Fieldnotes", true), show("p-quiet", "Quiet Hours", false)],
    episodes: { "p-field": episodes("p-field"), "p-quiet": episodes("p-quiet").slice(0, 3) },
    sessions: sessions(),
    ...extra,
  };
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(catalog, (r) => {
      const path = new URL(r.url).pathname;
      if (path.endsWith("/p-field-1/chapters")) {
        return {
          body: {
            items: [
              { start_ms: 0, title: "Intro" },
              { start_ms: 60_000, title: "The harbor" },
              { start_ms: 180_000, title: "Mail" },
            ],
          },
        };
      }
      if (r.method !== "GET" || !/^\/v1\/podcasts\/[^/]+$/.test(path)) return;
      const show = catalog.podcasts?.find((show) => show.id === path.split("/").at(-1));
      if (!show) return;
      const episodes = catalog.episodes?.[show.id] ?? [];
      const unplayed = episodes.filter((e) => !e.progress?.finished);
      const started = unplayed.filter((e) => (e.progress?.position_ms ?? 0) > 0);
      const watched = episodes.length - unplayed.length;
      const next = started.sort((a, b) =>
        (b.progress?.updated_at ?? "").localeCompare(a.progress?.updated_at ?? "")
      )[0] ??
        unplayed[0] ?? null;
      return {
        body: {
          ...show,
          total_count: episodes.length,
          watched_count: watched,
          started_count: started.length,
          watch_state: episodes.length && watched === episodes.length
            ? "watched"
            : watched || started.length
            ? "in_progress"
            : "unwatched",
          next: next?.id ?? null,
          next_episode: next,
          new_count: unplayed.filter((e) =>
            e.new
          ).length,
        } satisfies PodcastDetail,
      };
    }),
    ...(clock ? { clock: {} } : {}),
  });
  await app.waitFor("id:tab-Radio");
  const calls = (method: string, part: string) =>
    app.requests().filter((r) => r.method === method && new URL(r.url).pathname.includes(part));
  const bodies = (method: string, part: string) =>
    calls(method, part).map((r) => JSON.parse(r.body ?? "null"));
  return { app, catalog, calls, bodies };
}

test("server radio: favorites first, genres, and a favorite saved to the server", async () => {
  const { app, catalog, bodies } = await client();
  await app.press("id:tab-Radio");
  await app.waitFor("id:r-news");
  expect(app.texts()).toContain("Internet radio");
  expect(app.texts()).toContain("LIBRARY  ·  3 STATIONS");
  // The favorite leads the Favorites rail; sample stations never show.
  expect(app.shows("id:favorite-tile-r-news")).toBe(true);
  expect(app.shows("id:station-somafm-groove-salad")).toBe(false);
  // The sidebar's groups lead into the directory; saved stations filter by genre here.
  expect(app.shows("id:group-Countries")).toBe(false);
  await app.press("id:filter-Jazz");
  expect(app.shows("id:r-jazz")).toBe(true);
  expect(app.shows("id:r-ambient")).toBe(false);
  await app.press("id:favorite-r-jazz");
  expect(app.accessibility("id:favorite-r-jazz")?.selected).toBe(true);
  await app.waitUntil(() => bodies("PUT", "/v1/radio/r-jazz/favorite").length === 1);
  expect(bodies("PUT", "/v1/radio/r-jazz/favorite")).toEqual([{ favorite: true }]);
  expect(catalog.radio!.find((s) => s.id === "r-jazz")?.favorite).toBe(true);
  // A station plays its public stream directly.
  if (await app.screenshot().then(() => true, () => false)) {
    console.log(
      "Skipping radio stream commands because app.audio() requires the headless harness.",
    );
    return;
  }
  await app.press("id:r-jazz");
  await app.waitUntil(() => app.audio().some((c) => c.command === "open"));
  expect(app.audio().find((c) => c.command === "open")?.src).toBe(
    "https://streams.example.net/r-jazz.mp3",
  );
  expect(app.requests().every((r) => !r.url.startsWith("https://streams.example.net"))).toBe(true);
});

test("server radio: a failed favorite returns and offers a retry", async () => {
  const { app, catalog, calls } = await client();
  await app.press("id:tab-Radio");
  await app.waitFor("id:r-ambient");
  // Another device removed the station, so the server answers 404.
  catalog.radio = catalog.radio!.filter((s) => s.id !== "r-ambient");
  await app.press("id:favorite-r-ambient");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Could not save the favorite.")));
  expect(app.accessibility("id:favorite-r-ambient")?.selected).toBe(false);
  expect(calls("PUT", "/v1/radio/r-ambient/favorite").length).toBe(1);
  await app.press("id:toast >> label:Retry");
  await app.waitUntil(() => calls("PUT", "/v1/radio/r-ambient/favorite").length === 2);
});

test("server radio: add a station checks the address and posts it", async () => {
  const { app, bodies } = await client();
  await app.press("id:tab-Radio");
  await app.waitFor("id:add-station");
  await app.press("id:add-station");
  await app.type("id:station-title", "Harbor FM");
  await app.type("id:station-url", "ftp://harbor.example.net/live");
  await app.press("id:add-station-save");
  expect(app.texts()).toContain("Use an address that starts with http:// or https://.");
  expect(bodies("POST", "/v1/radio")).toEqual([]);
  await app.clear("id:station-url");
  await app.type("id:station-url", "https://harbor.example.net/live");
  await app.type("id:station-genre", "Jazz");
  await app.press("id:add-station-save");
  await app.waitUntil(() => app.shows("id:station-1"));
  expect(bodies("POST", "/v1/radio")).toEqual([
    { title: "Harbor FM", stream_url: "https://harbor.example.net/live", genre: "Jazz" },
  ]);
  expect(app.texts()).toContain("Added Harbor FM.");
  expect(app.texts()).toContain("LIBRARY  ·  4 STATIONS");
});

test("server radio: removing a station confirms, and Undo adds it again", async () => {
  const { app, catalog, calls } = await client();
  await app.press("id:tab-Radio");
  await app.waitFor("id:open-r-ambient");
  await app.press("id:open-r-ambient");
  await app.press("id:station-remove");
  await app.press("id:confirm-action");
  await app.waitUntil(() => calls("DELETE", "/v1/radio/r-ambient").length === 1);
  expect(catalog.radio!.some((s) => s.title === "Deep Drift")).toBe(false);
  expect(app.texts()).toContain("Removed Deep Drift.");
  expect(app.shows("id:r-ambient")).toBe(false);
  await app.press("label:Undo");
  await app.waitUntil(() => catalog.radio!.some((s) => s.title === "Deep Drift"));
  expect(calls("POST", "/v1/radio").length).toBe(1);
});

test("server radio: discover searches, plays before saving, and adds with the details", async () => {
  const found = (id: string, title: string, genre: string, country: string) => ({
    title,
    stream_url: "https://live.example.net/" + id,
    genre,
    country,
    codec: "MP3",
    bitrate_kbps: 192,
    image_url: "https://live.example.net/" + id + ".png",
  });
  const { app, catalog, bodies } = await client({
    stationDirectory: [
      found("p1", "Bluebird Jazz", "Jazz", "Denmark"),
      found("p2", "Harbour News", "News", "Norway"),
    ],
  });
  await app.press("id:tab-Radio");
  await app.press("id:side-Discover");
  await app.waitFor("text:Harbour News");
  await app.press("id:filter-Jazz");
  await app.waitUntil(() => !app.texts().includes("Harbour News"));
  await app.press("id:directory-0");
  await app.waitFor("id:favorite-playing");
  const saved = () => bodies("POST", "/v1/radio").filter((body) => "favorite" in body);
  expect(saved()).toEqual([]);
  // The playbar's heart saves the station first.
  await app.press("id:favorite-playing");
  await app.waitUntil(() => app.accessibility("id:favorite-playing")?.selected === true);
  expect(saved()).toEqual([{
    title: "Bluebird Jazz",
    stream_url: "https://live.example.net/p1",
    genre: "Jazz",
    country: "Denmark",
    image_url: "https://live.example.net/p1.png",
    favorite: true,
  }]);
  await app.waitUntil(() => app.accessibility("id:add-directory-0")?.selected === true);
  // Later presses change the saved station.
  await app.press("id:favorite-playing");
  await app.waitUntil(() =>
    catalog.radio?.find((s) => s.title === "Bluebird Jazz")?.favorite === false
  );
});

test("server radio: an unreachable directory explains itself and retries", async () => {
  const { app, catalog } = await client();
  await app.press("id:tab-Radio");
  await app.press("id:side-Discover");
  await app.waitFor("id:directory-error");
  catalog.stationDirectory = [{ title: "Back again", stream_url: "https://live.example.net/b" }];
  await app.press("id:directory-retry");
  await app.waitFor("text:Back again");
});

test("server podcasts: discover shows the chart, and subscribing reads the feed", async () => {
  const feed = "https://feeds.example.net/tides.xml";
  const { app, bodies } = await client({
    podcastDirectory: [
      { title: "Tides", publisher: "Coast Audio", feed_url: feed, genre: "Science", episodes: 12 },
      { title: "Goals", feed_url: "https://feeds.example.net/goals.xml", genre: "Sports" },
    ],
    feeds: { [feed]: { title: "Tides", publisher: "Coast Audio", summary: "", episodes: [] } },
  });
  await app.press("id:tab-Podcasts");
  await app.press("id:side-Discover");
  await app.waitFor("text:Goals");
  await app.press("id:filter-Science");
  await app.waitUntil(() => !app.texts().includes("Goals"));
  await app.press("id:directory-0");
  await app.waitFor("text:No episodes yet");
  await app.press("id:subscribe");
  await app.waitUntil(() => app.texts().includes("Subscribed to Tides."));
  expect(bodies("POST", "/podcasts")).toEqual([{ feed_url: feed, subscribed: true }]);
  // The same page now shows the saved show.
  await app.waitFor("id:show-refresh");
  expect(app.accessibility("id:subscribe")?.selected).toBe(true);
});

test("server podcasts: a show that is not followed has a page with search, play and play next", async () => {
  const feed = "https://feeds.example.net/tides.xml";
  const { app, bodies } = await client({
    podcastDirectory: [{ title: "Tides", feed_url: feed, genre: "Science" }],
    feeds: {
      [feed]: {
        title: "Tides",
        publisher: "Coast Audio",
        summary: "The sea, weekly.",
        episodes: episodes("p-tides").slice(0, 3),
      },
    },
  });
  await app.press("id:tab-Podcasts");
  await app.press("id:side-Science");
  await app.press("id:directory-0");
  await app.waitFor("id:episode-p-tides-0");
  expect(app.texts()).toContain("Coast Audio");
  await app.type("id:episode-search", "note 43");
  await app.waitUntil(() => !app.shows("id:episode-p-tides-0"));
  expect(app.shows("id:episode-p-tides-2")).toBe(true);
  await app.press("id:episode-search-clear");
  await app.press("id:show-play-next");
  await app.press("id:episode-p-tides-1");
  // The playbar takes the episode.
  await app.waitFor("text:30 MIN LEFT");
  // Nothing is saved for a show that is not followed.
  expect(bodies("PUT", "/progress")).toEqual([]);
  // Back returns to the category.
  await app.press("id:back");
  await app.waitFor("id:directory-0");
});

test("server podcasts: the sidebar opens new episodes and the ones in progress", async () => {
  const { app } = await client();
  await app.press("id:tab-Podcasts");
  await app.press("id:side-In progress");
  await app.waitFor("id:episode-p-field-1");
  expect(app.shows("id:episode-p-field-0")).toBe(false);
  await app.press("id:side-New episodes");
  await app.waitFor("id:episode-p-field-0");
  await app.press("id:side-My podcasts");
  await app.waitFor("id:show-p-quiet");
});

test("radio: a country has its usual name, by code or by the official name", () => {
  expect(usualCountry("Russian Federation", "RU")).toBe("Russia");
  expect(usualCountry("United States of America")).toBe("United States");
  expect(usualCountry("Denmark", "DK")).toBe("Denmark");
  expect(officialCountry("GB")).toContain("Great Britain");
});

test("server podcasts: the top bar counts the new episodes, and an arrival reads as one line", async () => {
  const { app } = await client();
  await app.waitFor("id:new-episodes-badge");
  // Home shows them, and a card opens its show.
  await app.press("id:home-episode-p-field-0");
  await app.waitFor("id:episode-p-field-0");
  const frame = JSON.stringify({
    type: "podcasts",
    shows: [{
      id: "p-field",
      title: "Fieldnotes",
      count: 1,
      episodes: [{ id: "e", title: "Ice" }],
    }],
  });
  const event = decodeSocket(frame);
  expect(event?.type === "podcasts" ? arrivalText(event.shows) : "").toBe(
    "New episode of Fieldnotes: Ice",
  );
  // The system's notification skips a show that was turned off.
  const shows = event?.type === "podcasts" ? event.shows : [];
  expect(noticesFor(shows, [])).toEqual([
    { id: "podcast:p-field", title: "Fieldnotes", body: "Ice" },
  ]);
  expect(noticesFor(shows, ["p-field"])).toEqual([]);
});

test("server podcasts: a category leads with the account's own shows", async () => {
  const { app } = await client({
    podcastDirectory: [],
    podcasts: [{ ...show("p-field", "Fieldnotes", true), categories: ["Science"] }],
  });
  await app.press("id:tab-Podcasts");
  await app.press("id:side-Science");
  await app.press("id:own-p-field");
  await app.waitFor("id:episode-p-field-0");
});

test("server podcasts: a show that is not followed reads its feed by page", async () => {
  const { app } = await client({
    podcastDirectory: [{
      title: "Long Tides",
      publisher: "Coast Audio",
      feed_url: "https://feeds.example.net/tides.xml",
      genre: "Science",
    }],
    feeds: {
      "https://feeds.example.net/tides.xml": {
        title: "Long Tides",
        publisher: "Coast Audio",
        summary: "The sea, weekly.",
        episodes: Array.from({ length: 130 }, (_, n) => ({
          ...episodes("tide")[0]!,
          id: "tide-" + n,
          title: "Tide " + (130 - n),
          progress: null,
        })),
      },
    },
  });
  await app.press("id:tab-Podcasts");
  await app.press("id:side-Science");
  await app.press("id:directory-0");
  await app.waitFor("id:episode-tide-0");
  expect(app.texts()).toContain("130");
  // The search reaches an episode of the second page.
  await app.type("id:episode-search", "Tide 7");
  await app.waitFor("id:episode-tide-123");
});

test("server podcasts: the server searches a show and all new episodes", async () => {
  // All of them arrived since the show was followed, so the list has more than one page.
  const all = episodes("p-field").map((e) => ({ ...e, new: true }));
  const { app } = await client({ episodes: { "p-field": all } });
  await app.press("id:tab-Podcasts");
  await app.press("id:show-p-field");
  await app.waitFor("id:episode-p-field-0");
  // An episode beyond the first page.
  await app.type("id:episode-search", "note 5");
  await app.waitFor("id:episode-p-field-40");
  expect(app.shows("id:episode-p-field-0")).toBe(false);
  await app.press("id:episode-search-clear");
  await app.waitFor("id:episode-p-field-0");
  await app.press("id:side-New episodes");
  await app.waitFor("id:shelf-more");
  await app.type("id:episode-search", "note 5");
  await app.waitFor("id:episode-p-field-40");
  await app.type("id:episode-search", "no such words");
  await app.waitFor("text:No episodes match your search.");
  await app.press("text:Clear search");
  await app.waitFor("id:shelf-more");
  // Marking one reads the loaded pages again, so the list keeps its length.
  await app.press("id:shelf-more");
  await app.waitUntil(() => !app.shows("id:shelf-more"));
  await app.press("id:played-p-field-0");
  await app.waitFor("text:43 EPISODES");
  expect(app.shows("id:shelf-more")).toBe(false);
});

test("server podcasts: an episode has its chapters on the time line and in a list", async () => {
  const { app } = await client({}, true);
  await app.press("id:tab-Podcasts");
  await app.waitFor("id:side-p-field");
  await app.press("id:side-p-field");
  await app.waitFor("id:episode-p-field-1");
  await app.press("id:episode-p-field-1");
  await app.waitFor("id:chapters");
  expect(app.shows("id:chapter-marks")).toBe(true);
  await app.press("id:chapters");
  await app.waitFor("id:chapter-1");
  expect(app.texts()).toContain("3 chapters");
  await app.press("id:chapter-1");
  await app.waitUntil(() => !app.shows("id:chapters-panel"));
  await app.waitUntil(() => app.texts().includes("1:00"));
  // An episode has no artist whose backgrounds could stand behind the full screen player.
  if (!app.shows("id:close-now-playing")) await app.press("id:open-now-playing");
  await app.waitFor("id:close-now-playing");
});

test("server podcasts: subscribe saves the subscription", async () => {
  const { app, bodies } = await client();
  await app.press("id:tab-Podcasts");
  await app.waitFor("id:show-p-field");
  expect(app.texts()).toContain("YOUR SHOWS");
  expect(app.shows("id:show-podcast-quiet-circuit")).toBe(false);
  await app.press("id:side-My podcasts");
  await app.press("id:show-p-quiet");
  await app.waitFor("id:episode-p-quiet-0");
  expect(app.texts()).toContain("Quiet Hours");
  expect(app.accessibility("id:subscribe")?.selected).toBe(false);
  await app.press("id:subscribe");
  expect(app.accessibility("id:subscribe")?.selected).toBe(true);
  await app.waitUntil(() => bodies("PUT", "/v1/podcasts/p-quiet/subscription").length === 1);
  expect(bodies("PUT", "/v1/podcasts/p-quiet/subscription")).toEqual([{ subscribed: true }]);
  // The show now sits under Subscriptions in the sidebar.
  expect(app.shows("id:side-p-quiet")).toBe(true);
});

test("server podcasts: add a feed by its address", async () => {
  const feed = "https://feeds.example.net/new.xml";
  const { app, bodies } = await client({
    feeds: {
      [feed]: {
        title: "New Ground",
        publisher: "Example Radio",
        summary: "Fresh.",
        episodes: episodes("p-new").slice(0, 2),
      },
    },
  });
  await app.press("id:tab-Podcasts");
  await app.waitFor("id:add-podcast");
  await app.press("id:add-podcast");
  await app.type("id:podcast-feed", "feeds.example.net/new.xml");
  await app.press("id:add-podcast-save");
  expect(app.texts()).toContain("Use an address that starts with https://.");
  await app.clear("id:podcast-feed");
  await app.type("id:podcast-feed", feed);
  await app.press("id:add-podcast-save");
  await app.waitUntil(() => app.texts().includes("Added New Ground."));
  expect(bodies("POST", "/v1/podcasts")).toEqual([{ feed_url: feed, subscribed: true }]);
  expect(app.shows("id:side-show-1")).toBe(true);
});

test("server podcasts: the episode list loads the next page as it scrolls", async () => {
  const { app, calls } = await client();
  await app.press("id:tab-Podcasts");
  await app.waitFor("id:side-p-field");
  await app.press("id:side-p-field");
  await app.waitFor("id:episode-p-field-0");
  const pages = () =>
    calls("GET", "/v1/podcasts/p-field/episodes").map((r) =>
      new URL(r.url).searchParams.get("offset")
    );
  expect(pages()).toEqual(["0"]);
  // The half-heard episode resumes at the server's place.
  expect(app.texts()).toContain("Resume");
  expect(app.texts()).toContain("AT 0:20");
  expect(app.shows("id:episode-p-field-40")).toBe(false);
  await app.scroll("id:page", 2500);
  await app.waitUntil(() => pages().includes("30"));
  await app.scroll("id:page", 2500);
  await app.waitFor("id:episode-p-field-44");
  expect(pages()).toEqual(["0", "30"]);
  expect(app.texts()).toContain("45 EPISODES");
});

// Headless players hold one minute of their source and stand still until
// `endAudio`, so a skip moves the place here and the mock clock moves nothing.
test("server podcasts: playing an episode saves its place while it plays, at its end and when marked", async () => {
  const { app, bodies, catalog } = await client({}, true);
  if (await app.screenshot().then(() => true, () => false)) {
    console.log(
      "Skipping podcast playback progress because app.audio() and app.endAudio() require the headless harness.",
    );
    return;
  }
  await app.press("id:tab-Podcasts");
  await app.waitFor("id:side-p-field");
  await app.press("id:side-p-field");
  await app.waitFor("id:episode-p-field-1");
  await app.press("id:show-play");
  // The started episode resumes at the server's place, from its public address.
  expect(app.texts()).toContain("Field note 44");
  expect(app.texts()).toContain("0:20");
  await app.waitUntil(() => app.audio().some((c) => c.command === "open"));
  expect(app.audio().find((c) => c.command === "open")?.src).toBe(
    "https://cdn.example.net/p-field/1.mp3",
  );
  expect(app.audio().find((c) => c.command === "seek")?.position).toBe(20);
  expect(app.requests().every((r) => !r.url.startsWith("https://cdn.example.net"))).toBe(true);
  const saves = () => bodies("PUT", "/v1/podcasts/p-field/episodes/p-field-1/progress");
  // Twenty seconds or more of new place while playing saves it.
  await app.press("id:skip-forward");
  await app.waitUntil(() => saves().length === 1);
  expect(saves()).toEqual([{ position_ms: 50_000, finished: false }]);
  await app.clock!.runFor(25_000);
  // A pause at the saved place sends nothing new.
  await app.press("id:play-pause");
  await app.press("id:play-pause");
  expect(saves().length).toBe(1);
  await app.endAudio();
  await app.waitUntil(() => saves().some((b) => b.finished));
  expect(saves().at(-1)).toEqual({ position_ms: 1_800_000, finished: true });
  expect(catalog.episodes!["p-field"][1].progress).toMatchObject({
    position_ms: 1_800_000,
    finished: true,
  });
  // The queue goes on to the newer episode.
  await app.waitUntil(() =>
    app.audio().some((c) => c.command === "open" && c.src.endsWith("/p-field/0.mp3"))
  );
  expect(app.accessibility("id:played-p-field-1")?.selected).toBe(true);
  await app.press("id:played-p-field-1");
  await app.waitUntil(() => saves().length === 3);
  expect(saves().at(-1)).toEqual({ position_ms: 0, finished: false });
  expect(app.accessibility("id:played-p-field-1")?.selected).toBe(false);
});

test("server podcasts: removing a show confirms first", async () => {
  const { app, catalog, calls } = await client();
  await app.press("id:tab-Podcasts");
  await app.press("id:side-My podcasts");
  await app.waitFor("id:show-p-quiet");
  await app.press("id:show-p-quiet");
  await app.press("id:show-remove");
  expect(app.texts().some((t) => t.includes("To keep your progress, unsubscribe instead."))).toBe(
    true,
  );
  await app.press("id:confirm-action");
  await app.waitUntil(() => calls("DELETE", "/v1/podcasts/p-quiet").length === 1);
  expect(catalog.podcasts!.some((s) => s.id === "p-quiet")).toBe(false);
  expect(app.texts()).toContain("Removed Quiet Hours.");
});

test("an empty server offers to add a station and a podcast", async () => {
  const { app } = await client({ radio: [], podcasts: [], episodes: {} });
  await app.press("id:tab-Radio");
  await app.waitFor("text:No saved stations yet");
  expect(app.texts()).toContain("Add station");
  await app.press("id:tab-Podcasts");
  await app.waitFor("text:You follow no podcasts yet");
  expect(app.texts()).toContain("Add podcast");
});

test("profile › devices lists signed-in devices and signs out another one", async () => {
  const { app, catalog, calls } = await client();
  await app.press("id:settings");
  await app.press("id:side-Profile");
  await app.press("id:area-Devices");
  await app.waitFor("id:session-s-phone");
  expect(app.texts()).toContain("SIGNED-IN DEVICES");
  expect(app.texts()).toContain("Heya Desktop");
  expect(app.texts()).toContain("Unknown device");
  expect(app.shows("id:session-current")).toBe(true);
  await app.press("id:session-sign-out-s-phone");
  await app.press("id:confirm-action");
  await app.waitUntil(() => calls("DELETE", "/v1/sessions/s-phone").length === 1);
  expect(app.shows("id:session-s-phone")).toBe(false);
  expect(catalog.sessions!.map((s) => s.id)).toEqual(["s-desk"]);
  // This device signs out through the normal flow, after a confirmation.
  await app.press("id:session-sign-out-s-desk");
  expect(app.texts()).toContain("Sign out of this device");
  await app.press("id:confirm-action");
  await app.waitUntil(() => calls("DELETE", "/v1/sessions/current").length === 1);
  await app.waitFor("id:server-address");
  expect(app.storage()["heya.token"]).toBeUndefined();
});

test("signed-in devices: the five that were active last, the rest on request", async () => {
  const many = Array.from({ length: 7 }, (_, n): DeviceSession => ({
    id: "s-" + n,
    client_name: "Device " + n,
    current: n === 0,
    created_at: "2026-12-10T08:00:00Z",
    last_seen_at: `2026-12-1${n + 1}T08:00:00Z`,
    expires_at: "2027-01-18T08:00:00Z",
    valid_tickets: 0,
  }));
  const { app } = await client({ sessions: many });
  const shown = () => many.map((s) => s.id).filter((id) => app.shows("id:session-" + id));
  await app.press("id:settings");
  await app.press("id:side-Profile");
  await app.press("id:area-Devices");
  await app.waitFor("id:session-s-0");
  // This device stays, although it was active first.
  expect(shown()).toEqual(["s-0", "s-3", "s-4", "s-5", "s-6"]);
  expect(app.texts().some((text) => text.startsWith("Active now"))).toBe(true);
  expect(app.texts().some((text) => /^Last active .+ ago/.test(text))).toBe(true);
  expect(app.texts()).toContain("Show all 7");
  await app.press("id:sessions-all");
  expect(shown()).toHaveLength(7);
  await app.press("id:sessions-all");
  expect(shown()).toHaveLength(5);
});

function skipUnsupported(error: unknown, feature: string) {
  if ((error as { code?: string })?.code !== "ERR_NSH_TEST_UNSUPPORTED") throw error;
  console.log("Skipping check: " + feature + " requires the headless harness.");
  return undefined;
}

test("server audio: an embedded chapter resumes at its file offset and both speed controls offer up to 2×", async () => {
  const rates: number[] = [];
  const starts: number[] = [];
  const audioFile: MediaSource = {
    id: "f-ab1-1",
    position: 1,
    size_bytes: 8_000_000,
    extension: "mp3",
    available: true,
    markers: [],
    probe: { format: { duration: "600" }, streams: [{ codec_type: "audio", codec_name: "mp3" }] },
  };
  const audiobook: ServerItem = {
    id: "ab1",
    library_id: "shelf",
    kind: "audiobook",
    title: "Quiet Rooms",
    creator: "Ann Author",
    children: 0,
    files: [audioFile],
    total_count: 2,
    started_count: 1,
    next: {
      id: "ab1-c2",
      file_id: audioFile.id,
      kind: "chapter",
      title: "The second room",
      number: 2,
      start_ms: 120_000,
      position: 45_000,
      duration_ms: 480_000,
      unit: "ms",
    },
  };
  const firstChapter = {
    id: "ab1-c1",
    file_id: audioFile.id,
    title: "The first room",
    number: 1,
    start_ms: 0,
    duration_ms: 120_000,
    resume_position: 0,
    finished: false,
    progress_fraction: 0,
  };
  const secondChapter = {
    id: "ab1-c2",
    file_id: audioFile.id,
    title: "The second room",
    number: 2,
    start_ms: 120_000,
    duration_ms: 480_000,
    resume_position: 45_000,
    finished: false,
    progress_fraction: 0.09375,
  };
  const session = {
    id: "session-f-ab1-1",
    markers: [],
    expires_in_seconds: 14400,
    url: "/v1/files/f-ab1-1/content?ticket=" + "a".repeat(64),
    plan: {
      action: "direct",
      container: "mp3",
      video_codec: "",
      audio_codec: "mp3",
      copy_audio: true,
      channels: 2,
      height: 0,
      kbps: 128,
      duration_ms: 600_000,
      tone_map: false,
      deinterlace: false,
      reasons: [],
      workload: "none",
    },
  };
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    modules: {
      "heya-native": {
        "Audio.available": true,
        "Audio.play": (_track: unknown, from: number) => {
          starts.push(from);
        },
        "Audio.setRate": (value: number) => {
          rates.push(value);
        },
      },
    },
    network: browseNetwork(
      {
        libraries: [{ id: "shelf", name: "Shelf", kind: "books", roots: 1 }],
        items: [audiobook],
      },
      (r) => {
        const path = new URL(r.url).pathname;
        if (path === "/v1/items/ab1") return { body: { item: audiobook, sources: [audioFile] } };
        if (path === "/v1/items/ab1/chapters") {
          return { body: { items: [firstChapter, secondChapter], total: 2, next_offset: null } };
        }
        if (path === "/v1/play/audio") {
          return {
            status: 201,
            body: {
              item: audiobook,
              file_id: audioFile.id,
              playback: session,
              chapter: { ...secondChapter, resume_position: 44_000 },
              position_ms: 44_000,
              file_position_ms: 164_000,
              audible: {},
              context: { kind: "audiobook", id: audiobook.id, purpose: null, revision: null },
              index: 1,
              total: 2,
              previous_id: firstChapter.id,
              next_id: null,
            },
          };
        }
        if (path === "/v1/items/ab1/progress") return { body: audiobook };
        if (path.startsWith("/v1/playback/")) return { status: 204 };
        return undefined;
      },
    ),
  }).catch((error) => skipUnsupported(error, "mocking native modules"));
  if (!app) return;
  await app.press("id:tab-Books");
  await app.waitFor("id:audiobooks-ab1");
  await app.press("id:audiobooks-ab1");
  await app.waitFor("id:episode-ab1-c2");
  expect(app.shows("id:filter-2.0×")).toBe(true);
  expect(app.shows("id:filter-2.5×")).toBe(false);
  expect(app.shows("id:filter-3.0×")).toBe(false);
  await app.press("id:audiobook-play");
  await app.waitUntil(() => starts.length > 0);
  expect(starts).toEqual([164]);
  const play = app.requests().find((r) => new URL(r.url).pathname === "/v1/play/audio")!;
  expect(JSON.parse(play.body!)).toMatchObject({
    item: audiobook.id,
    intent: "resume",
    member: secondChapter.id,
  });
  await app.waitUntil(() => rates.length > 0);
  expect(rates.at(-1)).toBe(1);
  await app.press("id:speed");
  expect(app.shows("id:speed-2")).toBe(true);
  expect(app.shows("id:speed-2.5")).toBe(false);
  expect(app.shows("id:speed-3")).toBe(false);
  await app.press("id:speed-1.5");
  await app.waitUntil(() => rates.at(-1) === 1.5);
  await app.press("id:filter-2.0×");
  await app.waitUntil(() => rates.at(-1) === 2);
  expect(app.accessibility("id:filter-2.0×")?.selected).toBe(true);
  await app.press("id:skip-forward");
  await app.press("id:play-pause");
  const writes = () =>
    app.requests().filter((r) =>
      r.method === "PUT" && new URL(r.url).pathname === "/v1/items/ab1/progress"
    );
  await app.waitUntil(() => writes().length > 0);
  const write = writes().at(-1)!;
  expect(new URL(write.url).search).toBe("?return_item=true");
  expect(JSON.parse(write.body!)).toMatchObject({
    chapter_id: "ab1-c2",
    position: 74000,
    unit: "ms",
    finished: false,
  });
});

test("server radio: failed stream shows Stream unavailable with Retry and no preview wording", async () => {
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    // Replacing AudioPlayer makes construction throw, simulating a failed stream open.
    modules: {
      nsh: {
        AudioPlayer: null,
      },
    },
    network: browseNetwork({
      libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
      items: [],
      radio: [
        {
          id: "r-broken",
          title: "Broken FM",
          stream_url: "https://streams.example.net/broken.mp3",
          genre: "Rock",
          description: null,
          favorite: false,
        },
      ],
    }),
  }).catch((error) => skipUnsupported(error, "mocking native modules"));
  if (!app) return;
  await app.press("id:tab-Radio");
  await app.waitFor("id:open-r-broken");
  await app.press("id:open-r-broken");
  await app.press("id:station-listen");
  await app.waitFor("id:stream-retry");
  expect(app.texts()).toContain("Stream unavailable");
  expect(app.texts().some((t) => /preview/i.test(t))).toBe(false);
  expect(app.shows("id:station-stream-retry")).toBe(true);
  // Retrying resets to connecting and re-runs the stream effect (returns to failed, not stuck connecting).
  await app.press("id:stream-retry");
  await app.waitFor("id:stream-retry");
  expect(app.texts()).toContain("Stream unavailable");
  expect(app.texts().some((t) => /preview/i.test(t))).toBe(false);
  await app.press("id:station-stream-retry");
  await app.waitFor("id:station-stream-retry");
  expect(app.texts()).toContain("Stream unavailable");
});

test("server podcasts: overview loads episodes for all subscribed shows past 12", async () => {
  const podcasts = Array.from({ length: 15 }, (_, i) => {
    const n = String(i + 1).padStart(2, "0");
    return show("p-" + n, "Show " + n, true);
  });
  const eps: Record<string, EpisodeRecord[]> = {};
  for (let i = 0; i < 15; i++) {
    const n = String(i + 1).padStart(2, "0");
    eps["p-" + n] = [
      {
        id: "ep-" + n,
        title: i === 14 ? "Latest from show 15" : "Episode " + n,
        summary: "Summary " + n,
        published_at: i === 14
          ? "2026-12-20T12:00:00Z"
          : "2026-11-" + String(i + 1).padStart(2, "0") + "T08:00:00Z",
        duration_seconds: 1200,
        new: false,
        audio_url: "https://cdn.example.net/p-" + n + "/0.mp3",
        progress: null,
      },
    ];
  }
  const { app, calls } = await client({ podcasts, episodes: eps });
  await app.press("id:tab-Podcasts");
  await app.waitFor("text:Latest from show 15");
  // The server ranks all subscriptions in the overview without a request per show.
  // No episodes are read show by show. The list of the new ones is one request.
  expect(
    calls("GET", "/episodes").filter((r) => new URL(r.url).pathname !== "/v1/podcasts/episodes")
      .length,
  ).toBe(0);
});

test("server radio: the sidebar leads to a country, a genre and a language", async () => {
  const at = (title: string, country: string, language: string, votes: number) => ({
    title,
    stream_url: "http://live.example.net:8000/" + title.toLowerCase().replaceAll(" ", "-"),
    genre: "Jazz",
    country,
    language,
    votes,
  });
  const { app } = await client({
    stationDirectory: [
      at("Zulu Waves", "Denmark", "Danish", 9),
      at("Alpha Harbor", "Denmark", "Danish", 2),
      at("Bluebird", "Norway", "Norwegian", 5),
    ],
  });
  await app.press("id:tab-Radio");
  await app.waitFor("id:side-Denmark");
  await app.type("id:country-search", "nor");
  await app.waitUntil(() => !app.shows("id:side-Denmark"));
  await app.press("id:side-Norway");
  await app.waitFor("id:directory-0");
  expect(app.texts()).toContain("1 station.");
  expect(app.accessibility("id:side-Norway")?.selected).toBe(true);
  await app.press("id:country-search-clear");
  await app.press("id:side-Denmark");
  await app.waitUntil(() => app.texts().includes("2 stations."));
  expect(app.accessibility("id:open-directory-0")?.label).toBe("Open Zulu Waves");
  await app.press("id:station-order");
  await app.press("text:Name");
  await app.waitUntil(() =>
    app.accessibility("id:open-directory-0")?.label === "Open Alpha Harbor"
  );
  await app.press("id:group-Genres");
  await app.press("id:side-Jazz");
  await app.waitUntil(() => app.texts().includes("3 stations."));
  await app.press("id:open-directory-0");
  await app.waitFor("id:station-listen");
  expect(app.shows("id:go-to-country")).toBe(true);
  await app.press("id:go-to-country");
  await app.waitFor("id:list-search");
});

test("server podcasts: a show's page tells its website, categories and last check", async () => {
  const { app } = await client({
    podcasts: [{
      ...show("p-field", "Fieldnotes", true),
      website: "https://example.net/field",
      categories: ["Science", "Society & Culture"],
      last_checked: "2026-12-24T06:00:00Z",
    }],
  });
  await app.press("id:tab-Podcasts");
  await app.press("id:show-p-field");
  await app.waitFor("text:Science, Society & Culture");
  expect(app.texts()).toContain("December 24, 2026");
  expect(app.shows("text:Website")).toBe(true);
});

/** The station page of one directory station, for an account with or without admin rights. */
async function namedStation(admin: boolean) {
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork({
      libraries: [],
      items: [],
      radio: [],
      stationDirectory: [{
        title: "ANR",
        stream_url: "http://stream.example.net/anr",
        stationuuid: "961b92e3-0601-11e8-ae97-52543be04c81",
      }],
    }, (r) => {
      if (new URL(r.url).pathname === "/v1/sessions/current") {
        return { body: { username: "listener", admin } };
      }
    }),
  });
  await app.press("id:tab-Radio");
  await app.press("id:popular-0");
  await app.press("id:open-popular-0");
  await app.waitFor("id:station-listen");
  return app;
}

test("server radio: an administrator gives a station another name", async () => {
  const app = await namedStation(true);
  await app.press("id:station-menu");
  await choose(app, "Also find it as…");
  await app.press("id:station-name-save");
  expect(app.texts()).toContain("Enter a name.");
  await app.type("id:station-name", " Aalborg Nærradio ");
  await app.press("id:station-name-save");
  await app.waitFor("id:station-name-remove-0");
  expect(app.texts()).toContain("Aalborg Nærradio");
  const sent = app.requests().filter((r) => r.method === "POST" && r.url.endsWith("/names"));
  expect(sent.map((r) => JSON.parse(r.body ?? "null"))).toEqual([{ name: "Aalborg Nærradio" }]);
  await app.press("id:station-name-remove-0");
  await app.waitFor("text:No other names yet.");
});

test("server radio: an ordinary account has no menu to name a station", async () => {
  const app = await namedStation(false);
  expect(app.shows("id:station-menu")).toBe(false);
});

test("server radio: a station's page plays it, and a narrower window does not interrupt it", async () => {
  const { app, bodies } = await client();
  if (await app.screenshot().then(() => true, () => false)) {
    console.log("Skipping radio stream commands because app.audio() needs the headless harness.");
    return;
  }
  await app.press("id:tab-Radio");
  await app.waitFor("id:open-r-jazz");
  await app.press("id:open-r-jazz");
  await app.press("id:station-listen");
  await app.waitUntil(() => app.audio().some((c) => c.command === "open"));
  // A station has no next song.
  expect(app.count("id:next-item")).toBe(0);
  const before = app.audio().length;
  await app.setViewport(420, 890);
  await app.setViewport(1440, 900);
  expect(app.audio().slice(before)).toEqual([]);
  await app.press("id:favorite-playing");
  await app.waitUntil(() => app.accessibility("id:station-favorite")?.selected === true);
  expect(bodies("PUT", "/v1/radio/r-jazz/favorite")).toEqual([{ favorite: true }]);
  await app.press("id:play-pause");
  expect(app.audio().some((c) => c.command === "pause")).toBe(true);
  await app.press("id:stop");
  expect(app.audio().some((c) => c.command === "close")).toBe(true);
});

test("server podcasts: an episode with a long description opens it in place", async () => {
  const long = episodes("p-field");
  long[0]!.summary = "The crew sails out at night. ".repeat(8) + "The last word is Anchor.";
  const { app } = await client({ episodes: { "p-field": long } });
  await app.press("id:tab-Podcasts");
  await app.waitFor("id:side-p-field");
  await app.press("id:side-p-field");
  await app.waitFor("id:notes-p-field-0");
  // A short description is all there in the row.
  expect(app.shows("id:notes-p-field-2")).toBe(false);
  expect(app.texts()).not.toContain("SHOW NOTES");
  await app.press("id:notes-p-field-0");
  await app.waitFor("text:SHOW NOTES");
  expect(app.texts().some((text) => text.endsWith("Anchor."))).toBe(true);
  await app.press("id:notes-p-field-0");
  await app.waitUntil(() => !app.texts().includes("SHOW NOTES"));
});
