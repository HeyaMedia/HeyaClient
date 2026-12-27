import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import type { AudioIntent, AudioPlay } from "../api/music";
import { browseAnswer, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const opening = "/v1/play/audio";
const ops = "/v1/profile/queue/ops";
const slow = { timeout: 15000 };
type Request = { method: string; url: string; body?: string | null };
type Response = { status?: number; body?: unknown };
const item = (id: string, kind: string, title: string, parent_id?: string): ServerItem => ({
  id,
  kind,
  title,
  parent_id,
  library_id: "records",
  children: kind === "track" ? 0 : 1,
});
const rows = [
  item("artist", "artist", "The Band"),
  item("album", "album", "The Album", "artist"),
  { ...item("first", "track", "First", "album"), number: 1, duration_ms: 240_000 },
  { ...item("second", "track", "Second", "album"), number: 2, duration_ms: 240_000 },
];

function play(input: AudioIntent): AudioPlay {
  const member = input.member ?? input.item;
  const first = member === "first";
  const file = member + "-file";
  return {
    item: rows.find((row) => row.id === member)!,
    file_id: file,
    chapter: null,
    playback: {
      id: member + "-session",
      url: "/v1/files/" + file + "/content?ticket=" + "a".repeat(64),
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
    index: first ? 0 : 1,
    total: 2,
    previous_id: first ? null : "first",
    next_id: first ? "second" : null,
  };
}

async function player(
  handle: (r: Request, path: string, catalog: Catalog) => Response | undefined,
  output = false,
) {
  const catalog: Catalog = {
    libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
    items: rows,
  };
  const route = (r: Request) => {
    const path = new URL(r.url).pathname;
    return handle(r, path, catalog) ?? browseAnswer(catalog, r) ?? (
      path === opening
        ? { status: 201, body: play(JSON.parse(r.body!)) }
        : path === opening + "/order"
        ? { body: play(JSON.parse(r.body!)) }
        : path.startsWith("/v1/playback/")
        ? { status: 204 }
        : { status: 404 }
    );
  };
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    ...(output
      ? { modules: { "heya-native": { "Audio.available": true, "Audio.play": () => {} } } }
      : {}),
    network: Object.fromEntries(
      ["GET", "POST", "PUT", "PATCH", "DELETE"].map((
        method,
      ) => [method + " " + origin + "/*", route]),
    ),
  });
  await app.waitFor("id:tab-Music", slow);
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs", slow);
  await app.press("id:side-Songs");
  await app.waitFor("id:track-artist/album/first", slow);
  await app.press("id:track-artist/album/first");
  return app;
}

test(
  "changed audio files and unavailable transcodes say why and go on to the next song",
  async () => {
    for (
      const [status, code, message] of [
        [
          409,
          "rescan_required",
          "The audio file changed on the server. Try again once the library has been scanned.",
        ],
        [
          503,
          "transcoder_unavailable",
          "The server cannot convert this audio right now. Try again in a moment.",
        ],
      ] as const
    ) {
      const members: string[] = [];
      const app = await player((r, path) => {
        if (path !== opening) return;
        const { member } = JSON.parse(r.body!);
        members.push(member);
        return member === "first" ? { status, body: { code } } : undefined;
      }, true);
      await app.waitFor("text:Could not play First. " + message, slow);
      await app.waitUntil(() => members.includes("second"), slow);
      expect(members.filter((member) => member === "first").length).toBe(1);
      app.dispose();
    }
  },
  60000,
);

test("a full stream limit keeps the song, and Play asks for it again", async () => {
  const members: string[] = [];
  let full = true;
  const app = await player((r, path) => {
    if (path !== opening) return;
    members.push(JSON.parse(r.body!).member);
    return full ? { status: 409, body: { code: "stream_limit" } } : undefined;
  }, true);
  await app.waitUntil(
    () => app.texts().some((t) => t.startsWith("Could not play First. This account already plays")),
    slow,
  );
  await app.wait(500);
  expect(members).toEqual(["first"]);
  full = false;
  await app.press("id:play-pause");
  await app.waitUntil(() => members.length === 2, slow);
  expect(members).toEqual(["first", "first"]);
});

test("a failed ticket DELETE does not block the next audio request", async () => {
  let deletes = 0;
  const members: string[] = [];
  const app = await player((r, path) => {
    if (path === opening) members.push(JSON.parse(r.body!).member);
    if (path === "/v1/playback/first-session" && r.method === "DELETE") {
      deletes++;
      return { status: 503, body: { code: "server_error" } };
    }
  });
  await app.waitUntil(() => deletes === 1, slow);
  await app.press("id:next-item");
  await app.waitUntil(() => members.includes("second"), slow);
  expect(members).toEqual(["first", "second"]);
  expect(deletes).toBe(1);
});

test(
  "retrying a queue selection handles a failed resolve without resending the confirmed edit",
  async () => {
    let selects = 0;
    let reconciled = false;
    let resolves = 0;
    const members: string[] = [];
    const app = await player((r, path, catalog) => {
      if (path === opening) members.push(JSON.parse(r.body!).member);
      if (path === "/v1/browse/resolve" && JSON.parse(r.body!).ids.includes("missing")) {
        if (++resolves === 1) return { status: 503, body: { code: "server_error" } };
      }
      if (path === "/v1/profile/queue" && selects === 1) reconciled = true;
      if (path === ops && JSON.parse(r.body!).op === "select") {
        if (++selects === 1) return { status: 503, body: { code: "server_error" } };
        const state = catalog.profile!.queue.active as { items: string[] };
        state.items.push("missing");
      }
    });
    await app.waitFor("text:Audio playback needs a desktop audio output.", slow);
    await app.press("id:next-item");
    // Only creates can be replayed automatically. An unconfirmed selection
    // rereads the queue before the listener tries Next again.
    await app.waitUntil(() => reconciled, slow);
    expect(selects).toBe(1);
    expect(members).toEqual(["first"]);
    await app.press("id:next-item");
    await app.waitUntil(() => resolves === 1, slow);
    expect(members).toEqual(["first"]);
    // The edit succeeded, so resume that saved queue after resolution failed.
    await app.press("id:stop");
    await app.waitFor("label:Resume queue", slow);
    await app.press("label:Resume queue");
    await app.waitUntil(() => members.includes("second"), slow);
    expect(selects).toBe(2);
    expect(resolves).toBe(2);
  },
  60000,
);
