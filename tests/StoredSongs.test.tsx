// Music that plays on from this device's disk while the server is away. The
// engine and the store are stand-ins: heya-native tests the files themselves.
import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import type { AudioIntent, AudioPlay } from "../api/music";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

type Request = { url: string; body?: string | null };
type Track = {
  path: string;
  stored?: string;
  gainDb?: number;
  edges?: { endingStartMs: number; soundStartMs?: number };
  beats?: { start?: unknown; end?: { beatMs: number; loudMs: number; low: number[] } };
};
type Wanted = { item: string; file: string; url: string };

const item = (id: string, kind: string, title: string, extra: Partial<ServerItem> = {}) =>
  ({ id, kind, title, library_id: "records", children: 0, ...extra }) as ServerItem;
const order = ["one", "two", "three", "four"];
const rows = [
  item("artist", "artist", "The Band", { children: 1 }),
  item("album", "album", "The Album", { parent_id: "artist", children: 4 }),
  ...order.map((id, at) =>
    item(id, "track", "Song " + (at + 1), {
      parent_id: "album",
      number: at + 1,
      duration_ms: 240_000,
    })
  ),
];

function answer(input: AudioIntent): AudioPlay {
  const id = input.member ?? input.item;
  const index = order.indexOf(id);
  return {
    item: rows.find((row) => row.id === id)!,
    file_id: id + "-file",
    chapter: null,
    playback: {
      id: id + "-session",
      url: "/v1/files/" + id + "-file/content?ticket=" + "a".repeat(64),
      expires_in_seconds: 14400,
      markers: [],
      plan: {
        action: "direct",
        container: "flac",
        video_codec: "",
        audio_codec: "flac",
        copy_audio: true,
        channels: 2,
        height: 0,
        kbps: 900,
        duration_ms: 240_000,
        tone_map: false,
        deinterlace: false,
        reasons: [],
        workload: "none",
      },
    },
    position_ms: 0,
    file_position_ms: 0,
    audible: {},
    // Only its end has a steady beat.
    beats: { end: { beat_ms: 500, bar_ms: 120_000, low: [100], all: [110], loud_ms: 170_000 } },
    edges: {
      opening: [0, 120],
      ending: [120, 0],
      ending_start_ms: 180_000,
      length_ms: 240_000,
      sound_start_ms: 90,
    },
    context: { kind: "queue", id: null, purpose: null, revision: null },
    index,
    total: order.length,
    previous_id: order[index - 1] ?? null,
    next_id: order[index + 1] ?? null,
  };
}

/** Plays the first song. `disk` names the song that is on disk. */
async function playFirst(disk: string) {
  const played: Track[] = [];
  const queued: Track[] = [];
  const asked: string[][] = [];
  const fades: unknown[][] = [];
  let wanted: Wanted[] = [];
  const server = { away: false };
  const path = (id: string) => "/disk/" + id + "-file-0";
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    clock: {},
    modules: {
      "heya-native": {
        "Audio.available": true,
        "Audio.play": (track: Track) => void played.push(track),
        "Audio.queueNext": (track: Track | null) => {
          if (track) queued.push(track);
        },
        "Audio.setCrossfade": (...fade: unknown[]) => void fades.push(fade),
        "SongStore.open": true,
        "SongStore.close": () => {},
        "SongStore.setLimit": () => {},
        "SongStore.retry": () => {},
        "SongStore.used": () => {},
        "SongStore.listens": [],
        "SongStore.listen": () => {},
        "SongStore.sent": () => {},
        "SongStore.want": (songs: Wanted[]) => {
          wanted = songs;
        },
        // Values, since a function's answer would reach the app as a promise.
        "SongStore.file": { path: path(disk), sizeBytes: 1000 },
        "SongStore.find": [{
          item: disk,
          file: disk + "-file",
          kbps: 0,
          version: "v1",
          sizeBytes: 1000,
          url: path(disk),
          durationMs: 240_000,
          trackGainDb: -6,
        }],
      },
    },
    network: browseNetwork(
      { libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }], items: rows },
      (r: Request) => {
        const route = new URL(r.url).pathname;
        if (server.away) return { error: "The server is away" };
        if (route === "/v1/play/audio") return { status: 201, body: answer(JSON.parse(r.body!)) };
        if (route === "/v1/play/audio/order") return { body: answer(JSON.parse(r.body!)) };
        if (route === "/v1/songs/analyze") {
          const { items } = JSON.parse(r.body!) as { items: { id: string }[] };
          asked.push(items.map(({ id }) => id));
          return {
            body: {
              songs: items.map(({ id }) => ({
                id,
                file_id: id + "-file",
                loudness: { mode: "track", gain_db: -4, album: {}, track: {}, peak_limited: false },
                audible: { start_ms: 0, end_ms: 230_000 },
                pending: false,
              })),
            },
          };
        }
        if (route === "/v1/play/audio/prepare") {
          const { items } = JSON.parse(r.body!) as { items: { item_id: string }[] };
          return {
            body: {
              items: items.map(({ item_id }) => ({
                item_id,
                status: "ready",
                file_id: item_id + "-file",
                version: "v1",
                size_bytes: 1000,
                kbps: 900,
                url: "/v1/files/" + item_id + "-file/content",
                duration_ms: 240_000,
              })),
            },
          };
        }
        return route.startsWith("/v1/playback/") ? { status: 204 } : undefined;
      },
    ),
  });
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs");
  await app.press("id:side-Songs");
  await app.waitFor("id:track-artist/album/one");
  await app.press("id:track-artist/album/one");
  await app.waitUntil(() => played.length === 1);
  return { app, played, queued, asked, fades, server, wanted: () => wanted };
}

test("the playing song and the next ones are kept, and the engine reads them from disk", async () => {
  const { app, played, wanted } = await playFirst("one");
  expect(played[0].path).toContain("/v1/files/one-file/content?ticket=");
  expect(played[0].stored).toBe("/disk/one-file-0");
  await app.clock!.runFor(2_000);
  await app.waitUntil(() => wanted().length === 4);
  expect(wanted().map((song) => song.item)).toEqual(order);
  expect(wanted()[1].url).toBe("/v1/files/two-file/content");
});

test("without the server, Next plays the nearest song on disk", async () => {
  const { app, played, server } = await playFirst("three");
  server.away = true;
  await app.press("id:next-item");
  await app.waitUntil(() => played.length === 2);
  expect(played[1].path).toBe("/disk/three-file-0");
  expect(played[1].gainDb).toBe(-6);
  await app.waitFor("id:audio-offline");
  expect(app.texts().some((text) => text.startsWith("Could not"))).toBe(false);
});

test("the server is asked once to measure the songs ahead", async () => {
  const { app, asked } = await playFirst("one");
  await app.clock!.runFor(5_000);
  expect(asked).toEqual([["two", "three", "four"]]);
});

test("the engine gets how a song begins and ends, and MixRamp is on without a setting", async () => {
  const { played, fades } = await playFirst("one");
  expect(played[0].edges?.endingStartMs).toBe(180_000);
  expect(played[0].edges?.soundStartMs).toBe(90);
  expect(played[0].beats?.end).toMatchObject({ beatMs: 500, loudMs: 170_000, low: [100] });
  expect(played[0].beats?.start == null).toBe(true);
  expect(fades.at(-1)).toEqual([0, false, true, false]);
});
