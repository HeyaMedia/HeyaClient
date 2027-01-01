// A signed-in server with music, for tests of the player and its queue.
import { open } from "nsh/test";
import type { MediaSource, ServerItem } from "../../api/library";
import { browseNetwork, type Catalog } from "../../fixtures/browse";
import { signedInStorage } from "../../fixtures/server";

export type App = Awaited<ReturnType<typeof open>>;
type Request = { method: string; url: string; body?: string | null };

const flac = {
  codec: "flac",
  sample_rate: 96000,
  bit_depth: 24,
  channels: 2,
  label: "FLAC 24/96",
};
/** Answers POST /v1/play/audio and its order, from the songs of `catalog` and the account's queue. */
export function playAnswer(catalog: Catalog, r: Request) {
  const { pathname } = new URL(r.url);
  if (pathname.startsWith("/v1/playback/")) return { status: 204 };
  if (pathname !== "/v1/play/audio" && pathname !== "/v1/play/audio/order") return;
  const { item: id, member, intent, repeat, context } = JSON.parse(r.body!);
  const entry = catalog.items.find((row) => row.id === (member ?? id) && row.kind === "track") ??
    catalog.items.find((row) => row.parent_id === id && row.kind === "track");
  const file = entry?.files?.[0];
  if (!entry || !file) return { status: 404 };
  const shared = catalog.profile?.queue?.active as { items: string[] } | undefined;
  const album = catalog.items.find((row) => row.id === id && row.kind === "album");
  const ids = context === "queue"
    ? shared?.items ?? []
    : album
    ? catalog.items.filter((row) => row.parent_id === album.id && row.kind === "track").map((
      row,
    ) => row.id)
    : [entry.id];
  const index = ids.indexOf(entry.id);
  if (index < 0) return { status: 404 };
  const neighbor = (by: number) =>
    repeat === "one"
      ? ids[index]
      : repeat === "all"
      ? ids[(index + by + ids.length) % ids.length]
      : ids[index + by] ?? null;
  const order = {
    context: {
      kind: context ?? (album ? "album" : "track"),
      id: context ? null : id,
      purpose: album ? "album_playback" : null,
      revision: context ? String(catalog.profileRevisions?.queue ?? 0) : null,
    },
    index,
    total: ids.length,
    previous_id: neighbor(-1),
    next_id: neighbor(1),
  };
  if (pathname.endsWith("/order")) return { body: { ...order, member: entry.id } };
  const position_ms = intent === "resume" ? entry.position ?? 0 : 0;
  return {
    status: 201,
    body: {
      item: entry,
      file_id: file.id,
      chapter: null,
      position_ms,
      file_position_ms: position_ms,
      audible: {},
      quality: { source: flac, delivered: flac, original_audio: true },
      playback: {
        id: "session-" + file.id,
        markers: [],
        expires_in_seconds: 14400,
        url: "/v1/files/" + file.id + "/content?ticket=" + "a".repeat(64),
        plan: { action: "direct", duration_ms: entry.duration_ms, reasons: [] },
      },
      ...order,
    },
  };
}

const sources = (id: string, seconds: number): MediaSource[] => [{
  id: id + "-file",
  position: 1,
  size_bytes: 8_000_000,
  extension: "flac",
  available: true,
  markers: [],
  probe: {
    format: { duration: String(seconds) },
    streams: [{ codec_type: "audio", codec_name: "flac" }],
  },
}];
const item = (id: string, kind: string, title: string, extra: Partial<ServerItem>): ServerItem => ({
  id,
  library_id: "records",
  kind,
  title,
  children: 0,
  ...extra,
});
const titles = [
  "First Light",
  "Harbor Bells",
  "Paper Boats",
  "Slow Tide",
  "Copper Rain",
  "North Window",
  "Salt and Cedar",
  "Small Hours",
  "Glass Houses",
  "Lantern Street",
  "Open Water",
  "Winter Coats",
  "The Long Way",
  "Quiet Engines",
  "Evening Post",
  "Last Ferry",
];
/** The album's songs in order. `row` is the key that the app draws a song with. */
export const tracks = titles.map((title, n) => ({
  id: "s" + (n + 1),
  title,
  row: "a1/al1/s" + (n + 1),
}));

