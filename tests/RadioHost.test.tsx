import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import type { AudioIntent, AudioPlay } from "../api/music";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

// The host speaks over the beginning of a song. The voice and the engine are stand-ins.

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

const town = { id: "7", name: "Seaside", region: "The Coast", country: "Nowhere" };

async function listen(
  host: { on: boolean },
  breaks: () => Response = () => ({ body: made }),
  sample: () => Response = () => ({ body: sampled }),
) {
  const samples: unknown[] = [];
  const saved: { voice: string | null }[] = [];
  const played: string[] = [];
  const volumes: number[] = [];
  const asked: unknown[] = [];
  let settings = {
    songs_from: 1,
    songs_to: 1,
    voice: "halo",
    language: null as string | null,
    voices: ["marin", "cedar", "halo", "claire"],
    voice_list: [
      { name: "marin", title: null, language: null, gender: "feminine", accent: null },
      { name: "cedar", title: null, language: null, gender: "masculine", accent: null },
      { name: "halo", title: null, language: "en", gender: "feminine", accent: "british" },
      { name: "claire", title: null, language: "fr", gender: null, accent: null },
    ],
    voice_fits: true,
    voice_chosen: null as string | null,
    voice_suggested: "halo",
    voice_problem: null as null | { voice: string; reason: string; message: string | null },
    character: "easy_going",
    characters: ["easy_going", "cheeky"],
    place: null as typeof town | null,
    ...host,
  };
  const app = await open("./support/RadioHostApp.tsx", {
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
      { libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }], items: rows },
      (r: Request) => {
        const path = new URL(r.url).pathname;
        if (path === "/v1/account/ai") {
          return { body: { on: true, may_use_history: false, state: "ready", tasks: ["host"] } };
        }
        if (path === "/v1/account/radio-host") {
          if (r.method === "PUT") {
            const change = JSON.parse(r.body!);
            saved.push(change);
            settings = {
              ...settings,
              ...change,
              voice: change.voice ?? "halo",
              voice_chosen: change.voice,
              voice_fits: !change.voice,
              place: change.place ? town : null,
            };
            if (change.voice === "voice_7") {
              settings.voice = "halo";
              settings.voice_problem = { voice: "voice_7", reason: "refused", message: "Denied." };
            } else settings.voice_problem = null;
          }
          return { body: settings };
        }
        if (path === "/v1/assistant/breaks") {
          asked.push(JSON.parse(r.body!));
          return breaks();
        }
        if (path === "/v1/assistant/places") return { body: { items: [town] } };
        if (path === "/v1/assistant/voices") {
          samples.push(JSON.parse(r.body!));
          return sample();
        }
        if (path === opening) return { status: 201, body: answer(JSON.parse(r.body!)) };
        if (path === opening + "/order") return { body: answer(JSON.parse(r.body!)) };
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
  return { app, played, volumes, asked, samples, saved, settings: () => settings };
}
const made = {
  id: "break",
  text: "That was First. Now comes Second.",
  url: "/v1/assistant/breaks/break/sound?ticket=" + "b".repeat(64),
  duration_ms: 6000,
  ai_voice: true,
};
const sampled = { ...made, id: "sample", text: "Hello from an AI voice." };

test("the host is asked while a song plays, and speaks over the next one", async () => {
  const { app, asked, played, volumes } = await listen({ on: true });
  // Not before the song comes to its end, as it may be skipped until then.
  await app.clock!.runFor(125_000);
  expect(asked).toEqual([]);
  await app.clock!.runFor(20_000);
  await app.waitUntil(() => asked.length === 1);
  expect(asked[0]).toEqual({ after: "first", before: "second", language: "en" });
  expect(app.shows("id:toast")).toBe(false);
  await app.fake("heya-native/media-session", "next");
  await app.waitUntil(() => played.includes("second"));
  await app.waitFor("text:Radio host (AI voice): That was First. Now comes Second.");
  const full = volumes.at(-1)!;
  // The music stays as it is until the voice can be heard.
  await app.clock!.runFor(1_000);
  expect(volumes.at(-1)).toBe(full);
  await app.clock!.runFor(4_000);
  expect(Math.round(volumes.at(-1)! / full * 100)).toBe(12);
  expect(app.shows("id:toast")).toBe(true);
  await app.clock!.runFor(7_500);
  expect(volumes.at(-1)).toBe(full);
  // The words go with the voice.
  expect(app.shows("id:toast")).toBe(false);
}, 30000);

test("the music goes on without a word when nothing was made", async () => {
  const { app, asked, played } = await listen(
    { on: true },
    () => ({ status: 409, body: { code: "host_resting" } }),
  );
  await app.clock!.runFor(180_000);
  await app.waitUntil(() => asked.length === 1);
  await app.fake("heya-native/media-session", "next");
  await app.waitUntil(() => played.includes("second"));
  await app.clock!.runFor(1_000);
  expect(app.shows("id:toast")).toBe(false);
}, 30000);

test("a skipped song costs nothing, and its break waits for the next one", async () => {
  const { app, asked, played } = await listen({ on: true });
  await app.clock!.runFor(100_000);
  await app.fake("heya-native/media-session", "next");
  await app.waitUntil(() => played.includes("second"));
  expect(asked).toEqual([]);
  await app.clock!.runFor(180_000);
  await app.waitUntil(() => asked.length === 1);
  expect(asked[0]).toEqual({ after: "second", before: "third", language: "en" });
}, 30000);

test("nothing is asked while the host is off", async () => {
  const { app, asked } = await listen({ on: false });
  await app.clock!.runFor(180_000);
  expect(asked).toEqual([]);
}, 30000);

/** Settings, AI, while a song plays. */
async function openVoices(app: Awaited<ReturnType<typeof listen>>["app"]) {
  await app.press("id:settings");
  await openArea(app, "AI");
  await app.waitFor("id:radio-host-try-marin");
}

test("a voice can be tried before the host is on, over the music", async () => {
  const { app, asked, samples, volumes } = await listen({ on: false });
  await app.clock!.runFor(4_000);
  await openVoices(app);
  const full = volumes.at(-1)!;
  await app.press("id:radio-host-try-cedar");
  await app.waitFor("text:Radio host (AI voice): Hello from an AI voice.");
  expect(samples).toEqual([{ voice: "cedar", language: "en", character: "easy_going" }]);
  await app.clock!.runFor(1_500);
  expect(Math.round(volumes.at(-1)! / full * 100)).toBe(12);
  // The same button stops it, and the music comes back.
  await app.press("id:radio-host-try-cedar");
  await app.clock!.runFor(2_500);
  expect(volumes.at(-1)).toBe(full);
  expect(app.shows("id:radio-host-words")).toBe(false);
  // Another voice takes the place of the first, and ends by itself.
  await app.press("id:radio-host-try-cedar");
  await app.waitUntil(() => samples.length === 2);
  await app.press("id:radio-host-try-marin");
  await app.waitUntil(() => samples.length === 3);
  await app.waitFor("id:radio-host-words");
  await app.clock!.runFor(9_000);
  expect(app.shows("id:radio-host-words")).toBe(false);
  expect(volumes.at(-1)).toBe(full);
  expect(asked).toEqual([]);
}, 30000);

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

test("the host gets a character, and a town for the weather", async () => {
  const { app, samples, settings } = await listen({ on: false });
  await openVoices(app);
  await app.press("id:radio-host-character-Cheeky");
  await app.waitUntil(() => settings().character === "cheeky");
  await app.press("id:radio-host-try-marin");
  await app.waitUntil(() => samples.length === 1);
  expect(samples[0]).toEqual({ voice: "marin", language: "en", character: "cheeky" });
  await app.type("id:weather-town-find", "Sea");
  await app.clock!.runFor(500);
  await app.waitFor("text:Seaside, The Coast, Nowhere");
  await app.press("id:weather-town-7");
  await app.waitFor("id:weather-town");
  expect(settings().place).toEqual(town);
  // Another setting keeps the town.
  await app.press("id:radio-host-character-Easy-going");
  await app.waitUntil(() => settings().character === "easy_going");
  expect(settings().place).toEqual(town);
  await app.press("id:weather-town-remove");
  await app.waitFor("id:weather-town-find");
  expect(settings().place).toBe(null);
}, 30000);

test("a break that would not end before the song is left out", async () => {
  const { app, asked, played } = await listen(
    { on: true },
    () => ({ body: { ...made, duration_ms: 232_000 } }),
  );
  await app.clock!.runFor(180_000);
  await app.waitUntil(() => asked.length === 1);
  await app.fake("heya-native/media-session", "next");
  await app.waitUntil(() => played.includes("second"));
  await app.clock!.runFor(3_000);
  expect(app.shows("id:toast")).toBe(false);
}, 30000);

test("any voice can be picked, and the suggested one comes back", async () => {
  const { app, saved } = await listen({ on: false });
  await openVoices(app);
  await app.waitFor("text:Fits the character");
  // A setting beside it does not turn the suggestion into a choice.
  await app.press("id:radio-host-character-Cheeky");
  await app.waitUntil(() => saved.length === 1);
  expect(saved[0]!.voice).toBe(null);
  // Voices for another language wait behind a button.
  expect(app.shows("id:radio-host-voice-claire")).toBe(false);
  await app.press("id:radio-host-voices-more");
  await app.press("id:radio-host-voice-claire");
  await app.waitUntil(() => saved.length === 2);
  expect(saved[1]!.voice).toBe("claire");
  // A name that nobody listed. The provider refuses it, so the suggested voice speaks.
  await app.type("id:radio-host-voice-name", " voice_7 ");
  await app.press("id:radio-host-voice-use");
  await app.waitUntil(() => saved.length === 3);
  expect(saved[2]!.voice).toBe("voice_7");
  await app.waitFor(
    "text:The AI provider refused voice_7. The provider said: Denied. Halo speaks instead.",
  );
  expect(app.shows("id:radio-host-voice-voice_7")).toBe(true);
  await app.press("id:radio-host-character-Easy-going");
  await app.waitUntil(() => saved.length === 4);
  expect(saved[3]!.voice).toBe("voice_7");
  await app.press("id:radio-host-voice-suggested");
  await app.waitUntil(() => saved.length === 5);
  expect(saved[4]!.voice).toBe(null);
}, 30000);

test("a refused voice says so in the provider's words", async () => {
  const { app, samples } = await listen(
    { on: false },
    undefined,
    () => ({ status: 409, body: { code: "voice_refused", value: "Session access denied." } }),
  );
  await openVoices(app);
  await app.type("id:radio-host-voice-name", "voice_7");
  await app.press("id:radio-host-try-typed");
  await app.waitFor(
    "text:The AI provider refused this voice. The provider said: Session access denied.",
  );
  expect(samples).toEqual([{ voice: "voice_7", language: "en", character: "easy_going" }]);
}, 30000);
