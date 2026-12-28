// What needs attention in the activity menu: one notice for a kind, and a way that helps.
import { expect, open, test } from "nsh/test";
import { origin, signedInStorage } from "../fixtures/server";

const library = "44444444-4444-4444-8444-444444444444";
const entry = (id: string, kind: string, more = {}) => ({
  id,
  kind,
  category: "audio",
  state: "failed",
  library_id: library,
  started_at: null,
  finished_at: "2026-12-28T10:00:00Z",
  counts: null,
  ...more,
});
const song = {
  id: null,
  title: "Harbor",
  artist: "The Paper Boats",
  album: "Low Tide",
  album_id: null,
  file_id: "f-1",
  library_path_id: "p-1",
  path: "The Paper Boats/Low Tide/01 - Harbor.flac",
  result: "unreadable",
  decoded_ms: 29_000,
  duration_ms: 203_000,
  reason: "invalid sync code",
  noted_at: "2026-12-28T10:00:00Z",
};

test("failed jobs and damaged songs are one notice each, and lead somewhere", async () => {
  const said = [JSON.stringify({
    type: "activity",
    active: [],
    recent: [
      entry("11", "track_loudness"),
      entry("12", "track_loudness"),
      entry("13", "track_loudness"),
      entry("unmeasured_songs:" + library, "unmeasured_songs", { total: 47 }),
    ],
  })];
  const app = await open("./support/ActivityApp.tsx", {
    platform: "macos",
    width: 900,
    height: 900,
    clock: {},
    storage: signedInStorage,
    network: {
      ["GET " + origin + "/*"]: (r) =>
        new URL(r.url).pathname.endsWith("/unmeasured-songs")
          ? { body: { total: 1, songs: [song] } }
          : { status: 404, body: { code: "not_found" } },
      ["POST " + origin + "/*"]: { status: 204 },
      "GET http://socket.test/lines": () => ({ body: said.join("\n") }),
      "POST http://socket.test/lines": { status: 204 },
    },
  });
  for (let i = 0; i < 6; i++) await app.clock!.runFor(1000);
  // The list says how much of a song is left.
  await app.waitFor("text:Harbor");
  await app.waitFor("text:0:29 of 3:23");
  await app.waitFor("text:invalid sync code");

  await app.press("id:server-activity-failed");
  await app.waitFor("text:47 songs could not be measured");
  await app.waitFor("text:Measure loudness failed ×3");
  await app.press("id:server-activity-retry-11");
  await app.clock!.runFor(1000);
  const sent = app.requests().filter((r) => r.method === "POST" && r.url.includes("/jobs/"));
  expect(sent.map((r) => r.url.match(/jobs\/(\d+)/)?.[1])).toEqual(["11", "12", "13"]);

  await app.press("id:server-activity-damaged");
  await app.waitFor("text:At " + library + " issues");
});
