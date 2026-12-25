// The queue panel and the music speed. The sample library plays on the
// fixture clock; a signed-in server plays through ServerAudio, here with a
// stand-in for the native engine.
import { expect, open, test } from "nsh/test";
import type { MediaSource, ServerItem } from "./api/library";
import { browseNetwork } from "./fixtures/browse";
import { signedInStorage } from "./fixtures/server";
import { albumQueue, albums } from "./library";
import { choose, isOn } from "./testing/menu";

const wide = {
  width: 1360,
  height: 890,
  platform: "macos" as const,
  storage: { "heya.mode": "fixtures" },
};
const zanmu = albums.find((a) => a.album.id === "ado-zanmu")!;
const tracks = albumQueue(zanmu.artist, zanmu.album);

function skipModuleStandIns(error: unknown) {
  if ((error as { code?: string })?.code !== "ERR_NSH_TEST_UNSUPPORTED") throw error;
  console.log(
    "Skipping music rate command checks because module stand-ins require the headless harness.",
  );
  return undefined;
}

async function playAlbum(app: Awaited<ReturnType<typeof open>>) {
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
}

// Each row's remove button names its song.
const upcoming = (app: Awaited<ReturnType<typeof open>>, n: number) =>
  Array.from({ length: n }, (_, i) => app.accessibility("id:queue-remove-" + i)?.name);
const named = (...indexes: number[]) =>
  indexes.map((i) => "Remove " + tracks[i].title + " from the queue");

test("upcoming songs move by drag or by the row menu", async () => {
  const app = await open("./App.tsx", { ...wide, clock: {} });
  await playAlbum(app);
  await app.press("id:open-queue");
  expect(upcoming(app, 3)).toEqual(named(1, 2, 3));
  // A dragged song takes the place of the one it lands on.
  await app.drag("id:queue-drag-2", "id:queue-row-0");
  expect(upcoming(app, 3)).toEqual(named(3, 1, 2));
  await app.press("id:queue-next-2");
  expect(upcoming(app, 3)).toEqual(named(2, 3, 1));
  expect(app.texts()).toContain("Queued to play next");
  await app.rightClick("id:queue-row-0");
  expect(app.shows("id:action-Move up")).toBe(false);
  await app.press("id:action-Move down");
  expect(upcoming(app, 3)).toEqual(named(3, 2, 1));
  expect(app.texts()).toContain("Moved " + tracks[2].title + " down");
  // The playing song stays first.
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
  await app.press("id:next-item");
  expect(app.accessibility("id:queue-remove-0")?.name).toBe(named(2)[0]);
});

test("the music dock switches tabs, closes on navigation, and stays open when pinned", async () => {
  const app = await open("./App.tsx", { ...wide, clock: {} });
  await playAlbum(app);
  await app.press("id:open-queue");
  expect(app.shows("id:music-dock")).toBe(true);
  expect(app.shows("id:queue-love-now")).toBe(true);
  expect(app.shows("id:queue-love-0")).toBe(true);
  await app.press("id:open-lyrics");
  expect(app.accessibility("id:music-dock-lyrics")?.selected).toBe(true);
  expect(app.texts()).toContain("No lyrics are available for this song.");
  await app.press("id:open-lyrics");
  expect(app.shows("id:music-dock")).toBe(false);

  await app.press("id:open-queue");
  await app.press("id:tab-Home");
  expect(app.shows("id:music-dock")).toBe(false);

  await app.press("id:open-queue");
  await app.press("id:pin-music-dock");
  await app.press("id:tab-Music");
  expect(app.shows("id:music-dock")).toBe(true);
  expect(app.accessibility("id:pin-music-dock")?.selected).toBe(true);
  await app.press("id:music-dock-lyrics");
  await app.waitUntil(() => {
    const saved = app.storage()["heya.musicPanel"];
    return !!saved && saved.includes('"tab":"lyrics"');
  });

  const again = await open("./App.tsx", { ...wide, storage: app.storage(), clock: {} });
  await playAlbum(again);
  await again.waitFor("id:music-dock");
  expect(again.accessibility("id:music-dock-lyrics")?.selected).toBe(true);
  expect(again.accessibility("id:pin-music-dock")?.selected).toBe(true);
  await again.press("id:close-queue");
  expect(again.shows("id:music-dock")).toBe(false);
}, 60000);

