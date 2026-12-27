import { expect, open, test } from "nsh/test";
import type { ServerItem } from "./api/library";
import type { AudioIntent, AudioPlay } from "./api/music";
import { browseNetwork } from "./fixtures/browse";
import { signedInStorage } from "./fixtures/server";
import { openArea } from "./testing/settings";

// The host speaks over the beginning of a song. The voice and the engine are stand-ins.

const opening = "/v1/play/audio";
type Request = { method: string; url: string; body?: string | null };
type Response = { status?: number; body?: unknown };
const item = (
  id: string,
  kind: string,
  title: string,
  extra: Partial<ServerItem> = {},
) =>
  ({
    id,
    kind,
    title,
    library_id: "records",
    children: 0,
    ...extra,
  }) as ServerItem;
const song = (id: string, number: number, title: string) =>
  item(id, "track", title, {
    parent_id: "album",
    number,
    duration_ms: 240_000,
  });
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

async function listen(
  host: { on: boolean },
  breaks: () => Response = () => ({ body: made }),
  sample: () => Response = () => ({ body: sampled }),
) {
  const samples: unknown[] = [];
  const played: string[] = [];
  const volumes: number[] = [];
  const asked: unknown[] = [];
  let settings = {
    songs_from: 1,
    songs_to: 1,
    voice: "marin",
    language: null as string | null,
    voices: ["marin", "cedar"],
    ...host,
  };
  const app = await open("./testing/RadioHostApp.tsx", {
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
        "Audio.setVolume": (volume: number) => {
          volumes.push(volume);
        },
      },
    },
    network: browseNetwork(
      {
        libraries: [{
          id: "records",
          name: "Records",
          kind: "music",
          roots: 1,
        }],
        items: rows,
      },
      (r: Request) => {
        const path = new URL(r.url).pathname;
        if (path === "/v1/account/ai") {
          return {
            body: {
              on: true,
              may_use_history: false,
              state: "ready",
              tasks: ["host"],
            },
          };
        }
        if (path === "/v1/account/radio-host") {
          if (r.method === "PUT") {
            settings = { ...settings, ...JSON.parse(r.body!) };
          }
          return { body: settings };
        }
        if (path === "/v1/assistant/breaks") {
          asked.push(JSON.parse(r.body!));
          return breaks();
        }
        if (path === "/v1/assistant/voices") {
          samples.push(JSON.parse(r.body!));
          return sample();
        }
        if (path === opening) {
          return { status: 201, body: answer(JSON.parse(r.body!)) };
        }
        if (path === opening + "/order") {
          return { body: answer(JSON.parse(r.body!)) };
        }
        return path.startsWith("/v1/playback/") ? { status: 204 } : undefined;
      },
    ),
  });
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs");
  await app.press("id:side-Songs");
  await app.waitFor("id:track-artist/album/first");
  await app.press("id:track-artist/album/first");
  await app.waitUntil(() => played.length === 1);
  return { app, played, volumes, asked, samples };
}
const made = {
  id: "break",
  text: "That was First. Now comes Second.",
  url: "/v1/assistant/breaks/break/sound?ticket=" + "b".repeat(64),
  duration_ms: 6000,
  ai_voice: true,
};
const sampled = { ...made, id: "sample", text: "Hello from an AI voice." };

test(
  "the host is asked while a song plays, and speaks over the next one",
  async () => {
    const { app, asked, played, volumes } = await listen({ on: true });
    await app.clock!.runFor(5_000);
    expect(asked).toEqual([]);
    await app.clock!.runFor(5_000);
    await app.waitUntil(() => asked.length === 1);
    expect(asked[0]).toEqual({
      after: "first",
      before: "second",
      language: "en",
    });
    expect(app.shows("id:toast")).toBe(false);
    await app.fake("heya-native/media-session", "next");
    await app.waitUntil(() => played.includes("second"));
    await app.waitFor(
      "text:Radio host (AI voice): That was First. Now comes Second.",
    );
    const full = volumes.at(-1)!;
    // The music stays as it is until the voice can be heard.
    await app.clock!.runFor(1_000);
    expect(volumes.at(-1)).toBe(full);
    await app.clock!.runFor(4_000);
    expect(Math.round(volumes.at(-1)! / full * 100)).toBe(12);
    expect(app.shows("id:toast")).toBe(true);
    await app.clock!.runFor(5_500);
    expect(volumes.at(-1)).toBe(full);
    // The words go with the voice.
    expect(app.shows("id:toast")).toBe(false);
  },
  30000,
);

test("the music goes on without a word when nothing was made", async () => {
  const { app, asked, played } = await listen(
    { on: true },
    () => ({ status: 409, body: { code: "host_resting" } }),
  );
  await app.clock!.runFor(10_000);
  await app.waitUntil(() => asked.length === 1);
  await app.fake("heya-native/media-session", "next");
  await app.waitUntil(() => played.includes("second"));
  await app.clock!.runFor(1_000);
  expect(app.shows("id:toast")).toBe(false);
}, 30000);

test("nothing is asked while the host is off", async () => {
  const { app, asked } = await listen({ on: false });
  await app.clock!.runFor(20_000);
  expect(asked).toEqual([]);
}, 30000);

/** Settings, AI, For me, while a song plays. */
async function openVoices(app: Awaited<ReturnType<typeof listen>>["app"]) {
  await app.press("id:settings");
  await openArea(app, "AI");
  await app.waitFor("id:radio-host-try-marin");
}

test(
  "a voice can be tried before the host is on, over quieter music",
  async () => {
    const { app, asked, samples, volumes } = await listen({ on: false });
    await app.clock!.runFor(4_000);
    await openVoices(app);
    const full = volumes.at(-1)!;
    await app.press("id:radio-host-try-cedar");
    await app.waitFor("text:Radio host (AI voice): Hello from an AI voice.");
    expect(samples).toEqual([{ voice: "cedar", language: "en" }]);
    await app.clock!.runFor(1_500);
    expect(Math.round(volumes.at(-1)! / full * 100)).toBe(12);
    // The same button stops it, and the music comes back.
    await app.press("id:radio-host-try-cedar");
    await app.clock!.runFor(1_500);
    expect(volumes.at(-1)).toBe(full);
    expect(app.shows("id:toast")).toBe(false);
    // Another voice takes the place of the first, and ends by itself.
    await app.press("id:radio-host-try-cedar");
    await app.waitUntil(() => samples.length === 2);
    await app.press("id:radio-host-try-marin");
    await app.waitUntil(() => samples.length === 3);
    await app.waitFor("id:toast");
    await app.clock!.runFor(8_000);
    expect(app.shows("id:toast")).toBe(false);
    expect(volumes.at(-1)).toBe(full);
    expect(asked).toEqual([]);
  },
  30000,
);

test("a voice that cannot be made says why", async () => {
  const { app, volumes } = await listen(
    { on: false },
    undefined,
    () => ({ status: 409, body: { code: "limit_reached" } }),
  );
  await app.clock!.runFor(4_000);
  await openVoices(app);
  const full = volumes.at(-1)!;
  await app.press("id:radio-host-try-marin");
  await app.waitFor("text:This server has used its money for AI this month.");
  expect(volumes.at(-1)).toBe(full);
}, 30000);
