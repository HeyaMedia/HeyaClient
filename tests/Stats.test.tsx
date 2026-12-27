// Statistics of what the listener played, in Settings and in Music.
import { expect, open, test } from "nsh/test";
import type { PlayStats } from "../api/stats";
import type { ServerItem } from "../api/library";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

const item = (id: string, kind: string, title: string, extra: Partial<ServerItem> = {}) =>
  ({ id, library_id: "records", kind, title, children: 0, ...extra }) as ServerItem;
const day = (ago: number) => {
  const at = new Date();
  at.setDate(at.getDate() - ago);
  return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0"))
    .join("-");
};
const minutes = (n: number) => n * 60_000;

const years = [
  { year: 2026, plays: 234, played_ms: minutes(2030) },
  { year: 2025, plays: 1, played_ms: minutes(4) },
];

/** As the server answers: the numbers, or how the songs sound, or both. */
function stats(query: URLSearchParams): PlayStats {
  const all = everything(query);
  const part = query.get("part");
  if (part === "labels") {
    return {
      ...all,
      totals: [],
      spans: [],
      hours: [],
      top: [],
      years: [],
      labels: all.labels.filter((l) => l.kind !== "device"),
    };
  }
  return part ? { ...all, labels: all.labels.filter((l) => l.kind === "device") } : all;
}

function everything(query: URLSearchParams): PlayStats {
  const music = query.get("group") === "music";
  const empty = query.get("days") === "7";
  if (empty) {
    return {
      since: "2026-11-02T10:00:00Z",
      span: "day",
      totals: [],
      spans: [],
      hours: [],
      top: [],
      labels: [],
      years,
      streak: 0,
      longest_streak: 6,
    };
  }
  const total = (
    group: "music" | "movies" | "tv",
    plays: number,
    played: number,
    before: number,
  ) => ({
    group,
    plays,
    played_ms: minutes(played),
    titles: Math.ceil(plays / 2),
    previous_plays: Math.ceil(plays * 0.8),
    previous_ms: minutes(before),
    plays_outside: group === "music" ? 12 : 0,
  });
  const label = (kind: PlayStats["labels"][number]["kind"]) => (row: [string, number]) => ({
    kind,
    name: row[0],
    value: row[1],
  });
  return {
    since: "2026-11-02T10:00:00Z",
    span: "day",
    totals: [
      total("music", 212, 840, 700),
      ...(music ? [] : [total("movies", 4, 430, 500), total("tv", 18, 760, 300)]),
    ],
    spans: Array.from({ length: 28 }, (_, i) => ({
      date: day(27 - i),
      group: "music" as const,
      played_ms: i % 6 === 4 ? 0 : minutes(20 + 55 * Math.abs(Math.sin(i * 1.7))),
    })).filter((s) => s.played_ms),
    hours: Array.from({ length: 7 * 24 }, (_, i) => ({
      weekday: Math.floor(i / 24) + 1,
      hour: i % 24,
      played_ms: i % 24 > 6 && (i * 7) % 5 ? minutes((i % 24) * ((i * 13) % 7)) : 0,
    })).filter((h) => h.played_ms),
    top: [
      { kind: "artist", id: "a1", plays: 96, played_ms: minutes(410) },
      { kind: "artist", id: "a2", plays: 31, played_ms: minutes(120) },
      { kind: "album", id: "al1", plays: 61, played_ms: minutes(250) },
      { kind: "track", id: "t1", plays: 22, played_ms: minutes(98) },
      { kind: "track", id: "t2", plays: 1, played_ms: minutes(4) },
      ...(music ? [] : [{ kind: "movie" as const, id: "m1", plays: 0, played_ms: minutes(70) }]),
    ],
    labels: [
      ...([["Symphonic Metal", minutes(420)], ["Folk Metal", minutes(130)], [
        "Ambient",
        minutes(60),
      ]] as [
        string,
        number,
      ][]).map(label("style")),
      ...([["mood_aggressive", 0.71], ["voice", 0.64], ["mood_relaxed", 0.22]] as [
        string,
        number,
      ][])
        .map(label("mood")),
      ...([["120", minutes(300)], ["60", minutes(80)], ["180", minutes(20)]] as [string, number][])
        .map(label("tempo")),
      ...([["Living room", minutes(900)], ["Laptop", minutes(300)]] as [string, number][])
        .map(label("device")),
    ],
    years,
    streak: 3,
    longest_streak: 6,
  };
}

