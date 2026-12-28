// The queue panel and the music speed, with a stand-in for the native engine.
import { expect, open, test } from "nsh/test";
import type { MediaSource, ServerItem } from "../api/library";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { choose } from "./support/menu";
import { lanterns, openAlbum, openMusic, playAlbum, tracks } from "./support/music";

const wide = {
  width: 1360,
  height: 890,
  platform: "macos" as const,
};

function skipModuleStandIns(error: unknown) {
  if ((error as { code?: string })?.code !== "ERR_NSH_TEST_UNSUPPORTED") throw error;
  console.log(
    "Skipping music rate command checks because module stand-ins require the headless harness.",
  );
  return undefined;
}

// Each row's remove button names its song.
const upcoming = (app: Awaited<ReturnType<typeof open>>, n: number) =>
  Array.from({ length: n }, (_, i) => app.accessibility("id:queue-remove-" + i)?.name);
const named = (...indexes: number[]) =>
  indexes.map((i) => "Remove " + tracks[i].title + " from the queue");

test("upcoming songs move by drag or by the row menu", async () => {
  const app = await openMusic({ ...wide, clock: {} });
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
  const app = await openMusic({ ...wide, clock: {} });
  await playAlbum(app);
  await app.press("id:open-queue");
  expect(app.shows("id:music-dock")).toBe(true);
  expect(app.shows("id:queue-love-now")).toBe(true);
  expect(app.shows("id:queue-love-0")).toBe(true);
  await app.press("id:open-lyrics");
  expect(app.accessibility("id:music-dock-lyrics")?.selected).toBe(true);
  await app.waitFor("text:No lyrics are available for this song.");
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

  const again = await openMusic({ ...wide, storage: app.storage(), clock: {} });
  await playAlbum(again);
  await again.waitFor("id:music-dock");
  expect(again.accessibility("id:music-dock-lyrics")?.selected).toBe(true);
  expect(again.accessibility("id:pin-music-dock")?.selected).toBe(true);
  await again.press("id:close-queue");
  expect(again.shows("id:music-dock")).toBe(false);
}, 60000);

