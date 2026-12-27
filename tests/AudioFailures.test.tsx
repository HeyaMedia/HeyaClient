import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import type { AudioIntent, AudioPlay } from "../api/music";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

// What the player shows when a song cannot open, and when a place is not saved.
// Audio.play is a stand-in here: the engine's own waiting is tested in Rust.

const opening = "/v1/play/audio";
type Request = { method: string; url: string; body?: string | null };
type Response = { status?: number; body?: unknown };
const item = (id: string, kind: string, title: string, extra: Partial<ServerItem> = {}) =>
  ({ id, kind, title, library_id: "records", children: 0, ...extra }) as ServerItem;
const song = (id: string, number: number, title: string) =>
  item(id, "track", title, { parent_id: "album", number, duration_ms: 240_000 });
const rows = [
  item("artist", "artist", "The Band", { children: 1 }),
  item("album", "album", "The Album", { parent_id: "artist", children: 3 }),
  song("first", 1, "First"),
  song("second", 2, "Second"),
  song("third", 3, "Third"),
];
const order = ["first", "second", "third"];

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
    context: { kind: "queue", id: null, purpose: null, revision: null },
    index,
    total: order.length,
    previous_id: order[index - 1] ?? null,
    next_id: order[index + 1] ?? null,
  };
}

/** Plays the first song. `handle` answers before the usual server does. */
async function playFirst(handle: (r: Request, path: string) => Response | undefined) {
  const played: string[] = [];
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    clock: {},
    modules: {
      "heya-native": {
        "Audio.available": true,
        "Audio.play": (track: { path: string }) => {
          played.push(/files\/(\w+)-file/.exec(track.path)![1]);
        },
      },
    },
    network: browseNetwork(
      { libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }], items: rows },
      (r: Request) => {
        const path = new URL(r.url).pathname;
        return handle(r, path) ?? (
          path === opening
            ? { status: 201, body: answer(JSON.parse(r.body!)) }
            : path === opening + "/order"
            ? { body: answer(JSON.parse(r.body!)) }
            : path.startsWith("/v1/playback/")
            ? { status: 204 }
            : undefined
        );
      },
    ),
  });
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs");
  await app.press("id:side-Songs");
  await app.waitFor("id:track-artist/album/first");
  await app.press("id:track-artist/album/first");
  return { app, played };
}

test("a ring on Play shows that a song opens, and no line moves the bar", async () => {
  const { app, played } = await playFirst(() => undefined);
  await app.waitUntil(() => played.length === 1);
  await app.clock!.runFor(500);
  await app.waitFor("id:audio-opening");
  expect(app.texts().some((text) => text.startsWith("Opening audio"))).toBe(false);
  // Pause ends the wait on screen.
  await app.press("id:play-pause");
  await app.waitFor("id:audio-opening", { state: "gone" });
});

test("a song that cannot play gives way to the next one with a toast", async () => {
  const { app, played } = await playFirst((r, path) =>
    path === opening && JSON.parse(r.body!).member === "first"
      ? { status: 422, body: { code: "encrypted" } }
      : undefined
  );
  await app.waitFor("text:Could not play First. This audio file is encrypted.");
  await app.waitUntil(() => played.includes("second"));
  expect(played).toEqual(["second"]);
});

test("when no song can play, the player stops, and Play tries again", async () => {
  let broken = true;
  const { app, played } = await playFirst((_, path) =>
    path === opening && broken ? { status: 422, body: { code: "not_playable" } } : undefined
  );
  await app.waitFor("text:Could not play Third. No audio file for this title passed inspection.");
  await app.waitFor("label:Play");
  expect(played).toEqual([]);
  broken = false;
  await app.press("id:play-pause");
  await app.waitUntil(() => played.length === 1);
  expect(played).toEqual(["third"]);
});

test("a place that is not saved says nothing and goes with the next report", async () => {
  const saves: { position: number }[] = [];
  const { app, played } = await playFirst((r, path) => {
    if (path !== "/v1/items/first/progress") return;
    saves.push(JSON.parse(r.body!));
    return saves.length === 1 ? { status: 503 } : { body: rows[2] };
  });
  await app.waitUntil(() => played.length === 1);
  await app.clock!.runFor(16_000);
  await app.fake("heya-native/media-session", "seek", [42]);
  await app.waitUntil(() => saves.length === 1);
  await app.clock!.runFor(1_000);
  expect(app.texts().some((text) => text.includes("save your place"))).toBe(false);
  expect(app.shows("id:toast")).toBe(false);
  await app.clock!.runFor(16_000);
  await app.fake("heya-native/media-session", "seek", [60]);
  await app.waitUntil(() => saves.length === 2);
  expect(saves.map((save) => save.position)).toEqual([42_000, 60_000]);
});

test("a start waits for a server that is away and plays when it is back", async () => {
  let away = true;
  let asked = 0;
  const { app, played } = await playFirst((_, path) => {
    if (path !== opening) return;
    asked++;
    return away ? { status: 503, body: { code: "server_error" } } : undefined;
  });
  await app.waitFor("id:start-ring");
  await app.clock!.runFor(1_100);
  await app.clock!.runFor(12_000);
  expect(asked).toBeGreaterThan(2);
  expect(app.shows("id:toast")).toBe(false);
  expect(app.shows("id:start-ring")).toBe(true);
  away = false;
  await app.clock!.runFor(5_000);
  await app.waitUntil(() => played.length === 1);
  expect(played).toEqual(["first"]);
  await app.waitFor("id:start-ring", { state: "gone" });
});

test("another song ends the wait for the first one", async () => {
  const asked: string[] = [];
  const { app, played } = await playFirst((r, path) => {
    if (path !== opening) return;
    const { member } = JSON.parse(r.body!);
    asked.push(member);
    return member === "first" ? { status: 503, body: { code: "server_error" } } : undefined;
  });
  await app.waitFor("id:start-ring");
  await app.press("id:track-artist/album/third");
  await app.waitUntil(() => played.length === 1);
  expect(played).toEqual(["third"]);
  const before = asked.length;
  await app.clock!.runFor(12_000);
  expect(asked.slice(before)).not.toContain("first");
  expect(app.shows("id:start-ring")).toBe(false);
});

test("a second press ends the wait", async () => {
  let asked = 0;
  const { app } = await playFirst((_, path) => {
    if (path !== opening) return;
    asked++;
    return { status: 503, body: { code: "server_error" } };
  });
  await app.waitFor("id:start-ring");
  await app.press("id:track-artist/album/first");
  const before = asked;
  await app.clock!.runFor(12_000);
  expect(asked).toBe(before);
});

test("a server that stays away is named in a popup", async () => {
  let away = true;
  const { app, played } = await playFirst((_, path) =>
    path === opening && away ? { status: 503, body: { code: "server_error" } } : undefined
  );
  await app.waitFor("id:start-ring");
  await app.clock!.runFor(30_000);
  await app.waitFor("id:playback-retry");
  expect(app.texts().some((text) => text.startsWith("Could not play First. "))).toBe(true);
  expect(app.shows("id:start-ring")).toBe(false);
  away = false;
  await app.press("id:playback-retry");
  await app.waitUntil(() => played.length === 1);
  expect(played).toEqual(["first"]);
});