/** One artist, "The Lanterns", with an album of sixteen songs, "Long Evening". */
export const lanterns = (): Catalog => ({
  libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
  items: [
    item("a1", "artist", "The Lanterns", { children: 1, genres: ["Folk"] }),
    item("al1", "album", "Long Evening", {
      parent_id: "a1",
      year: 2022,
      children: titles.length,
      release_type: "Album",
    }),
    ...tracks.map(({ id, title }, n) =>
      item(id, "track", title, {
        parent_id: "al1",
        number: n + 1,
        creator: "The Lanterns",
        duration_ms: 188_000,
        files: sources(id, 188),
      })
    ),
  ],
});

const films = [
  "Harbor Lights",
  "The Paper Comet",
  "Night Train North",
  "A Quiet Orchard",
  "Salt Road",
  "Winter Signal",
  "The Glass Coast",
  "Blue Meridian",
  "Lanterns at Sea",
  "Eleven Bridges",
];
/** The music above beside ten films, one of them half watched, and a show. */
export const household = (): Catalog => {
  const music = lanterns();
  const video = (id: string, library_id: string, kind: string, title: string, year: number) =>
    item(id, kind, title, {
      library_id,
      year,
      genres: ["Drama"],
      rating: 9 - Number(id.slice(1)) / 10,
      playable: true,
      duration_ms: 6_000_000,
    });
  return {
    ...music,
    libraries: [
      { id: "films", name: "Films", kind: "movies", roots: films.length },
      { id: "shows", name: "Shows", kind: "tv", roots: 1 },
      ...music.libraries,
    ],
    items: [
      ...films.map((title, n) => video("f" + (n + 1), "films", "movie", title, 2010 + n)),
      { ...video("t1", "shows", "tv", "Tidewatch", 2021), children: 0 },
      ...music.items,
    ].map((row) => row.id === "f1" ? { ...row, position: 1_800_000, unit: "ms" } : row),
  };
};

type All = NonNullable<Parameters<typeof open>[1]>;
/** Opens the app as somebody who is signed in to that server. A stand-in for the sound engine takes the songs. */
export async function openMusic(
  { file = "../App.tsx", storage, modules, ...options }: Omit<All, "network"> & {
    /** Where the app is, as seen from the test. */
    file?: string;
  } = {},
  catalog = lanterns(),
  /** Answers of one test. They come before the usual ones. */
  own?: (r: Request) => { status?: number; body?: unknown } | undefined,
) {
  const app = await open(file, {
    width: 1360,
    height: 890,
    platform: "macos",
    ...options,
    storage: { ...signedInStorage, ...storage },
    modules: {
      "heya-native": {
        "Audio.available": true,
        "Audio.milkdropPresets": [],
        ...modules?.["heya-native"],
      },
    },
    network: browseNetwork(catalog, (r) => {
      const mine = own?.(r);
      if (mine) return mine;
      const { pathname } = new URL(r.url);
      if (pathname.endsWith("/lyrics/sheet")) return { body: { lines: [] } };
      const record = catalog.items.find((row) => pathname === "/v1/items/" + row.id);
      return record
        ? { body: { item: record, sources: record.files ?? [] } }
        : playAnswer(catalog, r);
    }),
  });
  await app.waitUntil(() => app.shows("id:tab-Music") || app.shows("id:open-menu"));
  return app;
}

export async function openAlbum(app: App) {
  for (const step of ["tab-Music", "side-Artists", "artist-a1", "album-al1"]) {
    // A phone has the sections and their pages in its menu.
    if (/^(tab|side)-/.test(step) && app.shows("id:open-menu")) {
      const id = "id:menu-" + step.replace("tab-", "");
      await app.press("id:open-menu");
      await app.waitFor(id);
      await app.press(id);
      await app.waitUntil(() => !app.shows("id:phone-menu"));
      continue;
    }
    // A narrow window shows the links of the side as chips.
    await app.waitUntil(() => app.shows("id:" + step) || app.shows("id:filter-Artists"));
    const id = app.shows("id:" + step) ? step : step.replace("side-", "filter-");
    await app.waitFor("id:" + id);
    await app.press("id:" + id);
  }
  await app.waitFor("id:album-play");
}
export async function playAlbum(app: App) {
  await openAlbum(app);
  await app.press("id:album-play");
  await app.waitUntil(() => app.accessibility("id:play-pause")?.name === "Pause");
}
