import { type App, expect } from "nsh/test";
import { browseCalls, libraryId, movieLibrary, movieRow, waitFor } from "../support/library";
import { serverApp, serverTarget, serverTest, setFaults } from "../support/server";

// Counts and filters share the page's offset, but return no titles.
const pages = (app: App) =>
  browseCalls(app).filter((query) => query.has("library_id") && !query.has("part"));
const offsets = (app: App) => pages(app).map((query) => Number(query.get("offset")));
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);

async function letterArrived(app: App, letter: string, title: string) {
  const row = movieRow(title);
  await app.waitFor(row);
  await app.waitUntil(() => {
    const list = app.layout("id:results")!;
    const top = app.layout(row)!.y - list.y;
    return top >= 0 && top < 300;
  });
  if (serverTarget() === null) {
    expect(app.accessibility("id:letter-" + letter)?.selected).toBe(true);
  }
}

serverTest(
  "the first page gives the long grid its height and a jump leaves intervening pages unread",
  async () => {
    const app = await movieLibrary("Paging");
    const firstTile = movieRow("paging-first");
    const lastTile = movieRow("paging-last");
    await app.waitFor(firstTile);
    expect(app.accessibility("id:library-count")?.label).toBe("600 results");
    expect([pages(app)[0].get("sort"), pages(app)[0].get("order"), pages(app)[0].get("limit")])
      .toEqual(["title", "asc", "60"]);
    expect(offsets(app)).toEqual([0]);
    const list = app.layout("id:results")!;
    const first = app.layout(firstTile)!;
    const second = app.layout(movieRow("paging-second"))!;
    expect(first.x).toBeLessThan(second.x);
    near(first.height, second.height);

    if (serverTarget() === null) {
      await app.wheel("id:results", { y: 1e7 });
      await app.waitFor(lastTile);
      const bottom = app.layout(lastTile)!;
      // The space under the last row, and the gap before the empty foot of the list.
      const end = 46 + 26;
      near(bottom.y + bottom.height, list.y + list.height - end);
      const columns = Math.round((list.width - 64) / (second.x - first.x));
      const rows = Math.ceil(600 / columns);
      const content = 21 + rows * first.height + (rows - 1) * 26 + end;
      await app.wheel("id:results", { y: -(content - list.height - 100) });
      near(app.layout(firstTile)!.y, first.y - 100);
    } else {
      await app.press("id:letter-Z");
      await app.waitFor(movieRow("paging-z"));
    }
    expect(offsets(app)).toContain(540);
    expect(offsets(app).filter((offset) => offset > 0 && offset < 480)).toEqual([]);
  },
);

serverTest(
  "moving to the middle shows tile-sized placeholders until its page arrives",
  async () => {
    const app = await movieLibrary("Paging");
    const tile = movieRow("paging-first");
    await app.waitFor(tile);
    const height = app.layout(tile)!.height;
    await setFaults({ path: "/v1/browse", query: { view: "library", offset: "300" }, delay: 1600 });
    try {
      if (serverTarget() === null) {
        const list = app.layout("id:results")!;
        const width = app.layout(movieRow("paging-second"))!.x - app.layout(tile)!.x;
        const columns = Math.round((list.width - 64) / width);
        await app.wheel("id:results", { y: Math.floor(312 / columns) * (height + 26) });
      } else {
        await app.press("id:letter-M");
      }
      await waitFor(app, "slot-312");
      near(app.layout("id:slot-312")!.height, height);
      await app.waitFor(movieRow("paging-m"));
      expect(offsets(app)).toContain(300);
      expect(offsets(app).filter((offset) => offset > 0 && offset < 240)).toEqual([]);
    } finally {
      await setFaults();
    }
  },
);

serverTest("the rail shows the server's letters and jumps to a letter's first title", async () => {
  const app = await movieLibrary("Paging");
  const letters = [..."#ABCDEFGHIJKLMNOPRSTUVWYZ"];
  expect(letters.every((letter) => app.shows(`id:letter-${letter === "#" ? "hash" : letter}`)))
    .toBe(true);
  expect(app.shows("id:letter-Q")).toBe(false);
  expect(app.shows("id:letter-X")).toBe(false);
  const grid = app.layout("id:results")!;
  const m = app.layout("id:letter-M")!;
  expect(m.x).toBeGreaterThanOrEqual(grid.x + grid.width);
  expect(m.width).toBe(44);
  await app.press("id:letter-M");
  await letterArrived(app, "M", "paging-m");
  if (serverTarget() === null) await app.drag("id:letter-A", { x: 0, y: 5 * 22 });
  else await app.press("id:letter-F");
  await letterArrived(app, "F", "paging-f");
});