test("the pinned queue and the sidebar keep their place while the pages change", async () => {
  const app = await open("./App.tsx", { ...wide, height: 520, clock: {} });
  await playAlbum(app);
  await app.press("id:open-queue");
  await app.press("id:pin-music-dock");
  await app.scroll("id:queue-list", 260);
  await app.scroll("id:sidebar", 90);
  const top = (id: string) => Math.round(app.layout(id)!.y);
  const queue = top("id:queue-row-5");
  const link = top("id:side-Artists");
  for (const next of ["id:side-Albums", "id:side-Artists"]) {
    await app.press(next);
    expect(top("id:queue-row-5")).toBe(queue);
    expect(top("id:side-Artists")).toBe(link);
  }
  await app.press("id:tab-Home");
  expect(top("id:queue-row-5")).toBe(queue);
}, 60000);

test("a narrow desktop uses the existing queue dialog and shares track info", async () => {
  const app = await open("./App.tsx", { ...wide, clock: {} });
  await playAlbum(app);
  await app.press("id:open-queue");
  expect(app.shows("id:music-dock")).toBe(true);
  await app.setViewport(900, 890);
  expect(app.shows("id:music-dock")).toBe(false);
  await app.press("id:open-queue");
  expect(app.shows("id:close-queue-dialog")).toBe(true);
  await app.press("id:close-queue-dialog");
  // The bar has no room for Lyrics here, so More holds it.
  await app.press("id:more");
  await choose(app, "Lyrics");
  expect(app.shows("id:close-lyrics-dialog")).toBe(true);
  await app.press("id:close-lyrics-dialog");
  // Track information pops up over the format chip, as in Hibiki.
  await app.setViewport(1360, 890);
  await app.press("FLAC 24/96");
  expect(app.shows("id:track-info-panel")).toBe(true);
  await app.press("id:track-info-playback");
  await app.press("id:track-info-close");
  expect(app.shows("id:track-info-panel")).toBe(false);
});

test("keyboard only: Tab reaches a queue row in the narrow dialog, and Shift+F10 moves it", async () => {
  const app = await open("./App.tsx", { ...wide, width: 700, clock: {} });
  await app.setViewport(700, 890);
  await app.press("id:tab-Music");
  await app.press("Ado >> nth=0");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.press("id:open-queue");
  expect(app.shows("id:close-queue-dialog")).toBe(true);
  expect(upcoming(app, 2)).toEqual(named(1, 2));
  // Source, Save as playlist, the playing song and its heart, Shuffle upcoming,
  // Clear, the first row with its heart and Remove, second row.
  for (let i = 0; i < 10; i++) await app.keyboard.press("tab");
  await app.keyboard.press("shift+f10");
  await app.press("id:action-Move up");
  expect(upcoming(app, 2)).toEqual(named(2, 1));
  expect(app.texts()).toContain("Moved " + tracks[2].title + " up");
});

