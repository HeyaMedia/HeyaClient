// An album's printed credits, its works and the people on single tracks.
import { ranges } from "../library";
import { expect, open, test } from "nsh/test";
import type { Schema } from "../api/client";
import { editionName, editionQuality } from "../components/Editions";
import { creditsByRole, trackNotes } from "../components/MusicCredits";
import { printedNumbers } from "../components/Tracks";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { choose } from "./support/menu";

type Contributor = Schema["Contributor"];
let ordinal = 0;
export const credit = (
  role: Contributor["role"],
  name: string,
  more: Partial<Contributor> = {},
): Contributor => ({
  id: "c" + ordinal,
  ordinal: ordinal++,
  role,
  name,
  label: role,
  scope: "track",
  source: "local",
  ...more,
});
const work = (title: string, movement: string, number: number, total: number) => ({
  id: title + number,
  title,
  movement,
  number,
  total,
  source: "local" as const,
});
const none = { isrcs: [], works: [], credits: [] };
const ravel = [credit("composer", "Maurice Ravel")];

const edition = (
  release: string | null,
  tracks: string[],
  more: Partial<Schema["AlbumEdition"]> = {},
): Schema["AlbumEdition"] => ({
  album_id: "al1",
  release_id: release,
  title: "Ravel & Debussy",
  year: 1994,
  label: "Heya Classics",
  media: "CD",
  track_count: tracks.length,
  quality: { codec: "flac", lossless: true, bit_depth: 16, sample_rate: 44_100 },
  preferred: false,
  tracks: tracks.map((id) => ({ track_id: id, file_id: id + "-" + release })),
  ...more,
});

const music: Schema["MusicDetail"] = {
  editions: [
    edition(null, ["t1", "t2"], {
      preferred: true,
      media: "Digital Media",
      year: 2016,
      quality: { codec: "flac", lossless: true, bit_depth: 24, sample_rate: 96_000 },
    }),
    edition("cd", ["t3"]),
  ],
  credits: [
    credit("conductor", "Pierre Boulez", { mbid: "00000000-0000-4000-8000-000000000001" }),
    credit("orchestra", "Berliner Philharmoniker"),
    credit("performer", "Berliner Philharmoniker"),
  ],
  tracks: {
    t1: { ...none, credits: ravel, works: [work("Ma mère l’Oye", "Pavane", 1, 2)] },
    t2: { ...none, credits: ravel, works: [work("Ma mère l’Oye", "Petit Poucet", 2, 2)] },
    t3: {
      ...none,
      credits: [
        credit("composer", "Claude Debussy"),
        credit("performer", "Emma Example", { instrument: "Flute" }),
      ],
      works: [work("Syrinx", "", 1, 1)],
    },
  },
};
const base = { library_id: "records", playable: true };
export const catalog: Catalog = {
  libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
  items: [
    { ...base, id: "a1", kind: "artist", title: "Berliner Philharmoniker", children: 1 },
    {
      ...base,
      id: "al1",
      kind: "album",
      title: "Ravel & Debussy",
      parent_id: "a1",
      year: 1994,
      children: 3,
      release_type: "Album",
    },
    ...["Pavane de la Belle au bois dormant", "Petit Poucet", "Syrinx"].map((title, i) => ({
      ...base,
      id: "t" + (i + 1),
      kind: "track" as const,
      title,
      parent_id: "al1",
      number: i + 1,
      children: 0,
      duration_ms: 200_000,
    })),
  ] as Catalog["items"],
  music: { al1: music, t3: { editions: [], credits: [], tracks: { t3: music.tracks.t3 } } },
};

test("credits name the tracks of people who are not on all of them", () => {
  expect(ranges([5, 1, 2, 3, 3])).toBe("1–3, 5");
  expect(ranges([1, 2])).toBe("1, 2");
  const ids = ["t1", "t2", "t3"];
  const groups = creditsByRole(music, ids, "berliner philharmoniker");
  expect(groups.map((g) => g.role)).toEqual(["composer", "conductor", "orchestra", "performer"]);
  expect(groups[0].people.map((p) => p.note)).toEqual(["tracks 1, 2", "track 3"]);
  expect(groups[1].people[0].note).toBe("");
  expect(groups[3].people.map((p) => p.name + ": " + p.note)).toEqual([
    "Emma Example: Flute · track 3",
  ]);
  const { notes, headings } = trackNotes(music, ids, "Berliner Philharmoniker");
  expect(notes.t3).toBe("Claude Debussy, Emma Example");
  expect(headings).toEqual({ t1: "Ma mère l’Oye", t3: "Syrinx" });
});