serverTest("a server library keeps its own sort across a fresh app session", async () => {
  const app = await movieLibrary("Paging");
  expect(pages(app)[0].get("sort")).toBe("title");
  await app.press("id:library-sort");
  await app.press("id:library-sort-year");
  await app.waitUntil(() => pages(app).some((query) => query.get("sort") === "year"));
  expect(pages(app).at(-1)?.get("order")).toBe("desc");
  const stored = app.storage();
  // Reopening now must not restore an older sort over the library preference.
  expect(JSON.parse(stored["heya.place"]).section.library.sort).toBe("year");
  // The name holds the server, the account, the library and its group.
  const library = pages(app)[0].get("library_id")!;
  const key = Object.keys(stored).find((k) => k.startsWith("heya.library:") && k.includes(library));
  expect(JSON.parse(stored[key!]).query.sort).toBe("year");
  app.dispose();

  // Restoring the session opens the library. Manually navigating there would open it twice.
  const again = await serverApp("./App.tsx", { account: "admin", storage: stored });
  await waitFor(again, "library-count");
  expect(pages(again)[0].get("library_id")).toBe(library);
  expect(pages(again).map((query) => query.get("sort"))).toEqual(["year"]);
  expect(pages(again)[0].get("order")).toBe("desc");
  expect(again.shows("id:letter-rail")).toBe(false);
});

serverTest(
  "Back restores the grid position and title focus for a keyboard letter jump",
  async () => {
    const app = await movieLibrary("Paging");
    const title = movieRow("paging-s");
    await app.press("id:letter-S");
    await app.waitFor(title);
    const before = app.layout(title)!;
    await app.press(title);
    await app.waitFor("id:results", { state: "gone" });
    await app.press("id:back");
    await app.waitFor(title);
    near(app.layout(title)!.y, before.y);
    // No page is read a second time.
    expect(new Set(offsets(app)).size).toBe(offsets(app).length);
    await app.keyboard.press("d");
    await letterArrived(app, "D", "paging-d");
  },
);

serverTest(
  "See all on a library's row opens its grid newest first, and A to Z brings the rail back",
  async () => {
    const id = await libraryId("Paging", "admin");
    const app = await serverApp("./App.tsx", { account: "admin" });
    await waitFor(app, "tab-Movies");
    await app.press("id:tab-Movies");
    // The Movies dashboard's row for the library, not its sidebar link, sorts by date added.
    await waitFor(app, "see-all-library-" + id);
    await app.press("id:see-all-library-" + id);
    await waitFor(app, "library-count");
    expect(app.accessibility("id:library-count")?.label).toBe("600 results");
    expect([pages(app)[0].get("library_id"), pages(app)[0].get("sort"), pages(app)[0].get("order")])
      .toEqual([id, "added", "desc"]);
    expect(app.accessibility("id:library-sort")?.name).toContain("Date Added");
    expect(app.shows("id:letter-rail")).toBe(false);

    await app.press("id:library-sort");
    await app.press("id:library-sort-title");
    await app.waitUntil(() => pages(app).some((query) => query.get("sort") === "title"));
    expect(pages(app).at(-1)?.get("order")).toBe("asc");
    expect(pages(app).at(-1)?.get("library_id")).toBe(id);
    await app.waitFor("id:letter-rail");
    expect(app.accessibility("id:library-sort")?.name).toContain("Title");
  },
);

serverTest(
  "End and Home reach the last and the first title without a focus in the list",
  async () => {
    const app = await movieLibrary("Paging");
    await app.waitFor(movieRow("paging-first"));
    await app.keyboard.press("End");
    await app.waitFor(movieRow("paging-last"), { timeout: 15000 });
    await app.keyboard.press("Home");
    await app.waitFor(movieRow("paging-first"), { timeout: 15000 });
    await app.waitUntil(() => !app.shows(movieRow("paging-last")));
  },
);
