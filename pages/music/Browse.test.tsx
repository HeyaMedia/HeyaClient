import { expect, test } from "nsh/test";
import { lanterns, openMusic } from "../../tests/support/music";

const window = { file: "../../App.tsx", width: 1440, height: 900 };

type App = Awaited<ReturnType<typeof openMusic>>;

/** The last page of a group that the app asked for. */
const asked = (app: App, group: string) =>
  app.requests().map((r) => new URL(r.url)).filter((url) =>
    url.pathname === "/v1/browse" && url.searchParams.get("view") === "library" &&
    url.searchParams.get("group") === group
  ).at(-1)?.searchParams;

/** Two artists, with an album and a song of each from another decade and genre. */
function records() {
  const catalog = lanterns();
  const library_id = catalog.items[0].library_id;
  const base = { library_id, children: 0, playable: true };
  catalog.items.push(
    { ...base, id: "jz", kind: "artist", title: "Zoot", genres: ["Jazz"], children: 1 },
    {
      ...base,
      id: "jz-al",
      kind: "album",
      title: "Blue hour",
      parent_id: "jz",
      genres: ["Jazz"],
      year: 1959,
      children: 1,
    },
    {
      ...base,
      id: "jz-t",
      kind: "track",
      title: "Late set",
      parent_id: "jz-al",
      genres: ["Jazz"],
      year: 1959,
    },
  );
  return catalog;
}

async function pickGenre(app: App) {
  await app.press("id:library-filter");
  await app.waitFor("id:library-field-genre");
  await app.press("id:library-field-genre");
  await app.waitFor("id:facet-Jazz");
  await app.press("id:facet-Jazz");
}

test("Music keeps the order of the albums across navigation", async () => {
  const app = await openMusic(window);
  await app.press("id:tab-Music");
  await app.press("id:side-Albums");
  await app.waitFor("id:library-sort");
  await app.press("id:library-sort");
  await app.press("id:library-sort-artist");
  await app.waitFor("Sort: Artist, A to Z");
  await app.press("id:side-Artists");
  await app.press("id:side-Albums");
  await app.waitFor("Sort: Artist, A to Z");
}, 60000);

for (
  const [page, group, one, other] of [
    ["Artists", "music", "id:artist-jz", "id:artist-a1"],
    ["Albums", "albums", "id:album-jz-al", "id:album-al1"],
    ["Songs", "songs", "text:Late set", "id:track-sort-title"],
  ]
) {
  test(page + " have the filters and looks of a film library", async () => {
    const app = await openMusic(window, records());
    await app.press("id:tab-Music");
    await app.press("id:side-" + page);
    await app.waitFor(one);
    expect(app.shows(other)).toBe(true);
    await pickGenre(app);
    await app.waitUntil(() => asked(app, group)?.get("genre") === "Jazz");
    await app.waitFor(one);
    if (group !== "songs") await app.waitUntil(() => !app.shows(other));
    // The other pages keep filters of their own.
    await app.press("id:side-" + (page === "Albums" ? "Artists" : "Albums"));
    await app.waitUntil(() => {
      const next = asked(app, page === "Albums" ? "music" : "albums");
      return !!next && !next.has("genre");
    });
    await app.press("id:side-" + page);
    await app.waitFor("id:library-filter-clear");
    await app.press("id:library-filter-clear");
    // The whole list may come from the pages kept on the device.
    await app.waitUntil(() => !app.shows("id:library-filter-clear"));
    await app.waitFor(other);

    // As lines and as covers.
    const view = async (mode: string) => {
      await app.press("id:library-view");
      await app.press("id:library-view-" + mode);
    };
    const tile = group === "songs" ? "id:song-jz/jz-al/jz-t" : one;
    await view("list");
    await app.waitUntil(() => !app.shows("id:library-size"));
    await app.waitFor(one);
    if (group === "songs") expect(app.shows("id:track-sort-title")).toBe(false);
    else expect(app.layout(one)!.height).toBeLessThan(62);
    await view("posters");
    await app.waitFor("id:library-size");
    await app.waitFor(tile);
    const cover = app.layout(tile)!;
    expect(Math.abs(cover.width - cover.height)).toBeLessThan(2);
  }, 60000);
}