const catalog = (extra: Partial<Catalog> = {}): Catalog => ({
  libraries: [
    { id: "records", name: "Records", kind: "music", roots: 1 },
    { id: "films", name: "Films", kind: "movies", roots: 1 },
  ],
  items: [
    item("a1", "artist", "Nightwish", { children: 1 }),
    item("al1", "album", "Once", { parent_id: "a1", year: 2004, children: 2 }),
    item("t1", "track", "Dark Chest of Wonders", {
      parent_id: "al1",
      number: 1,
      creator: "Nightwish",
    }),
    item("t2", "track", "Wish I Had an Angel", {
      parent_id: "al1",
      number: 2,
      creator: "Nightwish",
    }),
    item("a2", "artist", "Harbor", { children: 0 }),
    item("m1", "movie", "Arrival", { library_id: "films", year: 2016 }),
  ],
  stats,
  ...extra,
});
const shown = (c: Catalog, width = 1440, height = 1000) =>
  open("../App.tsx", { width, height, storage: signedInStorage, network: browseNetwork(c) });

test("Settings shows what the account played", async () => {
  const app = await shown(catalog());
  await app.press("id:settings");
  await openArea(app, "Statistics");
  await app.waitFor("id:stats-timeline");
  expect(app.texts()).toContain("33 hr 50 min");
  expect(app.texts()).toContain("+35% on the 12 months before");
  expect(app.accessibility("id:stats-artist-a1")?.name).toBe("Nightwish, 96 plays");
  // A movie nobody finished shows its time instead of plays.
  expect(app.accessibility("id:stats-movie-m1")?.name).toBe("Arrival, 1 hr 10 min");
  await app.press("id:stats-artist-a1");
  await app.wait(50);
  expect(app.shows("id:stats-timeline")).toBe(false);
});

test("A period without plays says so, and the choice changes the request", async () => {
  const asked: string[] = [];
  const app = await shown(catalog({
    stats: (query) => {
      if (query.get("part") === "numbers") {
        asked.push((query.get("year") ?? query.get("days")) + "/" + query.get("group"));
      }
      return stats(query);
    },
  }));
  await app.press("id:settings");
  await openArea(app, "Statistics");
  await app.waitFor("id:stats-timeline");
  await app.press("id:filter-kind-music");
  await app.wait(100);
  await app.press("id:filter-period-0");
  await app.wait(100);
  expect(app.shows("id:stats-quiet")).toBe(true);
  await app.press("id:stats-year");
  await app.press("text:2025");
  await app.waitFor("id:stats-timeline");
  expect(asked).toEqual(["365/null", "365/music", "7/music", "2025/music"]);
  expect(app.accessibility("id:stats-year")?.name).toBe("Year: 2025");
});

test("Music shows only music", async () => {
  const app = await shown(catalog());
  await app.press("id:tab-Music");
  await app.press("id:side-My sound");
  await app.waitFor("id:stats-moods");
  expect(app.texts()).toContain("71%");
  expect(app.shows("id:stats-top-movie")).toBe(false);
});

test("An empty year opens on all time, and a chosen empty year stays", async () => {
  const app = await shown(catalog({
    stats: (query) => {
      if (query.get("days") === "365") query.set("days", "7");
      return stats(query);
    },
  }));
  await app.press("id:tab-Music");
  await app.press("id:side-My sound");
  await app.waitFor("id:stats-timeline");
  await app.press("id:filter-period-2");
  await app.waitFor("id:stats-quiet");
});

test("What is not in the library has its name and nothing to press", async () => {
  const app = await shown(catalog({
    stats: (query) => {
      const all = stats(query);
      if (query.get("part") === "labels") return all;
      const outside = { ...all.top[0]!, id: null, title: "Moonsorrow" };
      return { ...all, top: [outside, ...all.top] };
    },
  }));
  await app.press("id:tab-Music");
  await app.press("id:side-My sound");
  await app.waitFor("id:stats-artist-a1");
  expect(app.texts()).toContain("Moonsorrow");
  expect(app.texts()).toContain("Not in your library");
  expect(app.texts().some((t) => t.includes("12 not in your library"))).toBe(true);
  expect(app.shows("id:stats-artist-null")).toBe(false);
});

test("The numbers do not wait for how the songs sound", async () => {
  const c = catalog();
  const network = browseNetwork(c);
  const key = Object.keys(network).find((k) => k.startsWith("GET "))!;
  const base = network[key]!;
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    storage: signedInStorage,
    network: {
      ...network,
      [key]: (r) => r.url.includes("part=labels") ? { status: 500, body: {} } : base(r),
    },
  });
  await app.press("id:tab-Music");
  await app.press("id:side-My sound");
  await app.waitFor("id:stats-artist-a1");
  await app.wait(100);
  expect(app.shows("id:stats-moods")).toBe(false);
});