test("audio shortcuts work across pages and the queue source returns to the album", async () => {
  const app = await open("./App.tsx", { ...wide, width: 1900, clock: {} });
  await playAlbum(app);
  await app.press("id:tab-Home");
  await app.keyboard.press("space");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  await app.keyboard.press("right");
  expect(app.texts()).toContain("0:10");
  await app.keyboard.press("left");
  expect(app.texts()).toContain("0:00");
  await app.keyboard.press("up");
  expect(app.texts()).toContain("85%");
  await app.keyboard.press("m");
  expect(app.accessibility("id:mute")?.name).toBe("Unmute");
  await app.press("id:mute");
  expect(app.texts()).toContain("85%");
  await app.keyboard.press("down");
  expect(app.texts()).toContain("80%");
  await app.keyboard.press("mod+right");
  await app.keyboard.press("q");
  expect(upcoming(app, 1)).toEqual(named(2));
  expect(app.accessibility("id:queue-source")?.name).toBe("Playing from " + zanmu.album.title);
  await app.keyboard.press("mod+left");
  expect(upcoming(app, 1)).toEqual(named(1));
  await app.keyboard.press("l");
  expect(app.accessibility("id:queue-love-now")?.selected).toBe(true);
  await app.press("id:queue-source");
  expect(app.shows("id:album-play")).toBe(true);
  await app.press("id:search");
  await app.type("id:query", "a");
  await app.keyboard.press("q");
  await app.keyboard.press("m");
  expect(app.value("id:query")).toBe("aqm");
  expect(app.shows("id:music-dock")).toBe(false);
  expect(app.accessibility("id:mute")?.name).toBe("Mute");
});

test("queue shuffle leaves the current song and still respects clear upcoming", async () => {
  const app = await open("./App.tsx", { ...wide, clock: {} });
  await playAlbum(app);
  await app.press("id:next-item");
  await app.press("id:open-queue");
  await app.press("id:shuffle-upcoming");
  expect(app.accessibility("id:shuffle-upcoming")?.selected).toBe(true);
  expect(app.texts()).toContain("UP NEXT · 14");
  await app.press("id:clear-upcoming");
  await app.press("id:shuffle-upcoming");
  expect(app.texts()).toContain("UP NEXT · 0");
  expect(app.enabled("id:previous-item")).toBe(true);
});

test("removing and clearing upcoming songs offer Undo", async () => {
  const app = await open("./App.tsx", { ...wide, clock: {} });
  await playAlbum(app);
  await app.press("id:open-queue");
  expect(app.texts()).toContain("UP NEXT · 15");
  await app.press("id:queue-remove-0");
  expect(app.texts()).toContain("UP NEXT · 14");
  expect(app.texts()).toContain("Removed " + tracks[1].title + " from the queue");
  await app.press("Undo");
  expect(app.texts()).toContain("UP NEXT · 15");
  expect(app.accessibility("id:queue-remove-0")?.name).toBe(
    "Remove " + tracks[1].title + " from the queue",
  );
  await app.press("id:clear-upcoming");
  expect(app.texts()).toContain("UP NEXT · 0");
  expect(app.texts()).toContain("Removed 15 items from Up next");
  expect(app.enabled("id:clear-upcoming")).toBe(false);
  // Clearing keeps the playing song.
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
  await app.press("Undo");
  expect(app.texts()).toContain("UP NEXT · 15");
});

test("the queue saves as a playlist under a free name", async () => {
  const app = await open("./App.tsx", { ...wide, clock: {} });
  await playAlbum(app);
  await app.press("id:open-queue");
  await app.press("id:save-queue");
  await app.clear("id:playlist-name");
  await app.type("id:playlist-name", "late drive");
  expect(app.texts()).toContain("You already have a playlist named late drive.");
  await app.press("id:playlist-name-save");
  expect(app.shows("id:playlist-name")).toBe(true);
  await app.clear("id:playlist-name");
  await app.type("id:playlist-name", "Zanmu run");
  await app.press("id:playlist-name-save");
  expect(app.shows("id:playlist-name")).toBe(false);
  expect(app.texts()).toContain("Saved " + tracks.length + " songs to Zanmu run");
  await app.press("Open");
  expect(app.texts()).toContain("Zanmu run");
  expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe(String(tracks.length));
});