test("the links of Library start closed and stay as the viewer left them", async () => {
  const app = await openMusic({ ...window, storage: { "heya.sidebar.closed": "{}" } });
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Library");
  expect(app.shows("id:side-Artists")).toBe(false);
  expect(app.shows("id:side-Playlists")).toBe(true);
  await app.press("id:group-Library");
  await app.press("id:side-Artists");
  expect(app.accessibility("id:side-Library")?.selected).toBe(false);
  // Closed over the open page, the heading stands for it.
  await app.press("id:group-Library");
  expect(app.shows("id:side-Artists")).toBe(false);
  expect(app.accessibility("id:side-Library")?.selected).toBe(true);

  await app.press("id:group-Library");
  const again = await openMusic({ ...window, storage: app.storage() });
  await again.press("id:tab-Music");
  await again.waitFor("id:side-Artists");
}, 60000);

test("music lists take several filters at once, and artists none by year", async () => {
  const app = await openMusic(window, records());
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.waitFor("id:library-filters");
  await app.press("id:library-filters");
  await app.waitFor("id:filter-field-played");
  expect(app.shows("id:filter-field-years")).toBe(false);
  expect(app.shows("id:filter-field-decade")).toBe(false);
  expect(app.shows("id:filter-field-watched")).toBe(false);
  await app.press("id:library-filters-close");

  await app.press("id:side-Albums");
  await app.waitFor("id:library-filters");
  await app.press("id:library-filters");
  await app.press("id:filter-played-false");
  await app.press("id:filter-field-genre");
  await app.waitFor("id:filter-value-Jazz");
  await app.press("id:filter-value-Jazz");
  await app.press("id:filter-field-years");
  await app.type("id:filter-year-from", "1950");
  await app.press("id:library-filters-apply");
  await app.waitUntil(() => !!asked(app, "albums")?.get("filters"));
  expect(JSON.parse(asked(app, "albums")!.get("filters")!)).toEqual({
    genre: ["Jazz"],
    played: false,
    year_from: 1950,
  });
  await app.waitFor("id:filter-chip-played");
  expect(app.texts()).toContain("Never played");
  await app.press("id:filter-clear-all");
  await app.waitUntil(() => !app.shows("id:library-filter-chips"));
}, 60000);

test("a long list shows its titles before they are counted", async () => {
  const catalog = records();
  const [album] = catalog.items.filter((i) => i.id === "al1");
  for (let i = 0; i < 150; i++) {
    catalog.items.push({ ...album, id: "more" + i, title: "More " + String(i).padStart(3, "0") });
  }
  catalog.countTakes = 1200;
  const app = await openMusic(window, catalog);
  const counts = () =>
    app.requests().map((r) => new URL(r.url).searchParams).filter((q) =>
      q.get("part") === "totals" && q.get("group") === "albums"
    );
  await app.press("id:tab-Music");
  await app.press("id:side-Albums");
  await app.waitFor("id:library-sort");
  await app.press("id:library-sort");
  await app.press("id:library-sort-title");
  await app.waitFor("id:album-more0");
  expect(app.texts().some((t) => /^\d+ albums$/.test(t))).toBe(false);
  expect(app.shows("id:letter-rail")).toBe(false);
  await app.waitFor("id:letter-rail");
  expect(app.texts().join(" ")).toContain("152 albums");
  const before = counts().length;
  expect(before).toBeGreaterThan(0);
  // The filters stay in reach while the new list is counted.
  await app.press("id:library-sort");
  await app.press("id:library-sort-year");
  await app.waitUntil(() => counts().length === before + 1);
  expect(app.shows("id:library-filter")).toBe(true);
  await app.waitUntil(() => app.texts().join(" ").includes("152 albums"));
}, 60000);
