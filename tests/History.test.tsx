// The list of plays: where each came from, and the way to a month.
import { expect, open, test } from "nsh/test";
import type { Play } from "../api/plays";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const play = (id: string, title: string, at: string, extra: Partial<Play> = {}): Play => ({
  id,
  item_id: "t-" + id,
  kind: "track",
  title,
  artist_title: "Harbor",
  album_title: "Tides",
  artwork: {},
  source: "heya",
  device: "Laptop",
  started_at: at,
  played_ms: 200_000,
  duration_ms: 200_000,
  completed: true,
  ...extra,
});
const all = [
  play("p1", "Slack Water", "2026-12-20T18:00:00Z"),
  play("p2", "Ebb", "2026-12-02T18:00:00Z", { source: "listenbrainz", device: null }),
  play("p3", "Undertow", "2025-03-10T18:00:00Z", {
    source: "lastfm",
    device: null,
    item_id: null,
    album_title: null,
  }),
];

async function launch() {
  const network = browseNetwork({ libraries: [], items: [] });
  const key = Object.keys(network).find((k) => k.startsWith("GET "))!;
  const base = network[key]!;
  const asked: URLSearchParams[] = [];
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    storage: signedInStorage,
    network: {
      ...network,
      [key]: (r) => {
        const { pathname, searchParams: q } = new URL(r.url);
        const source = q.get("source");
        if (pathname === "/v1/profile/plays/months") {
          return {
            body: {
              months: [
                { month: "2026-12", plays: 2 },
                { month: "2025-03", plays: 1 },
              ],
              sources: ["heya", "listenbrainz", "lastfm"].map((s) => ({ source: s, plays: 1 })),
            },
          };
        }
        if (pathname !== "/v1/profile/plays") return base(r);
        asked.push(q);
        const until = q.get("until");
        const entries = all.filter((p) =>
          (!source || p.source === source) && (!until || p.started_at < until)
        );
        return { body: { entries, next: null } };
      },
    },
  });
  await app.press("id:settings");
  await app.press("id:side-History");
  await app.waitFor("id:play-p1");
  await app.waitFor("id:history-jump");
  return { app, asked };
}

test("each play names its device or the service it came from", async () => {
  const { app } = await launch();
  expect(app.accessibility("id:play-p1")?.name).toContain("Laptop");
  expect(app.accessibility("id:play-p2")?.name).toContain("From ListenBrainz");
  // A song that is not here has its name, but there is nothing to open.
  const outside = app.accessibility("id:play-p3")!;
  expect(outside.name).toContain("From Last.fm, Not in your library");
  expect(outside.name).not.toContain("Open");
});

test("the list shows one source, and starts at a chosen month", async () => {
  const { app, asked } = await launch();
  await app.press("id:history-source-listenbrainz");
  await app.waitUntil(() => !app.shows("id:play-p1"));
  expect(app.shows("id:play-p2")).toBe(true);
  expect(asked.at(-1)!.get("source")).toBe("listenbrainz");
  await app.press("id:history-source-all");
  await app.waitFor("id:play-p1");
  await app.press("id:history-jump");
  await app.press("text:2025");
  await app.press("text:March");
  await app.waitUntil(() => !app.shows("id:play-p1"));
  expect(app.shows("id:play-p3")).toBe(true);
  // Until the end of the month, by the reader's clock.
  expect(asked.at(-1)!.get("until")).toBe(new Date(2025, 3, 1).toISOString());
  expect(app.accessibility("id:history-jump")?.name).toBe("From March 2025");
});