test("two recordings of one song are no work with movements", () => {
  const twice = {
    editions: [],
    credits: [],
    tracks: {
      t1: { ...none, works: [work("A Song", "", 0, 0)] },
      t2: { ...none, works: [work("A Song", "", 0, 0)] },
    },
  };
  expect(trackNotes(twice, ["t1", "t2"], "Singer").headings).toEqual({});
});

test("a pop song does not repeat its writers in the track list", () => {
  const pop = {
    editions: [],
    credits: [],
    tracks: { t1: { ...none, credits: [credit("composer", "A Writer")] } },
  };
  expect(trackNotes(pop, ["t1"], "Singer").notes.t1).toBe("");
});

test("tracks keep their printed numbers, with a gap for a missing one", () => {
  const { numbers, discs } = printedNumbers([
    { id: "a", number: 2, disc: 1 },
    { id: "b", number: 3, disc: 1 },
    { id: "c", number: 1, disc: 2 },
  ]);
  expect(numbers).toEqual({ a: 2, b: 3, c: 1 });
  expect(discs).toEqual({ a: "Disc 1", c: "Disc 2" });
  // Two songs with one number tell nothing, so the list counts for itself.
  expect(printedNumbers([{ id: "a", number: 1 }, { id: "b", number: 1 }]).numbers).toEqual({});
});

test("an album page shows its works and credits", async () => {
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  await app.press("label:Music");
  await app.waitFor("id:releases >> id:album-al1");
  await app.press("id:releases >> id:album-al1");
  await app.waitFor("id:album-credits");
  expect(app.shows("Ma mère l’Oye")).toBe(true);
  expect(app.shows("Pierre Boulez")).toBe(true);
  expect(app.shows("tracks 1, 2")).toBe(true);
  // Choosing an edition leaves only its songs, and they play from its files.
  expect(app.accessibility("id:album-editions")?.name).toBe("Edition: All editions, 3 tracks");
  await app.press("id:album-editions");
  expect(app.shows("2016  ·  Heya Classics  ·  FLAC 24/96")).toBe(true);
  await choose(app, "CD, 1 track");
  await app.waitUntil(() => !app.shows("id:track-more-t1"));
  await app.press("id:album-play");
  await app.waitUntil(() => app.requests().some((r) => (r.body ?? "").includes('"replace"')));
  const sent = app.requests().find((r) => (r.body ?? "").includes('"replace"'))!;
  expect(sent.body).toContain('"files":["t3-cd"]');
  await app.press("id:album-editions");
  await choose(app, "All editions");
  await app.press("id:track-more-a1/al1/t3");
  await app.press("Song details");
  await app.waitFor("Syrinx");
  await app.waitFor("1 of 1");
});

test("a song's card offers the whole menu of a song, and its details", async () => {
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1500,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  await app.press("label:Music");
  await app.press("id:side-Library");
  await app.waitFor("id:library-songs");
  await app.waitFor("id:song-a1/al1/t3");
  await app.rightClick("id:song-a1/al1/t3");
  for (const entry of ["Play next", "Like", "Not for me", "Song details"]) {
    expect(app.shows(entry)).toBe(true);
  }
  await app.press("Song details");
  await app.waitFor("1 of 1");
});

test("an edition's name leads with what tells it apart", () => {
  const named = (more: Partial<Schema["AlbumEdition"]>) =>
    editionName(edition("x", ["t1", "t2"], more), "Bone Born Bomb");
  expect(named({ title: "BONE BORN BOMB", media: "Digital Media" })).toBe("Digital, 2 tracks");
  expect(named({ title: "Bone Born Bomb", media: null })).toBe("2 tracks");
  expect(named({ title: "Bone Born Bomb (Deluxe Edition)" })).toBe("Deluxe Edition, 2 tracks");
  expect(named({ title: "Bones" })).toBe("Bones, 2 tracks");
});

test("an edition's quality names the depth only where it means something", () => {
  expect(editionQuality({ codec: "mp3", lossless: false, sample_rate: 44_100 })).toBe(
    "MP3 44.1 kHz",
  );
  expect(editionQuality({ codec: "flac", lossless: true, bit_depth: 24, sample_rate: 96_000 }))
    .toBe("FLAC 24/96");
});