test("the More menu sets the music speed, the bar shows it, and the clock follows", async () => {
  const app = await open("./App.tsx", { ...wide, width: 1900, clock: {} });
  await playAlbum(app);
  // A wide bar has its own buttons for the rest, so More holds the speed.
  await app.press("id:more");
  await app.waitFor("id:choice-1×");
  for (const speed of ["0.5×", "0.75×", "1.25×", "1.5×", "2×"]) {
    expect(app.shows("id:choice-" + speed)).toBe(true);
  }
  expect(isOn(app, "1×")).toBe(true);
  await choose(app, "Speed > 1.5×");
  await app.waitFor("id:music-speed");
  expect(app.texts()).toContain("1.5×");
  expect(app.accessibility("id:more")?.name).toBe("More, speed 1.5×");
  await app.wait(2000);
  expect(app.texts()).toContain("0:03");
  await app.press("id:more");
  await choose(app, "Speed > 1×");
  await app.waitUntil(() => !app.shows("id:music-speed"));
  expect(app.shows("id:music-speed")).toBe(false);
  expect(app.accessibility("id:more")?.name).toBe("More");
});

test("native music takes a new speed at once", async () => {
  const rates: number[] = [];
  const app = await open("./App.tsx", {
    ...wide,
    modules: {
      "heya-native": {
        "Audio.available": true,
        "Audio.samplePaths": ["sample.wav"],
        "Audio.setRate": (value: number) => {
          rates.push(value);
        },
      },
    },
  }).catch(skipModuleStandIns);
  if (!app) return;
  await playAlbum(app);
  expect(rates).toEqual([1]);
  await app.press("id:more");
  await choose(app, "Speed > 0.75×");
  expect(rates).toEqual([1, 0.75]);
});

// A signed-in server with three songs on one album, in one playlist.
const file = (id: string): MediaSource => ({
  id,
  position: 1,
  size_bytes: 8_000_000,
  extension: "flac",
  available: true,
  markers: [],
  probe: { format: { duration: "240" }, streams: [{ codec_type: "audio", codec_name: "flac" }] },
});
const item = (
  id: string,
  kind: string,
  title: string,
  extra: Partial<ServerItem> = {},
): ServerItem => ({
  id,
  library_id: "records",
  kind,
  title,
  children: 0,
  ...extra,
});
const track = (id: string, number: number, title: string) =>
  item(id, "track", title, {
    parent_id: "al1",
    number,
    creator: "Nightwish",
    duration_ms: 240_000,
    files: [file(id + "-file")],
  });
const rows = [
  item("a1", "artist", "Nightwish", { children: 1 }),
  item("al1", "album", "Once", { parent_id: "a1", year: 2004, children: 3, release_type: "Album" }),
  track("t1", 1, "Dark Chest of Wonders"),
  track("t2", 2, "Wish I Had an Angel"),
  track("t3", 3, "Nemo"),
];
// A direct-play session, as POST /v1/files/{id}/playback answers.
const session = (fileId: string) => ({
  id: "session-" + fileId,
  markers: [],
  expires_in_seconds: 14400,
  url: "/v1/files/" + fileId + "/content?ticket=" + "a".repeat(64),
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
});

