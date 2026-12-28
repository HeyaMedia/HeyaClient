import type { App } from "nsh/test";
import type { LibraryLook, LibraryQuery } from "../api/libraryQuery";
import { expect, open, test } from "nsh/test";

const wide = { width: 1160, height: 900, platform: "macos", reducedMotion: true } as const;
const narrow = { ...wide, width: 390, height: 800 } as const;
const phone = { ...narrow, platform: "ios" } as const;
const screen = "../fixtures/toolbar.tsx";
function stored<T>(app: App, key: string): T {
  return JSON.parse(app.storage()["toolbar." + key]) as T;
}
const query = (app: App) => stored<LibraryQuery>(app, "query");
const look = (app: App) => stored<LibraryLook>(app, "look");

test("the advertised quick filters set the query and update the count", async () => {
  const app = await open(screen, wide);
  for (
    const [id, count] of [
      ["hdr", 96],
      ["dolby_vision", 24],
      ["hdr10_plus", 12],
      ["atmos", 47],
      ["unwatched", 362],
      ["in_progress", 13],
      ["unmatched", 3],
      ["duplicates", 7],
      ["all", 574],
    ] as const
  ) {
    await app.press("id:library-filter");
    await app.press("id:library-quick-" + id);
    expect(query(app).quick).toBe(id);
    expect(app.accessibility("id:library-count")?.label).toBe(count + " results");
  }
});

test("a short facet opens a submenu and clear returns to All", async () => {
  const app = await open(screen, wide);
  await app.press("id:library-filter");
  await app.press("id:library-field-genre");
  await app.waitFor("id:facet-Drama");
  await app.press("id:facet-Drama");
  expect(query(app).field).toEqual({ field: "genre", value: "Drama", label: "Drama" });
  expect(app.accessibility("id:library-count")?.label).toBe("89 results");
  await app.press("id:library-filter-clear");
  expect(query(app)).toEqual({ quick: "all", sort: "title", descending: false });
  expect(app.shows("id:library-filter-clear")).toBe(false);
});

test("the active sort flips and random creates a fresh seed", async () => {
  const app = await open(screen, wide);
  for (
    const [sort, descending] of [["title", true], ["year", true], ["year", false], [
      "random",
      true,
    ]] as const
  ) {
    await app.press("id:library-sort");
    await app.press("id:library-sort-" + sort);
    expect(query(app).sort).toBe(sort);
    expect(query(app).descending).toBe(descending);
  }
  const first = query(app).seed;
  expect(typeof first).toBe("number");
  await app.press("id:library-sort");
  await app.press("id:library-sort-random");
  expect(query(app).seed).not.toBe(first);
});

test("the toolbar offers only the library's filter, type, and sort choices", async () => {
  const app = await open(screen, wide);
  await app.press("id:library-filter");
  expect(app.shows("id:library-quick-watched")).toBe(false);
  expect(app.shows("id:library-field-collection")).toBe(false);
  await app.keyboard.press("escape");
  await app.press("id:library-sort");
  expect(app.shows("id:library-sort-bitrate")).toBe(false);
  await app.keyboard.press("escape");
  await app.press("id:library-type");
  expect(app.shows("id:library-type-songs")).toBe(false);
  await app.press("id:library-type-folders");
  expect(query(app).type).toBe("folders");
  expect(app.accessibility("id:library-count")?.label).toBe("9 results");
});

test("a large facet searches and loads its next page on scroll", async () => {
  const app = await open(screen, wide);
  await app.press("id:library-filter");
  expect(app.storage()["toolbar.facets"]).toBeUndefined();
  await app.press("id:library-field-actor");
  await app.waitFor("id:facet-picker");
  await app.type("id:facet-search", "Rivera");
  await app.waitFor("id:facet-actor-48");
  expect(app.shows("id:facet-actor-0")).toBe(false);
  await app.scroll("id:facet-values", 950);
  await app.waitUntil(() =>
    stored<{ q: string; offset: number }[]>(app, "facets").some(({ q, offset }) =>
      q === "Rivera" && offset === 18
    )
  );
  await app.scroll("id:facet-values", 950);
  await app.press("id:facet-actor-71");
  expect(query(app).field).toEqual({
    field: "actor",
    value: "actor-71",
    label: "Reese Rivera-Lane",
  });
  expect(app.shows("id:facet-picker")).toBe(false);
});

test("the wide slider and view menu update the look", async () => {
  const app = await open(screen, wide);
  for (let i = 0; i < 8; i++) await app.keyboard.press("tab");
  await app.keyboard.press("right");
  expect(look(app).size).toBe(0.75);
  await app.press("id:library-view");
  await app.press("id:library-view-list");
  expect(look(app).mode).toBe("list");
  expect(app.shows("id:library-size")).toBe(false);
  await app.press("id:library-view");
  await app.press("id:library-view-details");
  expect(look(app).mode).toBe("details");
});

test("the toolbar can change a filter using just the keyboard", async () => {
  const app = await open(screen, wide);
  await app.keyboard.press("tab");
  await app.keyboard.press("return");
  await app.waitFor("id:library-quick-all");
  await app.keyboard.press("down");
  await app.keyboard.press("return");
  expect(query(app).quick).toBe("hdr");
  await app.keyboard.press("tab");
  await app.keyboard.press("return");
  expect(query(app).quick).toBe("all");
  await app.keyboard.press("return");
  await app.waitFor("id:library-quick-all");
});

test("the narrow toolbar uses two rows and two poster sizes", async () => {
  const app = await open(screen, narrow);
  const y = (id: string) => app.layout("id:" + id)!.y;
  expect(y("library-sort")).toBe(y("library-filter"));
  expect(y("library-view")).toBe(y("library-play"));
  expect(y("library-play")).toBeGreaterThan(y("library-filter"));
  await app.press("id:library-size-larger");
  expect(look(app)).toEqual({ mode: "posters", size: 1 });
  await app.press("id:library-size-smaller");
  expect(look(app)).toEqual({ mode: "posters", size: 0 });
});

test("a phone has one row of tools, which open sheets", async () => {
  const app = await open(screen, phone);
  const y = (id: string) => app.layout("id:" + id)!.y;
  expect(y("library-sort")).toBe(y("library-filter"));
  expect(y("library-play")).toBe(y("library-filter"));
  await app.press("id:library-filter");
  await app.press("id:choice-HDR");
  expect(query(app).quick).toBe("hdr");
  await app.waitUntil(() => !app.shows("id:choice-HDR"));
  await app.press("id:library-more");
  await app.press("id:choice-Larger posters");
  expect(look(app)).toEqual({ mode: "posters", size: 1 });
});

test("library actions call the supplied commands", async () => {
  const app = await open(screen, wide);
  for (
    const [id, action] of [
      ["play", "play"],
      ["shuffle", "shuffle"],
      ["add-to-queue", "addToQueue"],
    ]
  ) {
    await app.press("id:library-" + id);
    expect(stored(app, "action")).toBe(action);
  }
  await app.press("id:library-more");
  await app.press("id:library-play-next");
  expect(stored(app, "action")).toBe("playNext");
});
