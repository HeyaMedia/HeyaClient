// A signed-in server on the same Music and Books screens as the sample
// library. Sections without server data stay hidden. fixtures/browse.ts
// answers as the server's browse routes do.
import { expect, open, test } from "nsh/test";
import type { MediaSource, ServerItem } from "../api/library";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

const libraries = [
  { id: "records", name: "Records", kind: "music", roots: 2 },
  { id: "shelf", name: "Shelf", kind: "books", roots: 2 },
];
const file = (id: string, extension: string, seconds: number, codec = "mp3"): MediaSource => ({
  id,
  position: 1,
  size_bytes: 8_000_000,
  extension,
  available: true,
  markers: [],
  probe: {
    format: { duration: String(seconds) },
    streams: [{ codec_type: "audio", codec_name: codec }],
  },
});
const item = (
  id: string,
  library_id: string,
  kind: string,
  title: string,
  extra: Partial<ServerItem> = {},
): ServerItem => ({ id, library_id, kind, title, children: 0, ...extra });
const track = (
  id: string,
  album: string,
  number: number,
  title: string,
  seconds: number,
  creator: string,
) =>
  item(id, "records", "track", title, {
    parent_id: album,
    number,
    creator,
    duration_ms: seconds * 1000,
    files: [file(id + "-file", "flac", seconds, "flac")],
  });
const rows: ServerItem[] = [
  item("a1", "records", "artist", "Nightwish", {
    genres: ["Symphonic metal"],
    overview: "A Finnish symphonic metal band.",
    children: 2,
  }),
  item("al1", "records", "album", "Once", {
    parent_id: "a1",
    year: 2004,
    children: 2,
    release_type: "Album",
  }),
  track("t1", "al1", 1, "Dark Chest of Wonders", 268, "Nightwish"),
  track("t2", "al1", 2, "Wish I Had an Angel", 245, "Nightwish"),
  item("al2", "records", "album", "Amaranth", {
    parent_id: "a1",
    year: 2007,
    children: 1,
    release_type: "Single",
  }),
  track("t3", "al2", 1, "Amaranth", 231, "Nightwish"),
  // An artist with no biography, genres or release year.
  item("a2", "records", "artist", "Unsorted", { children: 1 }),
  item("al3", "records", "album", "Field recordings", { parent_id: "a2", children: 1 }),
  track("t4", "al3", 1, "Harbor", 120, "Unsorted"),
  item("b1", "shelf", "book", "The Night Circus", {
    creator: "Erin Morgenstern",
    year: 2011,
    files: [file("f-b1", "epub", 0)],
    reader: { file_id: "f-b1", format: "epub" },
  }),
  item("ab1", "shelf", "audiobook", "Quiet Rooms", {
    creator: "Ann Author",
    files: [file("f-ab1-1", "mp3", 600), file("f-ab1-2", "mp3", 900)],
    total_count: 2,
    next: {
      id: "f-ab1-1",
      file_id: "f-ab1-1",
      kind: "chapter",
      title: "Opening",
      number: 1,
      start_ms: 0,
      position: 0,
      duration_ms: 600_000,
      unit: "ms",
    },
  }),
];