test("on a server, songs use the music speed and retry the original progress observation", async () => {
  const rates: number[] = [];
  let attempts = 0;
  const decks: { serverGain?: boolean; gainDb?: number }[] = [];
  const app = await open("./App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    clock: {},
    modules: {
      "heya-native": {
        "Audio.available": true,
        "Audio.play": (track: { serverGain?: boolean; gainDb?: number }) => {
          decks.push(track);
        },
        "Audio.setRate": (value: number) => {
          rates.push(value);
        },
      },
    },
    network: browseNetwork(
      {
        libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
        items: rows,
      },
      (r) => {
        const path = new URL(r.url).pathname;
        const record = rows.find((x) => path === "/v1/items/" + x.id);
        if (record) return { body: { item: record, sources: record.files ?? [] } };
        if (path === "/v1/play/audio") {
          const item = rows.find((row) => row.id === JSON.parse(r.body!).item)!;
          const file_id = item.files![0].id;
          const format = {
            codec: "flac",
            sample_rate: 96000,
            bit_depth: 24,
            channels: 2,
            label: "FLAC 24/96",
          };
          return {
            status: 201,
            body: {
              item,
              file_id,
              playback: session(file_id),
              chapter: null,
              position_ms: 0,
              file_position_ms: 0,
              context: { kind: "track", id: item.id, purpose: null, revision: null },
              index: 0,
              total: 1,
              previous_id: null,
              next_id: null,
              quality: { source: format, delivered: format, original_audio: true },
              loudness: { mode: "track", gain_db: -3 },
              audible: {},
            },
          };
        }
        if (path === "/v1/items/t1/progress") {
          return ++attempts === 1 ? { status: 503 } : { body: rows.find((row) => row.id === "t1") };
        }
        if (path.startsWith("/v1/playback/")) return { status: 204 };
        return undefined;
      },
    ),
  }).catch(skipModuleStandIns);
  if (!app) return;
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs");
  await app.press("id:side-Songs");
  await app.waitFor("id:track-a1/al1/t1");
  await app.press("id:track-a1/al1/t1");
  // The engine gets the music speed once the server's audio opens.
  await app.waitUntil(() => rates.length > 0);
  expect(rates.at(-1)).toBe(1);
  expect(decks[0]).toMatchObject({ serverGain: true, gainDb: -3 });
  expect(app.texts()).toContain("FLAC 24/96");
  const play = app.requests().find((r) => new URL(r.url).pathname === "/v1/play/audio")!;
  expect(play.method).toBe("POST");
  expect(JSON.parse(play.body!)).toMatchObject({
    item: "t1",
    member: "t1",
    context: "queue",
    profile: { hls: false, max_opus_channels: 2 },
  });
  const requestsBeforePlay = app.requests().slice(
    0,
    app.requests().findIndex((r) => new URL(r.url).pathname === "/v1/play/audio"),
  );
  expect(
    requestsBeforePlay.some((r) =>
      r.url.endsWith("/v1/profile/queue/ops") && JSON.parse(r.body!).op === "replace"
    ),
  ).toBe(true);
  expect(JSON.parse(play.body!).profile.bit_perfect).toBeUndefined();
  await app.press("id:more");
  await choose(app, "Speed > 1.25×");
  expect(rates.at(-1)).toBe(1.25);
  expect(app.texts()).toContain("1.25×");

  await app.clock!.runFor(16_000);
  await app.fake("heya-native/media-session", "seek", [42]);
  // A failed save says nothing. Closing the song sends the same place again.
  await app.waitUntil(() => attempts === 1);
  await app.clock!.runFor(5_000);
  expect(app.texts().some((text) => text.includes("save your place"))).toBe(false);
  await app.press("id:stop");
  const writes = () =>
    app.requests().filter((r) =>
      r.method === "PUT" && new URL(r.url).pathname === "/v1/items/t1/progress"
    );
  await app.waitUntil(() => writes().length === 2);
  const [original, retry] = writes().map((r) => JSON.parse(r.body!));
  expect(original).toMatchObject({
    unit: "ms",
    position: 42_000,
    finished: false,
    file_id: "t1-file",
    playback_id: "session-t1-file",
    listened_ms: 0,
  });
  expect(new Date(original.observed_at).toISOString()).toBe(original.observed_at);
  expect(retry).toEqual(original);
  await app.waitUntil(() =>
    app.requests().some((r) =>
      r.method === "DELETE" && r.url.endsWith("/v1/playback/session-t1-file")
    )
  );
  const requests = app.requests();
  expect(
    requests.findIndex((r) =>
      r.method === "DELETE" && r.url.endsWith("/v1/playback/session-t1-file")
    ),
  )
    .toBeGreaterThan(
      requests.findLastIndex((r) => r.method === "PUT" && r.url.includes("/v1/items/t1/progress")),
    );
});

test("an opened page takes the focus: Tab goes into it, Space still pauses", async () => {
  const app = await open("./App.tsx", { ...wide, clock: {} });
  await playAlbum(app);
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  app.clock!.runFor(50);
  await app.keyboard.press("space");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  // The cover comes first, then the link to the music.
  await app.keyboard.press("tab");
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(app.shows("id:album-play")).toBe(false);
  expect(app.texts().some((t) => /^Good /.test(t))).toBe(true);
});
