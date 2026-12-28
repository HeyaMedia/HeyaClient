// The concerts and the news on an artist's page, with an invented artist, places and songs.
import { expect, open, test } from "nsh/test";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const songs = [
  { title: "Harbor Bells", tape: true },
  { title: "Night Ferry", song: "t1" },
  { title: "Kept Away", song: "t9" },
  { title: "Low Tide", song: null, part: "Encore", original_artist: "Orla Finch" },
];
const concert = (id: string, day: string, city: string, country: string, extra = {}) => ({
  source: "sets",
  id,
  day,
  local_time: "20:00",
  status: "planned",
  venue: city + " Hall",
  city,
  country,
  url: "https://sets.test/" + id,
  songs: [],
  ...extra,
});
const full = {
  sources: [{ id: "sets", name: "setlist.fm", url: "https://www.setlist.fm/" }],
  coming: [
    concert("c1", "2027-03-14", "Lyon", "FR"),
    concert("c2", "2027-03-20", "Boston", "US"),
    concert("c3", "2027-03-22", "Denver", "US", { status: "cancelled" }),
  ],
  past: [concert("p1", "2026-11-02", "Oslo", "NO", { status: "over", songs })],
};
const stories = [1, 2, 3, 4, 5].map((n) => ({
  title: "Mira Vale sings, part " + n,
  url: "https://paper.test/" + n,
  published_at: `2026-12-0${n}T09:00:00Z`,
  paper: "Harbor Post",
  paper_url: "https://paper.test/",
}));
async function artist(answers: object[], shape = {}) {
  let asked = 0;
  const app = await open("../App.tsx", {
    width: 1360,
    height: 860,
    platform: "macos",
    clock: {},
    storage: signedInStorage,
    network: browseNetwork(
      {
        libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
        items: [
          { id: "a1", library_id: "records", kind: "artist", title: "Mira Vale", children: 1 },
          {
            id: "al1",
            library_id: "records",
            kind: "album",
            title: "Tides",
            parent_id: "a1",
            children: 1,
          },
          {
            id: "t1",
            library_id: "records",
            kind: "track",
            title: "Night Ferry",
            parent_id: "al1",
            number: 1,
            children: 0,
          },
        ],
      },
      (r) =>
        r.url.endsWith("/a1/concerts")
          ? { body: answers[Math.min(asked++, answers.length - 1)] }
          : r.url.endsWith("/a1/news")
          ? { body: { state: "ready", stories } }
          : undefined,
    ),
    ...shape,
  });
  await app.press("text:Music");
  await app.press("text:Artists >> nth=0");
  await app.press("text:Mira Vale >> nth=0");
  await app.waitFor("id:artist-name");
  return { app, asked: () => asked };
}

test("concerts at home come first, and a past one shows its songs", async () => {
  const { app } = await artist([{ state: "ready", ...full }]);
  await app.waitFor("text:Boston Hall");
  expect(app.count("text:Lyon Hall")).toBe(0);
  await app.press("id:more-concerts");
  await app.waitFor("text:Lyon Hall");
  await app.waitFor("id:link-setlist.fm");
  await app.press("id:filter-Past @ concerts");
  await app.press("id:concert-sets:p1");
  await app.waitFor("text:Encore");
  await app.waitFor("id:play-set");
  await app.waitFor("text:2 songs are not in your library and stay out of the playlist.");
  // The server did not give this song to the account.
  expect(app.count("text:Kept Away")).toBe(0);
});

test("without concerts nothing shows, and a waiting server is asked again", async () => {
  const none = { sources: [], coming: [], past: [] };
  const { app, asked } = await artist([
    { state: "pending", ...none },
    { state: "ready", ...none },
  ]);
  await app.waitUntil(() => asked() === 1);
  await app.clock!.runFor(2100);
  await app.waitUntil(() => asked() === 2);
  expect(app.count("id:concerts")).toBe(0);
});

test("the news name their paper, and the rest waits behind a button", async () => {
  const { app } = await artist([{ state: "ready", sources: [], coming: [], past: [] }]);
  await app.waitFor("text:Mira Vale sings, part 1");
  expect(app.count("text:Mira Vale sings, part 5")).toBe(0);
  await app.press("id:more-news");
  await app.waitFor("text:Mira Vale sings, part 5");
});