// Seventy songs on one more album, for the paged Songs list.
const box = [
  item("al4", "records", "album", "Box set", { parent_id: "a2", year: 2020, children: 70 }),
  ...Array.from(
    { length: 70 },
    (_, n) => track("bx" + n, "al4", n + 1, "Take " + (n + 1), 60, "Unsorted"),
  ),
];
async function client(
  width = 1440,
  { storage, ...extra }: Partial<Catalog> & {
    songs?: boolean;
    storage?: Record<string, string>;
  } = {},
) {
  const catalog: Catalog = { libraries, items: [...rows, ...(extra.songs ? box : [])], ...extra };
  const app = await open("../App.tsx", {
    width,
    height: 900,
    platform: "macos",
    storage: { ...signedInStorage, ...storage },
    network: browseNetwork(catalog, (r) => {
      const { pathname } = new URL(r.url);
      if (pathname === "/v1/play/audio" || pathname === "/v1/play/audio/order") {
        const { item: id, member, intent, repeat, context } = JSON.parse(r.body!);
        const entry = catalog.items.find((row) =>
          row.id === (member ?? id) && row.kind === "track"
        ) ??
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
      if (pathname.startsWith("/v1/playback/")) return { status: 204 };
      if (pathname === "/v1/items/ab1/chapters") {
        return {
          body: {
            items: [
              {
                id: "f-ab1-1",
                file_id: "f-ab1-1",
                title: "Opening",
                number: 1,
                start_ms: 0,
                duration_ms: 600_000,
                resume_position: 0,
                finished: false,
                progress_fraction: 0,
              },
              {
                id: "f-ab1-2",
                file_id: "f-ab1-2",
                title: "Window",
                number: 2,
                start_ms: 0,
                duration_ms: 900_000,
                resume_position: 0,
                finished: false,
                progress_fraction: 0,
              },
            ],
            total: 2,
            next_offset: null,
          },
        };
      }
      if (pathname.endsWith("/music-credits")) return { body: [] };
      if (pathname === "/v1/music/artists/a1/catalog") {
        const top_tracks = ["t3", "t2"].map((id) => ({ track_id: id, title: id }));
        const release = (id: string, title: string, album_id: string | null) => ({
          id,
          title,
          date: "2004-06-07",
          album_id,
        });
        const discography = [
          {
            type: "Album",
            total: 2,
            owned: 1,
            items: [
              release("r1", "Here", "al1"),
              release("r2", "Lost Tides", null),
            ],
          },
          { type: "Single", total: 1, owned: 0, items: [release("r3", "One Song", null)] },
        ];
        return { body: { top_tracks, played: [], discography } };
      }
      if (pathname === "/v1/requests") {
        return { body: { state: "ready", allowed: true, requests: [] } };
      }
      if (pathname === "/v1/items/t1/lyrics/sheet") {
        return {
          body: {
            lines: [
              { at_ms: 0, text: "First line" },
              { at_ms: 42000, text: "Later verse" },
            ],
          },
        };
      }
      if (pathname === "/v1/items/t1/sonic") {
        return { body: { bpm: 144, key: "D minor", waveform: [], inference: { styles: [] } } };
      }
      if (pathname === "/v1/items/a1/similar") {
        return {
          body: [{ id: "a5", title: "Epica", score: 0.9 }, {
            id: "a7",
            title: "Delain",
            score: 0.8,
          }],
        };
      }
      if (pathname === "/v1/items/t1/similar") {
        return {
          body: [
            { id: "t4", title: "Harbor", score: 0.9 },
            { id: "inaccessible", title: "Outside library", score: 0.87 },
          ],
        };
      }
      const record = rows.find((x) => pathname === "/v1/items/" + x.id);
      return record ? { body: { item: record, sources: record.files ?? [] } } : undefined;
    }),
  });
  await app.waitFor("id:tab-Music");
  const shown = (part: string) => app.texts().some((text) => text.includes(part));
  const asked = (part: string) => app.requests().filter((r) => r.url.includes(part)).length;
  // Home is read once; nothing reads the whole catalog.
  const bounded = () => asked("view=home&part=outline") === 1 && asked("flat=") === 0;
  const browses = (view: string) =>
    app
      .requests()
      .map((r) => new URL(r.url))
      .filter((u) => u.pathname === "/v1/browse" && u.searchParams.get("view") === view)
      .map((u) => u.searchParams);
  const resolved = () =>
    app
      .requests()
      .filter((r) => new URL(r.url).pathname === "/v1/browse/resolve")
      .map((r) => JSON.parse(r.body ?? "{}").ids as string[]);
  const queueOps = () =>
    app.requests()
      .filter((r) => new URL(r.url).pathname === "/v1/profile/queue/ops")
      .map((r) => JSON.parse(r.body!));
  return { app, shown, asked, bounded, browses, resolved, queueOps, catalog };
}

test("artist details start closed, open beside releases and stack above them on phones", async () => {
  const { app } = await client();
  await app.setViewport(1640, 1100);
  await app.press("id:tab-Music");
  await app.waitFor("id:artist-a1");
  await app.press("id:artist-a1");
  await app.waitFor("id:album-al1");
  const facts = "id:artist-facts";
  expect(app.shows(facts)).toBe(false);
  await app.press("id:artist-details");
  await app.waitFor(facts);
  expect(app.layout(facts)!.x > app.layout("id:album-al1")!.x).toBe(true);
  await app.setViewport(390, 844);
  expect(app.layout(facts)!.y < app.layout("id:album-al1")!.y).toBe(true);
  await app.press("id:artist-details");
  expect(app.shows(facts)).toBe(false);
});

test("Music, an artist and an album come from the server, and a track plays", async () => {
  const { app, shown, asked, bounded } = await client();
  await app.press("id:tab-Music");
  await app.waitFor("id:artist-a1");
  expect(app.shows("id:album-al1")).toBe(true);
  expect(shown("2 artists")).toBe(true);
  // This server has no mixes, so their row goes away. No sample mixes take its place.
  await app.waitUntil(() => asked("/v1/music/mixes") === 1);
  await app.waitUntil(() => !app.shows("id:mixes-heading"));
  for (const id of ["my-radio", "mix-daily", "similar-home", "rotation"]) {
    expect(app.shows("id:" + id)).toBe(false);
  }
  for (const text of ["MOST PLAYED", "Daily mix", "MORE BY", "Ado", "Late drive", "Breaking Bad"]) {
    expect(shown(text)).toBe(false);
  }

  await app.press("id:side-Artists");
  await app.press("id:artist-a1");
  // A page reads its own record when it opens.
  await app.waitUntil(() => asked("view=detail&id=a1") === 1);
  expect(shown("A Finnish symphonic metal band.")).toBe(true);
  expect(app.shows("id:play-artist")).toBe(true);
  expect(shown("SINGLES AND EPS")).toBe(true);
  for (const text of ["SIMILAR ARTISTS", "DISCOGRAPHY", "LISTEN ELSEWHERE", "DEEZER FANS"]) {
    expect(shown(text)).toBe(false);
  }

  await app.press("id:album-al1");
  await app.waitUntil(() => asked("view=detail&id=al1") === 1);
  expect(shown("Dark Chest of Wonders")).toBe(true);
  expect(shown("Wish I Had an Angel")).toBe(true);
  expect(app.shows("id:album-play")).toBe(true);
  await app.press("id:album-play");
  await app.waitFor("id:play-pause");
  await app.waitUntil(() => asked("/v1/play/audio") > 0);
  // Artwork and analysis use subroutes. Playback needs neither track's item detail.
  const paths = app.requests().map((r) => new URL(r.url).pathname);
  expect(paths.filter((path) => /^\/v1\/items\/t[12]$/.test(path))).toEqual([]);
  expect(asked("/v1/items/t1/similar")).toBe(0);
  expect(asked("/v1/items/t2/similar")).toBe(0);
  await app.press("id:open-now-playing");
  await app.press("id:song-details");
  await app.waitUntil(() => shown("144 BPM") && shown("Harbor"));
  expect(shown("Outside library")).toBe(false);
  expect(bounded()).toBe(true);
});

test("lyrics load only on demand and a timed line seeks within the current song", async () => {
  // Wide enough for the side panel to stand beside the page.
  const { app, shown, asked } = await client(1900, {
    items: rows.map((row) => (row.id === "t1" ? { ...row, has_lyrics: true } : row)),
  });
  await app.press("id:tab-Music");
  await app.press("id:releases >> id:album-al1");
  await app.waitFor("id:album-play");
  await app.press("id:album-play");
  await app.waitFor("id:open-now-playing");
  await app.press("id:open-now-playing");
  expect(asked("/lyrics/sheet")).toBe(0);
  await app.press("id:song-lyrics");
  await app.waitFor("id:lyric-1");
  expect(shown("Later verse")).toBe(true);
  await app.press("id:lyric-1");
  await app.waitUntil(() => app.accessibility("id:lyric-1")?.selected === true);
  expect(asked("/lyrics/sheet")).toBe(1);
  // The side panel holds the queue while the large player has the lyrics.
  await app.press("id:open-queue");
  expect(app.shows("id:music-dock")).toBe(true);
  expect(app.shows("id:music-dock-lyrics")).toBe(false);
  expect(app.accessibility("id:open-lyrics")?.name).toBe("Hide lyrics");
  await app.press("id:song-lyrics");
  expect(shown("Later verse")).toBe(false);
  // The panel closed with the change of view; it offers the lyrics again.
  if (!app.shows("id:music-dock")) await app.press("id:open-queue");
  expect(app.shows("id:music-dock-lyrics")).toBe(true);
  await app.press("id:close-now-playing");
});

test("the pinned panel and the bar live on while the pages change", async () => {
  const { app, asked } = await client(1900, {
    items: rows.map((row) => (row.id === "t1" ? { ...row, has_lyrics: true } : row)),
  });
  await app.press("id:tab-Music");
  await app.press("id:releases >> id:album-al1");
  await app.waitFor("id:album-play");
  await app.press("id:album-play");
  await app.waitFor("id:open-lyrics");
  await app.press("id:open-lyrics");
  await app.waitFor("id:lyric-1");
  // Every new panel reads the lyrics once, so the reads count the panels.
  expect(asked("/lyrics/sheet")).toBe(1);
  await app.press("id:pin-music-dock");
  for (const next of ["id:side-Artists", "id:tab-Home", "id:tab-Movies", "id:tab-Music"]) {
    await app.press(next);
    expect(app.shows("id:lyric-1")).toBe(true);
  }
  await app.press("id:pin-music-dock");
  expect(app.shows("id:lyric-1")).toBe(true);
  expect(asked("/lyrics/sheet")).toBe(1);
});

test("a song and an album in another script also show the name that people know", async () => {
  const { app, shown } = await client(1300, {
    items: rows.map((row) =>
      row.id === "al1" || row.id === "t1" ? { ...row, known_as: "Known " + row.id } : row
    ),
  });
  await app.press("id:tab-Music");
  await app.press("id:releases >> id:album-al1");
  await app.waitFor("id:album-known-as");
  expect(shown("Known al1")).toBe(true);
  await app.waitUntil(() => shown("Known t1"));
  // The bar, the queue and the large player show it too.
  const names = () => app.texts().filter((text) => text.includes("Known t1")).length;
  const inList = names();
  await app.press("Play");
  await app.waitUntil(() => names() === inList + 1);
  await app.press("id:open-queue");
  await app.waitUntil(() => names() === inList + 2);
  await app.press("id:open-now-playing");
  await app.waitFor("id:now-known-as");
});

test("an artist and album without server details show only what they have", async () => {
  const { app, shown } = await client();
  await app.setViewport(400, 900);
  await app.press("id:tab-Music");
  // A narrow window folds the sidebar into a filter bar.
  await app.press("id:filter-Artists");
  await app.press("id:artist-a2");
  expect(shown("Unsorted")).toBe(true);
  expect(app.shows("id:play-artist")).toBe(true);
  await app.press("id:album-al3");
  expect(shown("Harbor")).toBe(true);
  expect(shown("RELEASED")).toBe(false);
  expect(shown("Unsorted  ·  0")).toBe(false);
});

test("Books opens a server book and an audiobook on the shared pages", async () => {
  const { app, shown, bounded } = await client();
  await app.press("id:tab-Books");
  await app.press("id:recent-b1");
  expect(shown("The Night Circus")).toBe(true);
  expect(shown("Erin Morgenstern  ·  2011")).toBe(true);
  expect(app.accessibility("id:read")?.name).toContain("Read");
  expect(shown("Read excerpt")).toBe(false);

  await app.press("id:tab-Books");
  await app.press("id:audiobooks-ab1");
  expect(shown("Quiet Rooms")).toBe(true);
  expect(shown("Start listening")).toBe(true);
  await app.waitFor("id:episode-f-ab1-2");
  for (const text of ["Read by", "PUBLISHED", "MORE AUDIOBOOKS", "Breaking Bad"]) {
    expect(shown(text)).toBe(false);
  }
  await app.press("id:audiobook-play");
  await app.waitFor("text:CHAPTER 1 OF 2");
  expect(bounded()).toBe(true);
});

// Live audiobooks stay within the Books tab.
test("an audiobook's sidebar lists no sample podcasts on a server", async () => {
  const { app, shown } = await client();
  await app.press("id:tab-Books");
  await app.press("id:audiobooks-ab1");
  expect(shown("Quiet Rooms")).toBe(true);
  expect(shown("Fault Line Fieldnotes")).toBe(false);
  await app.press("id:side-Audiobooks");
  await app.waitFor("id:audiobook-ab1");
  await app.press("id:audiobook-ab1");
  await app.press("id:side-Overview");
  await app.waitFor("id:recent-b1");
});

test("Music's figures, rows and pages come from the server", async () => {
  const { app, shown, browses } = await client(1440, { songs: true });
  await app.press("id:tab-Music");
  await app.waitFor("id:releases");
  // Totals from the server; no listening time it did not report.
  expect(shown("2 artists")).toBe(true);
  expect(shown("4 releases")).toBe(true);
  expect(app.texts()).toContain("74");
  expect(app.texts().some((t) => /^\d+h \d+m$/.test(t))).toBe(false);
  // Recently added in the server's order: the latest addition first.
  const place = (id: string) => app.layout("id:releases >> id:album-" + id)!.x;
  expect(place("al4")).toBeLessThan(place("al1"));

  await app.press("id:side-Songs");
  await app.waitFor("id:songs");
  const first = browses("library").at(-1)!;
  expect([first.get("group"), first.get("limit")]).toEqual(["songs", "60"]);
  expect(app.shows("id:next-page")).toBe(false);
  // The next sixty songs load as the list nears its end.
  await app.scroll("id:songs", 3500);
  await app.waitUntil(() => browses("library").at(-1)!.get("offset") === "60");
  await app.scroll("id:songs", 600);
  await app.waitFor("id:track-a2/al4/bx69");

  await app.press("id:side-Artists");
  await app.waitFor("id:artist-a2");
  expect(browses("library").at(-1)!.get("group")).toBe("music");
  expect(shown("2 releases")).toBe(true);
  await app.press("id:side-Albums");
  await app.waitFor("id:album-al2");
  expect(browses("library").at(-1)!.get("group")).toBe("albums");
});

test("Music's rails read more as they scroll, and Library opens a page over its own pages", async () => {
  const extra = Array.from(
    { length: 60 },
    (_, n) =>
      item("more" + n, "records", "album", "Volume " + n, {
        parent_id: "a2",
        year: 1950 + n,
        children: 0,
      }),
  );
  const { app, browses } = await client(1440, {
    items: [...rows, ...extra],
    lists: { loved: ["t1", "t3"] },
  });
  await app.press("id:tab-Music");
  await app.waitFor("id:releases");
  const pages = (section: string) => browses("music").filter((q) => q.get("section") === section);
  expect(pages("releases").length).toBe(0);
  // The second press brings the rail within a screen of its end.
  await app.press("id:releases-next");
  await app.press("id:releases-next");
  await app.waitUntil(() => pages("releases").length === 1);
  expect(pages("releases")[0].get("offset")).toBe("16");
  expect(pages("latest_releases").length).toBe(0);

  // The heading opens its page. The chevron only folds the links.
  await app.press("id:group-Library");
  expect(app.shows("id:side-Artists")).toBe(false);
  await app.press("id:group-Library");
  await app.press("id:side-Library");
  await app.waitFor("id:library-albums");
  expect(app.accessibility("id:side-Library")?.selected).toBe(true);
  for (const name of ["Artists", "Albums", "Songs", "Genres"]) {
    expect(app.shows("id:hub-" + name)).toBe(true);
  }
  await app.press("id:hub-Albums");
  await app.waitFor("id:shelf");

  await app.press("id:side-Your library");
  await app.waitFor("id:your-songs");
  for (const name of ["Playlists", "Loved songs", "Loved albums", "Loved artists"]) {
    expect(app.shows("id:hub-" + name)).toBe(true);
  }
  // Nothing loved leaves no empty rail.
  expect(app.shows("id:your-albums")).toBe(false);
});

test("the playing list follows its server cursor only as it nears the end", async () => {
  const { app, browses, queueOps, catalog } = await client(1440, { songs: true });
  await app.press("id:tab-Music");
  await app.press("id:side-Songs");
  await app.waitFor("id:songs");
  const list = () => browses("library").filter((q) => q.get("group") === "songs");
  expect(list().length).toBe(1);
  await app.press("label:Play");
  await app.waitFor("id:play-pause");
  expect(list().length).toBe(1);
  const cursor = queueOps().find((op) => op.op === "replace").song_page;
  expect([cursor.view, cursor.group, cursor.offset]).toEqual(["library", "songs", 60]);
  const continuations = () => queueOps().filter((op) => op.op === "continue_queue");
  for (let n = 0; n < 53; n++) await app.press("id:next-item");
  expect(continuations()).toEqual([]);
  await app.press("id:next-item");
  await app.waitUntil(() => continuations().length === 1);
  expect(list().length).toBe(1);
  await app.press("id:open-queue");
  await app.waitUntil(() => app.texts().includes("74 songs"));
  const active = catalog.profile?.queue.active as { items: string[]; index: number };
  expect(active.items.length - active.index - 1).toBe(19);
});

test("playlist radio sends six distinct playlist songs and plays the server's selection", async () => {
  const ids = box.slice(1, 11).map((song) => song.id);
  const { app, resolved } = await client(1440, {
    songs: true,
    lists: { seeds: ids },
    profile: { playlists: { seeds: { name: "Road trip", tracks: ids } } },
    queues: { "radio:list": ["t2", "t4"] },
  });
  await app.press("id:tab-Music");
  await app.waitFor("Road trip");
  await app.press("Road trip >> nth=0");
  await app.waitFor("id:playlist-radio");
  await app.press("id:playlist-radio");
  await app.waitFor("id:play-pause");
  const radio = app.requests().map((r) => new URL(r.url)).filter((url) =>
    url.pathname === "/v1/music/queue" && url.searchParams.get("mix") === "radio"
  );
  expect(radio.length).toBe(1);
  const query = radio[0].searchParams;
  expect(query.has("seed_id")).toBe(false);
  const seeds = query.get("seed_ids")!.split(",");
  expect(seeds.length).toBe(6);
  expect(new Set(seeds).size).toBe(6);
  expect(seeds.every((id) => ids.includes(id))).toBe(true);
  expect(resolved()).toEqual([["t2", "t4"]]);
});

test("shuffling a 250-song playlist fills the queue before the first song ends", async () => {
  const songs = Array.from(
    { length: 250 },
    (_, n) => track("p" + n, "al1", n + 1, "Recording " + n, 90, "Nightwish"),
  );
  const ids = songs.map((song) => song.id);
  const { app, browses, queueOps, catalog } = await client(1440, {
    items: [...rows, ...songs],
    lists: { long: ids },
    profile: { playlists: { long: { name: "Long drive", tracks: ids } } },
  });
  await app.press("id:tab-Music");
  await app.waitFor("Long drive");
  await app.press("Long drive >> nth=0");
  await app.waitFor("id:playlist-facts");
  await app.press("label:Shuffle");
  await app.waitFor("id:open-queue");
  await app.press("id:open-queue");
  await app.waitUntil(() => app.texts().includes("250 songs"));
  const shuffled = browses("playlist").filter((q) => q.get("sort") === "shuffle");
  expect(shuffled.length).toBe(1);
  const seed = shuffled[0].get("seed");
  expect(seed).toMatch(/^\d+$/);
  const ops = queueOps();
  const first = ops.find((op) => op.op === "replace");
  expect(first.items.length).toBe(100);
  expect(first.song_page.sort).toBe("shuffle:" + seed);
  expect(first.song_page.list).toBe("long");
  expect(ops.filter((op) => op.op === "continue_queue").length).toBe(2);
  const active = catalog.profile?.queue.active as {
    items: string[];
    index: number;
    has_more_songs: boolean;
  };
  expect(active.index).toBe(0);
  expect(active.has_more_songs).toBe(false);
  expect(active.items).toEqual([...ids].reverse());
});

test("Play on a long playlist's card starts with its first songs, and the queue reads on", async () => {
  const songs = Array.from(
    { length: 250 },
    (_, n) => track("p" + n, "al1", n + 1, "Recording " + n, 90, "Nightwish"),
  );
  const ids = songs.map((song) => song.id);
  const { app, browses, queueOps } = await client(1440, {
    items: [...rows, ...songs],
    lists: { long: ids },
    profile: { playlists: { long: { name: "Long drive", tracks: ids } } },
  });
  await app.press("id:tab-Music");
  await app.waitFor("Long drive");
  const read = () => browses("playlist").filter((q) => q.get("list") === "long");
  await app.rightClick("id:playlist-Long drive");
  await app.press("id:action-Play");
  await app.waitFor("id:play-pause");
  expect(read().filter((q) => Number(q.get("offset")) > 0)).toEqual([]);
  const first = queueOps().find((op) => op.op === "replace");
  expect(first.items).toEqual(ids.slice(0, 100));
  expect(first.song_page).toMatchObject({ view: "playlist", list: "long", offset: 100 });
  // The other actions take the whole list.
  await app.rightClick("id:playlist-Long drive");
  await app.press("id:action-Add to queue");
  await app.waitUntil(() => read().some((q) => q.get("offset") === "200"));
});

test("a long saved queue keeps its order", async () => {
  const songs = Array.from(
    { length: 420 },
    (_, n) => track("p" + n, "al1", n + 1, "Recording " + n, 90, "Nightwish"),
  );
  const ids = songs.map((song) => song.id);
  const { app, resolved } = await client(1440, {
    items: [...rows, ...songs],
    profile: { queue: { active: { items: ids, index: 310, position_ms: 0 } } },
  });
  await app.waitUntil(() => resolved().length === 5);
  expect(resolved().flat().sort()).toEqual([...ids].sort());
  await app.press("id:tab-Music");
  await app.waitFor("text:Recording 310");
});

test("a mix says why a song is in it, unless most songs share the reason", async () => {
  const { app, shown } = await client(1440, {
    mixes: [{
      id: "moment",
      mix: "made",
      kind: "moment",
      title: "Metal this evening",
      title_say: { code: "genre_this_evening", values: { genre: "Metal" } },
      description: "",
      description_say: { code: "genre_at_this_time", values: { genre: "Metal" } },
      available: true,
      drawing: false,
      covers: [],
    }],
    queues: { moment: ["t3", "t1", "t2", "t4"] },
    reasons: {
      t3: { code: "song_like", values: { song: "Nemo", artist: "Nightwish" } },
      t1: { code: "song_genre", values: { genre: "Metal" } },
      t2: { code: "song_genre", values: { genre: "Metal" } },
      t4: { code: "song_genre", values: { genre: "Metal" } },
    },
  });
  await app.press("id:tab-Music");
  await app.press("id:mix-moment");
  await app.waitFor("text:Sounds like “Nemo” by Nightwish");
  expect(shown("Metal this evening")).toBe(true);
  expect(shown("Because you often play Metal at this time of day")).toBe(true);
  expect(["t1", "t2", "t4"].filter((id) => app.shows("id:reason-" + id))).toEqual([]);
  const read = app.requests().map((r) => new URL(r.url))
    .find((url) => url.pathname === "/v1/music/mixes");
  expect(read!.searchParams.get("utc_offset")).toBe(String(-new Date().getTimezoneOffset()));
});

test("mixes, radio and shuffles are queued by the server", async () => {
  const { app, shown, asked, browses, resolved } = await client(1440, {
    mixes: [
      {
        id: "daily",
        mix: "daily",
        kind: "daily",
        title: "Daily mix",
        description: "Songs you return to",
        available: true,
        drawing: false,
        covers: [],
      },
      {
        id: "deep",
        mix: "rediscover",
        kind: "rediscover",
        title: "Deep cuts",
        description: "Rarely played",
        available: false,
        drawing: false,
        covers: [],
      },
    ],
    queues: { daily: ["t3", "t1"], "radio:t2": ["t2", "t4"] },
    // A song played recently seeds My Radio.
    items: rows.map((r) =>
      r.id === "t2" ? { ...r, position: 30000, unit: "ms", progress_at: "2026-12-19T21:00:00Z" } : r
    ),
  });
  await app.press("id:tab-Music");
  await app.waitFor("id:mix-daily");
  expect(asked("/v1/music/mixes")).toBe(1);
  expect(app.enabled("id:mix-deep")).toBe(false);
  expect(shown("Daily mix")).toBe(true);
  // The card opens the mix, and nothing plays yet.
  await app.press("id:mix-daily");
  await app.waitUntil(() => shown("Dark Chest of Wonders"));
  expect(shown("Nothing playing")).toBe(true);
  const titles = app.texts();
  expect(titles.indexOf("Amaranth")).toBeLessThan(titles.indexOf("Dark Chest of Wonders"));
  expect(shown("Songs you return to")).toBe(true);
  // A song starts the mix from its place.
  const started = () =>
    app.requests().filter((r) => new URL(r.url).pathname === "/v1/play/audio")
      .map((r) => JSON.parse(r.body!).item);
  await app.press("text:Dark Chest of Wonders");
  await app.waitUntil(() => started().length === 1);
  expect(started()).toEqual(["t1"]);
  // The round button on the card plays what the page shows, without a new draw.
  await app.press("id:back");
  await app.waitFor("id:play-mix-daily");
  // The keyboard does the same: Enter opens the card that had the focus, Tab leads to its button.
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:mix-page"));
  await app.press("id:back");
  await app.waitFor("id:play-mix-daily");
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitUntil(() => started().length === 2);
  expect(started()[1]).toBe("t3");
  expect(app.shows("id:mix-page")).toBe(false);
  // One request brings the songs with their albums and artists.
  expect(asked("/v1/music/mixes/daily")).toBe(1);
  expect(asked("/v1/music/queue?mix=daily")).toBe(0);
  expect(resolved()).toEqual([]);

  await app.press("id:my-radio");
  await app.waitUntil(() => asked("mix=radio&seed_id=t2") === 1);
  await app.waitUntil(() => resolved().length === 1);
  expect(resolved()[0]).toEqual(["t2", "t4"]);

  await app.press("id:shuffle-library");
  await app.waitUntil(() => browses("shuffle").length === 1);
  const library = browses("shuffle")[0];
  expect([library.get("group"), library.get("limit"), library.get("id")]).toEqual([
    "songs",
    "100",
    null,
  ]);

  await app.press("id:side-Artists");
  await app.press("id:artist-a1");
  await app.waitFor("id:play-artist");
  // Both Play and the artist details use the server's count of all tracks.
  expect(shown("3 SONGS")).toBe(true);
  await app.press("id:artist-details");
  await app.waitFor("id:artist-facts");
  expect(shown("3 songs")).toBe(true);
  await app.press("id:play-artist");
  await app.waitUntil(() => browses("library").some((q) => q.get("sort") === "popular"));
  const artist = browses("library").find((q) => q.get("sort") === "popular")!;
  expect([artist.get("group"), artist.get("id"), artist.get("limit")]).toEqual([
    "songs",
    "a1",
    "100",
  ]);
  await app.press("id:shuffle-artist");
  await app.waitUntil(() => browses("shuffle").length === 2);
  expect(browses("shuffle")[1].get("id")).toBe("a1");
});

test("Music takes presses while its mixes have covers but no leading artist", async () => {
  // Without an artist's picture a mix shows the liquid art, colored by its covers.
  const { app, asked } = await client(1500, {
    mixes: ["daily", "deep", "late", "loud"].map((id) => ({
      id,
      mix: "daily" as const,
      kind: "daily",
      title: "Mix " + id,
      description: "",
      available: true,
      drawing: false,
      covers: [{ id: "al1", role: "cover" }],
    })),
  });
  await app.press("id:tab-Music");
  await app.waitFor("id:mix-daily");
  await app.wait(500);
  // Each card reads its colors once. Art that is made again and again leaves no turn for a press.
  expect(asked("/v1/items/al1/artwork/cover")).toBeLessThan(20);
  await app.press("id:side-Albums");
  await app.waitUntil(() => !app.shows("id:mix-daily"));
}, 30000);

test("new mixes are drawn while the old ones stay, and a first set shows as loading", async () => {
  const mix = (id: string, title: string, available = true, drawing = false) => ({
    id,
    mix: "daily" as const,
    kind: "daily" as const,
    title,
    description: "",
    available,
    drawing,
    covers: [],
  });
  const { app, asked, shown, catalog } = await client(1500, {
    mixes: [mix("daily", "Not yet", false, true)],
  });
  await app.press("id:tab-Music");
  await app.waitUntil(() => asked("/v1/music/mixes") === 1);
  await app.wait(300);
  expect(app.shows("id:mixes-heading")).toBe(true);
  expect(shown("Not yet")).toBe(false);
  catalog.mixes = [mix("daily", "First mix")];
  await app.waitFor("id:mix-daily", { timeout: 6000 });
  // Nobody asked for this set, so it comes without a word.
  expect(shown("Your mixes are new.")).toBe(false);

  await app.press("id:new-mixes");
  await app.waitUntil(() => shown("Making…"));
  expect(shown("First mix")).toBe(true);
  expect(shown("Your mixes are new.")).toBe(false);
  catalog.mixes = [mix("daily", "Second mix")];
  await app.waitUntil(() => shown("Your mixes are new."), { timeout: 6000 });
  expect(shown("Second mix")).toBe(true);
  expect(shown("Making…")).toBe(false);

  await app.press("id:new-mixes");
  await app.waitUntil(() => shown("Making…"));
  catalog.mixes = [mix("daily", "Second mix")];
  await app.waitUntil(() => shown("The server made no new mixes."), { timeout: 6000 });
}, 30000);

test("similar artists come from sound and listeners, mixed or one at a time", async () => {
  const like = (id: string, title: string) => item(id, "records", "artist", title, { children: 1 });
  const known = (id: string, name: string, owned?: string) => ({ id: "s-" + id, name, owned });
  const items = [
    ...rows.map((r) =>
      r.id === "a1"
        ? {
          ...r,
          details: {
            similar: [
              known("x", "Epica", "a5"),
              known("y", "Not owned"),
              known("z", "Xandria", "a6"),
            ],
          },
        }
        : r
    ),
    like("a5", "Epica"),
    like("a6", "Xandria"),
    like("a7", "Delain"),
  ] as ServerItem[];
  const { app } = await client(1440, { items });
  const order = () =>
    ["Epica", "Delain", "Xandria"].filter((name) => app.shows("label:" + name))
      .sort((a, b) => app.layout("label:" + a)!.x - app.layout("label:" + b)!.x);
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-a1");
  await app.waitFor("text:SIMILAR ARTISTS");
  // Both sources name Epica, so it comes first.
  await app.waitUntil(() => order().length === 3);
  expect(order()).toEqual(["Epica", "Delain", "Xandria"]);
  expect(app.shows("Not owned")).toBe(false);
  expect(app.texts().includes("DISCOGRAPHY")).toBe(false);
  await app.press("By sound");
  await app.waitUntil(() => order().length === 2);
  expect(order()).toEqual(["Epica", "Delain"]);
  await app.press("By listeners");
  await app.waitUntil(() => order().includes("Xandria"));
  expect(order()).toEqual(["Epica", "Xandria"]);
});

test("songs start at their beginning, and an artist's popular songs come first", async () => {
  const left = rows.map((r) => r.kind === "track" ? { ...r, position: 90_000 } : r);
  const { app } = await client(1440, { items: left, popular: ["t3", "t2"] });
  const bodies = (path: string) =>
    app.requests()
      .filter((r) => r.method !== "GET" && new URL(r.url).pathname === path)
      .map((r) => JSON.parse(r.body!));
  const played = () => bodies("/v1/play/audio");
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-a1");
  // What the library lacks can be requested. Singles stay out.
  await app.waitFor("id:request-album-r2");
  expect(app.shows("id:request-album-r1")).toBe(false);
  expect(app.shows("id:request-album-r3")).toBe(false);
  await app.press("id:play-artist");
  await app.waitUntil(() => played().length === 1);
  expect(played()[0]).toMatchObject({ item: "t3", intent: "start" });
  const queued = app.requests().filter((r) => r.body?.includes('"op":"replace"')).at(-1)!;
  expect(JSON.parse(queued.body!).items).toEqual(["t3", "t2", "t1"]);
  // An album's own Play follows the same rule.
  await app.press("id:album-al1 >> nth=0");
  await app.press("id:album-play");
  await app.waitUntil(() => played().length === 2);
  expect(played()[1]).toMatchObject({ intent: "start" });
});

test("card menus ask the server for an album's or artist's songs", async () => {
  const { app, browses } = await client();
  await app.press("id:tab-Music");
  await app.waitFor("id:releases >> id:album-al1");
  // A server card holds a preview, so Play reads the album's songs.
  await app.rightClick("id:releases >> id:album-al1");
  await app.press("id:action-Play");
  await app.waitUntil(() =>
    browses("library").some((q) => q.get("sort") === "sequence" && q.get("id") === "al1")
  );
  await app.waitFor("id:play-pause");
  await app.rightClick("id:artist-a1");
  await app.press("id:action-Shuffle");
  await app.waitUntil(() => browses("shuffle").some((q) => q.get("id") === "a1"));
});

test("a playlist's songs leave Loved songs in one request", async () => {
  const { app } = await client(1440, {
    lists: { p1: ["t1", "t2"] },
    profile: {
      loved: { t1: true, t2: true, elsewhere: true },
      playlists: { p1: { name: "Drive", tracks: ["t1", "t2"] } },
    },
  });
  await app.press("id:tab-Music");
  await app.press("id:side-Playlists");
  await app.waitFor("id:playlist-Drive");
  await app.rightClick("id:playlist-Drive");
  await app.press("id:action-Remove from loved songs");
  const edits = () => app.requests().filter((r) => r.url.endsWith("/v1/profile/loved/ops"));
  await app.waitUntil(() => edits().length > 0);
  await app.wait(300);
  expect(edits().map((r) => JSON.parse(r.body!))).toMatchObject([
    { op: "remove", items: ["t1", "t2"] },
  ]);
}, 30000);

test("an artist with more than a hundred releases loads the rest as its page nears the end", async () => {
  const releases = Array.from(
    { length: 105 },
    (_, n) =>
      item("r" + n, "records", "album", "Release " + n, {
        parent_id: "a9",
        year: 1900 + n,
        release_type: "Album",
      }),
  );
  const prolific = item("a9", "records", "artist", "Prolific", { children: 105 });
  const { app, browses } = await client(1440, { items: [...rows, prolific, ...releases] });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-a9");
  // Every release shows, without a button for the rest.
  await app.waitFor("id:album-r5");
  expect(app.shows("id:releases-all")).toBe(false);
  await app.scroll("id:page", 20000);
  await app.waitUntil(() => browses("detail").length === 2);
  expect(browses("detail").map((q) => [q.get("id"), q.get("offset")])).toEqual([
    ["a9", "0"],
    ["a9", "100"],
  ]);
  await app.waitUntil(() => app.texts().includes("105"));
  await app.waitFor("id:album-r0");
  expect(app.texts().includes("Release 0")).toBe(true);
  expect(app.shows("id:next-page")).toBe(false);
  await app.scroll("id:page", -400);
  await app.scroll("id:page", 400);
  expect(browses("detail").length).toBe(2);
});

test(
  "a server playlist shows its length, searches its songs, and Autopilot adds to its queue",
  async () => {
    const { app, browses } = await client(1440, {
      lists: { p1: ["t1", "t2", "t3"] },
      profile: { playlists: { p1: { name: "Drive", tracks: ["t1", "t2", "t3"] } } },
      queues: { "dj:echo": ["t4"] },
    });
    await app.press("id:tab-Music");
    await app.waitFor("Drive");
    await app.press("Drive >> nth=0");
    await app.waitFor("id:playlist-search");
    await app.waitUntil(() => app.shows("RUNTIME"));
    expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe("3");

    // The server searches the playlist; the facts stay those of the whole list.
    await app.type("id:playlist-search", "zzz");
    await app.waitUntil(() => browses("playlist").some((q) => q.get("q") === "zzz"));
    await app.waitFor("No songs match this search.");
    expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe("3");
    await app.press("id:playlist-search-clear");
    await app.waitUntil(() => !app.shows("No songs match this search."));

    await app.press("Play");
    await app.press("id:open-queue");
    await app.waitFor("id:autopilot");
    await app.press("id:autopilot");
    await app.press("id:autopilot-echo");
    await app.waitFor("Autopilot: More like this");
    await app.waitUntil(() => app.shows("AUTO"));
    expect(app.shows("UP NEXT · 3")).toBe(true);

    await app.press("id:autopilot");
    await app.press("id:autopilot-off");
    await app.waitUntil(() => !app.shows("Autopilot: More like this"));
    expect(app.shows("UP NEXT · 2")).toBe(true);
  },
  60000,
);

test("a song goes from the queue to a playlist, and both have a menu", async () => {
  const { app } = await client(1440, {
    lists: { p1: ["t1", "t2", "t3"] },
    profile: { playlists: { p1: { name: "Drive", tracks: ["t1", "t2", "t3"] } } },
  });
  await app.press("id:tab-Music");
  await app.waitFor("Drive");
  await app.press("Drive >> nth=0");
  await app.waitFor("id:playlist-search");
  await app.waitUntil(() => app.shows("RUNTIME"));
  await app.press("Play");
  await app.press("id:open-queue");
  await app.waitFor("id:queue-row-0");
  await app.drag("id:queue-row-0", "id:playlist/p1");
  await app.waitUntil(() =>
    app.requests().some((r) => {
      const { op, id, items } = JSON.parse(r.body || "{}");
      return op === "add" && id === "p1" && items.join() === "t2";
    })
  );

  await app.rightClick("id:queue-row-0");
  await app.waitFor("id:action-Remove from queue");
  expect(app.shows("id:action-Go to artist")).toBe(true);
  // This server is older and cannot leave a song out of what it learns.
  expect(app.shows("id:action-Do not learn from this")).toBe(false);
  await app.press("id:action-Song details");
  await app.waitUntil(() => !app.shows("id:action-Remove from queue"));
  await app.keyboard.press("escape");

  await app.rightClick("id:playlist/p1");
  await app.waitFor("id:action-Rename");
  expect(app.shows("id:action-Delete playlist")).toBe(true);
  await app.press("id:action-Rename");
  await app.waitFor("Rename playlist");
}, 60000);

test("a song and a playlist can be left out of what Heya learns", async () => {
  const { app } = await client(1440, {
    lists: { p1: ["t1", "t2", "t3"] },
    profile: {
      unlearned: { t3: true },
      playlists: { p1: { name: "Drive", tracks: ["t1", "t2", "t3"] } },
    },
  });
  const sent = () =>
    app.requests().flatMap(({ url, body }) => {
      const { op, id, item, items, learn } = JSON.parse(body || "{}");
      const section = /profile\/(\w+)\/ops/.exec(url)?.[1];
      return section ? [[section, op, id ?? item ?? items.join(), learn].join(" ").trim()] : [];
    });
  await app.press("id:tab-Music");
  await app.waitFor("Drive");
  await app.press("Drive >> nth=0");
  await app.waitFor("id:playlist-search");
  await app.waitUntil(() => app.shows("RUNTIME"));

  await app.rightClick("Dark Chest of Wonders");
  await app.press("id:action-Do not learn from this");
  await app.waitUntil(() => sent().includes("unlearned add t1"));
  await app.press("Undo");
  await app.waitUntil(() => sent().includes("unlearned remove t1"));
  await app.rightClick("Amaranth >> nth=0");
  await app.waitFor("id:action-Learn from this again");
  await app.keyboard.press("escape");

  await app.rightClick("id:playlist/p1");
  await app.press("id:action-Do not learn from this");
  await app.waitUntil(() => sent().includes("playlists learn p1 false"));
  await app.rightClick("id:playlist/p1");
  await app.press("id:action-Learn from this again");
  await app.waitUntil(() => sent().includes("playlists learn p1 true"));
}, 60000);

test("automatic lists fill themselves, and a smart playlist keeps its rules", async () => {
  const { app, browses, shown } = await client(1440, {
    lists: { "smart:fresh": ["t2", "t1"], "smart:rules": ["t3", "t1"] },
  });
  await app.press("id:tab-Music");
  await app.waitFor("Fresh Music");
  // The built-in playlists stay, also without songs, and count as playlists.
  expect(shown("Recently Added")).toBe(true);
  expect(shown("Loved songs")).toBe(true);
  await app.press("Fresh Music >> nth=0");
  await app.waitFor("id:playlist-facts");
  await app.waitUntil(() => app.texts()[app.texts().indexOf("SONGS") + 1] === "2");
  expect(shown("Wish I Had an Angel")).toBe(true);

  await app.press("id:side-Playlists");
  await app.press("id:new-smart-playlist");
  expect(app.shows("Add a rule, or start from one of the examples.")).toBe(true);
  await app.press("id:smart-start-calm");
  await app.waitFor("id:smart-copy");
  const rules = JSON.parse(browses("smart").map((q) => q.get("rules")).filter(Boolean).at(-1)!);
  expect(rules).toEqual({
    match: "all",
    rules: [{ field: "describe", text: "calm acoustic evening" }, { field: "length", to: 8 }],
    sort: "closest",
    limit: 100,
  });
  expect(shown("2 songs  ·  8 min")).toBe(true);

  await app.press("id:smart-save");
  await app.type("id:playlist-name", "Evenings");
  await app.press("id:playlist-name-save");
  await app.waitFor("SMART PLAYLIST");
  await app.waitUntil(() => app.texts()[app.texts().indexOf("SONGS") + 1] === "2");
  expect(shown("Evenings")).toBe(true);
  // The rules open for a change, and the playlist shows again once they are saved.
  await app.press("id:edit-rules");
  await app.waitFor("id:smart-update");
  expect(app.shows("Description")).toBe(true);
  expect(app.shows("Up to 100 songs")).toBe(true);
  await app.press("id:smart-add-rule");
  expect(app.accessibility("id:smart-update")?.disabled).toBe(true);
  await app.press("id:smart-start-unheard");
  await app.press("id:smart-update");
  await app.waitFor("SMART PLAYLIST");
  await app.press("id:edit-rules");
  await app.waitFor("id:smart-update");
  expect(app.shows("Plays")).toBe(true);
  expect(app.shows("Description")).toBe(false);
});

const place = (more: Record<string, unknown>, account = [origin, "owner"]) => ({
  "heya.place": JSON.stringify({
    version: 1,
    account: JSON.stringify(account),
    section: { name: "Home", tab: "Home", area: "", query: "", filter: "", sort: "newest" },
    player: false,
    panel: false,
    menuHidden: false,
    ...more,
  }),
});
const waiting = { queue: { active: { items: ["t1", "t3"], index: 1, position_ms: 61000 } } };

test("Heya opens on Home with the bar and the queue, as it was closed", async () => {
  const { app } = await client(1440, {
    profile: waiting,
    storage: {
      ...place({ player: true, panel: true }),
      "heya.musicPanel": '{"open":true,"pinned":false,"tab":"queue"}',
    },
  });
  await app.waitFor("label:Open Amaranth");
  expect(app.accessibility("id:tab-Home")?.selected).toBe(true);
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  await app.waitFor("id:music-dock");
  // Stopped music leaves no bar behind.
  await app.press("id:stop");
  await app.waitUntil(() => !app.shows("id:play-pause"));
});

test("Heya opens the album of the last time, and Back leads to its section", async () => {
  const { app } = await client(1440, {
    storage: place({
      section: { name: "Music", tab: "Music", area: "Albums" },
      record: { kind: "album", id: "al1" },
    }),
  });
  await app.waitFor("text:Dark Chest of Wonders");
  await app.press("id:back");
  await app.waitUntil(() => app.accessibility("id:side-Albums")?.selected === true);
});

test("the place of another account does not open", async () => {
  const { app } = await client(1440, {
    storage: place({ section: { name: "Music", tab: "Music", area: "Albums" } }, [
      origin,
      "someone",
    ]),
  });
  await app.waitUntil(() => app.accessibility("id:tab-Home")?.selected === true);
});

test("a saved queue waits paused in Music and plays from its place", async () => {
  const { app, resolved } = await client(1440, {
    profile: { queue: { active: { items: ["t1", "t3", "t4"], index: 1, position_ms: 61000 } } },
  });
  const played = () =>
    app.requests()
      .filter((r) => r.method === "POST" && new URL(r.url).pathname === "/v1/play/audio")
      .map((r) => JSON.parse(r.body!));
  await app.waitUntil(() => resolved().length > 0);
  // Other sections have no bar until something plays.
  expect(app.shows("id:play-pause")).toBe(false);
  await app.press("id:tab-Music");
  await app.waitFor("label:Open Amaranth");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  expect(app.shows("1:01")).toBe(true);
  expect(played()).toEqual([]);
  await app.press("id:play-pause");
  await app.waitUntil(() => played().length === 1);
  expect(played()[0]).toMatchObject({ item: "t3", context: "queue", intent: "resume" });
  await app.waitFor("text:Audio playback needs a desktop audio output.");
  await app.press("id:tab-Home");
  expect(app.shows("id:play-pause")).toBe(true);
  // Stop empties the bar. Play then continues the same queue.
  await app.press("id:stop");
  await app.press("id:tab-Music");
  await app.waitFor("id:idle-bar");
  expect(app.accessibility("id:play-pause")?.name).toBe("Resume queue");
  expect(app.shows("id:previous-item")).toBe(true);
});

test("a song goes on where this device left it, and by itself after a reload", async () => {
  const active = { items: ["t1", "t3", "t4"], index: 1, position_ms: 0 };
  const left = (extra: object) => ({
    "heya.song-place": JSON.stringify({
      song: "t3",
      index: 1,
      seconds: 95,
      playing: false,
      account: origin + "/owner",
      at: Date.now(),
      ...extra,
    }),
  });
  const sent = (app: Awaited<ReturnType<typeof client>>["app"]) =>
    app.requests()
      .filter((r) => r.method === "POST" && new URL(r.url).pathname === "/v1/play/audio")
      .map((r) => JSON.parse(r.body!));
  const waits = await client(1440, {
    profile: { queue: { active } },
    storage: left({}),
  });
  await waits.app.press("id:tab-Music");
  await waits.app.waitFor("1:35");
  expect(sent(waits.app)).toEqual([]);
  // Another song of the queue, or another account, does not take the place.
  const other = await client(1440, {
    profile: { queue: { active } },
    storage: left({ song: "t1", index: 0, playing: true }),
  });
  await other.app.press("id:tab-Music");
  await other.app.waitFor("label:Open Amaranth");
  expect(other.app.shows("1:35")).toBe(false);
  const goes = await client(1440, {
    profile: { queue: { active } },
    storage: left({ playing: true }),
  });
  await goes.app.waitUntil(() => sent(goes.app).length > 0);
  expect(sent(goes.app)[0]).toMatchObject({ item: "t3", context: "queue", intent: "resume" });
});

test("another language redraws the pages, and the song, the queue and Back stay", async () => {
  const { app, shown, asked, queueOps } = await client(1440, {
    songs: true,
    storage: { "heya.language": "en" },
  });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-a1");
  await app.press("id:album-al1");
  await app.waitFor("id:album-play");
  await app.press("id:album-play");
  await app.waitFor("id:play-pause");
  await app.waitUntil(() => asked("/v1/play/audio") === 1);
  await app.press("id:open-queue");
  await app.waitFor("id:queue-row-0");
  const [starts, changes] = [asked("/v1/play/audio"), queueOps().length];
  await app.press("id:settings");
  await openArea(app, "Appearance");
  // The panel makes room for Settings, so it opens again here.
  if (!app.shows("id:queue-row-0")) await app.press("id:open-queue");
  await app.waitFor("id:queue-row-0");
  await app.press("id:program-language");
  await app.press("text:Deutsch");
  await app.waitUntil(() => shown("Deutsch"));
  await app.waitFor("id:appearance-preview");
  // The player outlives the redraw: no second start, and the queue is not sent again.
  expect(asked("/v1/play/audio")).toBe(starts);
  expect(queueOps().length).toBe(changes);
  expect(app.shows("id:play-pause")).toBe(true);
  expect(app.shows("id:queue-row-0")).toBe(true);
  await app.press("id:back");
  await app.waitFor("id:album-play");
  if (!app.shows("id:queue-row-0")) await app.press("id:open-queue");
  await app.waitFor("id:queue-row-0");
  expect(asked("/v1/play/audio")).toBe(starts);
});
