// The shelf and the page of new and coming albums, on made-up answers.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { origin, signedInStorage } from "./fixtures/server";

const slow = { timeout: 8000 };
const inDays = (n: number) => {
  const at = new Date(Date.now() + n * 86_400_000);
  const two = (v: number) => String(v).padStart(2, "0");
  return [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join("-");
};
const release = (id: string, title: string, days: number, more: object = {}) => ({
  id,
  artist_id: "vandyk",
  artist: "Paul van Dyk",
  title,
  type: "Album",
  date: inDays(days),
  cover: null,
  album_id: null,
  ...more,
});
const catalog: Catalog = {
  libraries: [{ id: "s", name: "Music", kind: "music", roots: 1 }],
  items: [
    { id: "vandyk", kind: "artist", library_id: "s", title: "Paul van Dyk", children: 1 },
    {
      id: "seven",
      kind: "album",
      library_id: "s",
      title: "Seven Ways",
      parent_id: "vandyk",
      children: 1,
    },
  ],
};
async function launch(answer: object) {
  const app = await open("./App.tsx", {
    width: 1440,
    height: 1000,
    storage: { ...signedInStorage, "heya.sidebar.closed": '{"Library":false}' },
    network: {
      ["GET " + origin + "/v1/music/releases*"]: answer,
      ...browseNetwork(catalog),
    },
  });
  await app.waitFor("id:tab-Music", slow);
  await app.press("id:tab-Music");
  return app;
}
const lists = {
  body: {
    recent: [
      release("r1", "Seven Ways", -3, { album_id: "seven" }),
      release("r2", "Night Ride", -1, { type: "EP" }),
    ],
    coming: [release("r3", "Next Year", 5)],
  },
};

test("new releases stand on Music's start and on a page of their own", async () => {
  const app = await launch(lists);
  await app.waitFor("id:release-r1", slow);
  // What is still to come waits on the page.
  expect(app.shows("id:release-r3")).toBe(false);
  await app.press("id:see-all-new-releases");
  await app.waitFor("id:release-r3", slow);
  expect(app.accessibility("id:release-r3")?.name).toBe("Next Year, Paul van Dyk, In 5 days");
  expect(app.accessibility("id:release-r1")?.name)
    .toBe("Seven Ways, Paul van Dyk, 3 days ago, In your library");
  await app.press("text:Singles too");
  await app.waitUntil(() =>
    app.requests().some((r) => r.url.endsWith("/v1/music/releases?singles=true"))
  );
  // An album that is not here leads to its artist.
  await app.press("id:release-r2");
  await app.waitUntil(() => !app.shows("id:new-releases-page"), slow);
});

test("an older server has no shelf, and its page says why", async () => {
  const app = await launch({ status: 404, body: { code: "not_found" } });
  await app.waitFor("id:side-New releases", slow);
  await app.wait(300);
  expect(app.shows("id:see-all-new-releases")).toBe(false);
  await app.press("id:side-New releases");
  await app.waitFor(
    "text:This server does not list new releases yet. It needs a newer version.",
    slow,
  );
});