test("the pinned queue and the sidebar keep their place while the pages change", async () => {
  const app = await openMusic({ ...wide, height: 520, clock: {} });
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

test("a page that opens does not give the focus to the queue beside it", async () => {
  const app = await openMusic({ ...wide, height: 520, clock: {} });
  await playAlbum(app);
  await app.press("id:open-queue");
  await app.press("id:pin-music-dock");
  await app.scroll("id:queue-list", 440);
  await app.press("id:tab-Home");
  await app.wait(300);
  // Return opens Home's first control. It started a song of the queue before.
  await app.keyboard.press("enter");
  await app.waitFor("id:side-Albums");
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
}, 60000);

test("a narrow desktop uses the existing queue dialog and shares track info", async () => {
  const app = await openMusic({ ...wide, clock: {} });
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
  await app.waitFor("text:FLAC 24/96");
  await app.press("FLAC 24/96");
  expect(app.shows("id:track-info-panel")).toBe(true);
  await app.press("id:track-info-playback");
  await app.press("id:track-info-close");
  expect(app.shows("id:track-info-panel")).toBe(false);
});

test("song information keeps one size on all its tabs, and opens on the last one", async () => {
  const change = { song: "one", way: "mixramp", overlapMs: 4200, atMs: 180_000, why: "same_album" };
  const facts = { readyMs: 1840, dropouts: 0, gainDb: -6.2, next: change };
  const app = await openMusic({
    ...wide,
    clock: {},
    modules: { "heya-native": { "Audio.facts": facts } },
  });
  await playAlbum(app);
  await app.waitFor("text:FLAC 24/96");
  await app.press("FLAC 24/96");
  const size = () => {
    const { width, height } = app.layout("id:track-info-panel")!;
    return [Math.round(width), Math.round(height)];
  };
  const [width, height] = size();
  expect([width! > 940, height]).toEqual([true, 620]);
  await app.press("id:track-info-playback");
  expect(app.shows("id:signal-path")).toBe(true);
  expect(size()).toEqual([width, height]);
  await app.press("id:track-info-nerd");
  await app.waitFor("id:engine-next");
  expect(size()).toEqual([width, height]);
  // The figures that are not known keep their place.
  expect(app.shows("id:engine-mixing")).toBe(true);
  await app.press("id:track-info-close");
  await app.press("FLAC 24/96");
  expect(app.shows("id:engine-details")).toBe(true);
});

test("keyboard only: Tab reaches a queue row in the narrow dialog, and Shift+F10 moves it", async () => {
  const app = await openMusic({ ...wide, width: 700, clock: {} });
  await app.setViewport(700, 890);
  await app.press("id:tab-Music");
  await app.waitFor("id:album-al1");
  await app.press("id:album-al1");
  await app.waitFor("id:album-play");
  await app.press("id:album-play");
  await app.waitFor("id:play-pause");
  await app.press("id:open-queue");
  expect(app.shows("id:close-queue-dialog")).toBe(true);
  expect(upcoming(app, 2)).toEqual(named(1, 2));
  // Source, Save as playlist, Autopilot, the playing song and its heart, Shuffle upcoming,
  // Clear, the first row with its heart and Remove, second row.
  for (let i = 0; i < 11; i++) await app.keyboard.press("tab");
  await app.keyboard.press("shift+f10");
  await app.press("id:action-Move up");
  expect(upcoming(app, 2)).toEqual(named(2, 1));
  expect(app.texts()).toContain("Moved " + tracks[2].title + " up");
});

test("audio shortcuts work across pages and the queue source returns to the album", async () => {
  const app = await openMusic({ ...wide, width: 1900, clock: {} });
  await playAlbum(app);
  await app.press("id:tab-Home");
  await app.keyboard.press("space");
  await app.waitUntil(() => app.accessibility("id:play-pause")?.name === "Play");
  await app.keyboard.press("right");
  await app.waitFor("text:0:10");
  await app.keyboard.press("left");
  await app.waitFor("text:0:00");
  await app.keyboard.press("up");
  await app.waitFor("text:85%");
  await app.keyboard.press("m");
  expect(app.accessibility("id:mute")?.name).toBe("Unmute");
  await app.press("id:mute");
  expect(app.texts()).toContain("85%");
  await app.keyboard.press("down");
  expect(app.texts()).toContain("80%");
  await app.keyboard.press("mod+right");
  await app.keyboard.press("q");
  expect(upcoming(app, 1)).toEqual(named(2));
  expect(app.accessibility("id:queue-source")?.name).toBe("Playing from " + "Long Evening");
  await app.keyboard.press("mod+left");
  expect(upcoming(app, 1)).toEqual(named(1));
  await app.keyboard.press("l");
  await app.waitUntil(() =>
    app.requests().some((r) => r.method === "POST" && r.url.endsWith("/v1/profile/loved/ops"))
  );
  // A thumb in the bar belongs to the song, as the heart does, and not to its place in an album.
  await app.press("id:thumb-up");
  expect(app.accessibility("id:thumb-up")?.selected).toBe(true);
  const sent = (section: string) =>
    app.requests().filter((r) =>
      r.method !== "GET" && r.url.includes("/v1/profile/" + section) && r.body
    ).map((r) => r.body!).join();
  await app.waitUntil(() => !!sent("reactions"));
  const [song] = JSON.parse(sent("loved")).items;
  expect(JSON.parse(sent("reactions")).set).toEqual({ [song]: 1 });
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
  const app = await openMusic({ ...wide, clock: {} });
  await playAlbum(app);
  await app.press("id:next-item");
  await app.press("id:open-queue");
  await app.waitFor("id:shuffle-upcoming");
  await app.press("id:shuffle-upcoming");
  expect(app.accessibility("id:shuffle-upcoming")?.selected).toBe(true);
  expect(app.texts()).toContain("UP NEXT · 14");
  await app.press("id:clear-upcoming");
  await app.waitFor("text:UP NEXT · 0");
  expect(app.enabled("id:previous-item")).toBe(true);
});

test("removing and clearing upcoming songs offer Undo", async () => {
  const app = await openMusic({ ...wide, clock: {} });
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

test("the More menu sets the music speed, and the bar shows it", async () => {
  const app = await openMusic({ ...wide, width: 1900, clock: {} });
  await playAlbum(app);
  await app.press("id:more");
  await choose(app, "Speed > 1.5×");
  await app.waitFor("id:music-speed");
  expect(app.texts()).toContain("1.5×");
  expect(app.accessibility("id:more")?.name).toBe("More, speed 1.5×");
  await app.press("id:more");
  await choose(app, "Speed > 1×");
  await app.waitUntil(() => !app.shows("id:music-speed"));
  expect(app.shows("id:music-speed")).toBe(false);
  expect(app.accessibility("id:more")?.name).toBe("More");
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
  const app = await open("../App.tsx", {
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
  const app = await openMusic({ ...wide, clock: {} });
  await playAlbum(app);
  await openAlbum(app);
  app.clock!.runFor(50);
  await app.keyboard.press("space");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  // The link to the music comes first.
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(app.shows("id:album-play")).toBe(false);
  expect(app.accessibility("id:side-Home")?.selected).toBe(true);
});

test("a pinned queue leaves the rows of a library as close together as before", async () => {
  const catalog = lanterns();
  catalog.libraries.push({ id: "films", name: "Films", kind: "movies", roots: 1 });
  for (let i = 10; i < 50; i++) {
    catalog.items.push({
      id: "film" + i,
      kind: "movie",
      title: "Film " + i,
      library_id: "films",
      children: 0,
      playable: true,
    });
  }
  const app = await openMusic({ ...wide, width: 1800, height: 1100, clock: {} }, catalog);
  /** The first row's columns, and the empty room below it. */
  const rows = async () => {
    await app.press("id:tab-Movies");
    await app.press("id:side-Library");
    await app.waitFor("id:result-film10");
    await app.clock!.runFor(1000);
    const cards = catalog.items.filter((row) => row.kind === "movie")
      .flatMap(({ id }) => app.shows("id:result-" + id) ? [app.layout("id:result-" + id)!] : []);
    const top = cards[0].y;
    const columns = cards.filter((card) => card.y === top).length;
    return { columns, room: cards[columns].y - top - cards[0].height, width: cards[0].width };
  };
  const before = await rows();
  expect(before.room).toBeLessThan(30);
  await playAlbum(app);
  await app.press("id:open-queue");
  await app.press("id:pin-music-dock");
  const beside = await rows();
  expect(app.shows("id:music-dock")).toBe(true);
  expect(beside.room).toBeLessThan(30);
  expect(beside.columns).toBeLessThan(before.columns);
  // The cards keep their size but for the share of one column that has to fit.
  expect(Math.abs(beside.width - before.width)).toBeLessThan(before.width / beside.columns);
});
