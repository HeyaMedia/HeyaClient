import { expect, open, test } from "./fixtures/launch";
import {
  DETAILS_ROW_HEIGHT,
  posterGeometry,
  ROW_HEIGHT,
  ROW_HEIGHT_COMPACT,
} from "./components/LibraryViews";
import { columns, compact, gap, tileWidth } from "./theme";

const wide = { width: 1360, height: 890, platform: "macos" as const };
const narrow = { width: 620, height: 840, platform: "macos" as const };
const collapseCheck = { width: 680, height: 840, platform: "macos" as const };

function readGeo(app: Awaited<ReturnType<typeof open>>) {
  const raw = app.accessibility("id:poster-geometry")?.name ?? "";
  const [cols, tw, rh] = raw.split("x").map(Number);
  return { columns: cols, tileWidth: tw, rowHeight: rh };
}

test("posterGeometry matches default Library grid at 0.5 and scales monotonically", () => {
  const widths = [354, 600, 900, 1200, 1440];
  for (const w of widths) {
    for (const compactGrid of [false, true]) {
      const base = compactGrid ? 119 : compact() ? 136 : 164;
      const expectedCols = columns(w, base);
      const expectedWidth = tileWidth(w, expectedCols);

      const small = posterGeometry(w, 0, compactGrid);
      const mid = posterGeometry(w, 0.5, compactGrid);
      const large = posterGeometry(w, 1, compactGrid);

      expect(mid.columns).toBe(expectedCols);
      expect(mid.tileWidth).toBe(expectedWidth);
      expect(mid.gap).toBe(gap());
      expect(mid.rowHeight).toBe(Math.round(expectedWidth * 1.5));

      expect(small.columns).toBeGreaterThanOrEqual(mid.columns);
      expect(mid.columns).toBeGreaterThanOrEqual(large.columns);
      expect(small.tileWidth).toBeLessThanOrEqual(mid.tileWidth);
      expect(mid.tileWidth).toBeLessThanOrEqual(large.tileWidth);
      expect(small.rowHeight).toBeLessThanOrEqual(mid.rowHeight);
      expect(mid.rowHeight).toBeLessThanOrEqual(large.rowHeight);
      expect(small.rowHeight).toBe(Math.round(small.tileWidth * 1.5));
      expect(large.rowHeight).toBe(Math.round(large.tileWidth * 1.5));

      // Uniform square cards use tileWidth as rowHeight.
      const square = posterGeometry(w, 0.5, compactGrid, true);
      expect(square.rowHeight).toBe(expectedWidth);

      // Out-of-range slider values clamp cleanly.
      expect(posterGeometry(w, -1, compactGrid)).toEqual(small);
      expect(posterGeometry(w, 2, compactGrid)).toEqual(large);
    }
  }
});

test("posterGeometry().rowHeight equals measured TitleCard and TileSkeleton across sizes, badge, and uniform", async () => {
  const app = await open("./fixtures/libraryViews.tsx", { ...wide, reducedMotion: true });
  await app.waitFor("id:poster-inception");
  await app.waitFor("id:tile-skeleton-3");

  for (const uniform of [false, true]) {
    if (uniform) await app.press("id:toggle-uniform");
    for (const badge of [true, false]) {
      const wantBadge = app.accessibility("id:toggle-badge")?.selected ?? false;
      if (wantBadge !== badge) await app.press("id:toggle-badge");
      for (const sizeId of ["size-0", "size-50", "size-100"]) {
        await app.press("id:" + sizeId);
        await app.wait(60);
        const geo = readGeo(app);
        const card = app.layout("id:poster-inception");
        const skeleton = app.layout("id:tile-skeleton-3");
        expect(card).toBeTruthy();
        expect(skeleton).toBeTruthy();
        expect(card!.width).toBe(geo.tileWidth);
        expect(card!.height).toBe(geo.rowHeight);
        expect(skeleton!.width).toBe(card!.width);
        expect(skeleton!.height).toBe(card!.height);
        expect(app.accessibility("id:tile-skeleton-3")?.busy).toBe(true);
      }
    }
  }
});

test("list mode renders fixed-height rows, equal skeletons, accessible names, keyboard and shared TitleActions menu", async () => {
  const app = await open("./fixtures/libraryViews.tsx", wide);
  await app.press("id:mode-list");
  await app.waitFor("id:row-inception");
  await app.waitFor("id:slot-3");

  const loaded = app.layout("id:row-inception");
  const hole = app.layout("id:slot-3");
  expect(loaded?.height).toBe(ROW_HEIGHT);
  expect(hole?.height).toBe(ROW_HEIGHT);
  expect(app.accessibility("id:slot-3")?.busy).toBe(true);
  expect(app.accessibility("id:row-inception")?.name).toBe(
    "Inception, 2010, PG-13, 2 hours 28 minutes",
  );

  // Keyboard focus (Tab through mode-posters, mode-list, mode-details onto first row) and Enter opens it.
  let openedRow = false;
  for (let i = 0; i < 6; i++) {
    await app.keyboard.press("tab");
    if (i >= 3) {
      await app.keyboard.press("enter");
      if (app.texts().some((t) => t.startsWith("OPENED: ") && t !== "OPENED: none")) {
        openedRow = true;
        break;
      }
    }
  }
  expect(openedRow).toBe(true);

  // Right-click opens the shared TitleActions menu including "Add to list…" and NewListDialog.
  await app.rightClick("id:row-inception");
  expect(app.shows("id:action-Open")).toBe(true);
  expect(app.shows("id:action-Mark as watched")).toBe(true);
  expect(app.shows("id:action-Add to my list")).toBe(true);
  expect(app.shows("id:action-Add to list…")).toBe(true);
  await app.hover("id:action-Add to list…");
  await app.waitFor("id:action-New list…");
  await app.press("id:action-New list…");
  await app.waitFor("id:card-list-name");
  expect(app.shows("id:card-list-save")).toBe(true);
  await app.press("id:card-list-cancel");
  expect(app.shows("id:card-list-name")).toBe(false);
});

test("list mode switches to compact fixed height below compact breakpoint", async () => {
  const app = await open("./fixtures/libraryViews.tsx", narrow);
  await app.press("id:mode-list");
  await app.waitFor("id:row-inception");
  await app.waitFor("id:slot-3");

  expect(app.layout("id:row-inception")?.height).toBe(ROW_HEIGHT_COMPACT);
  expect(app.layout("id:slot-3")?.height).toBe(ROW_HEIGHT_COMPACT);
});

test("details mode renders fixed heights, sorts via headers, collapses below 760 pt, and shares TitleActions menu", async () => {
  const app = await open("./fixtures/libraryViews.tsx", wide);
  await app.press("id:mode-details");
  await app.waitFor("id:details-row-inception");
  await app.waitFor("id:slot-3");

  for (
    const field of [
      "title",
      "year",
      "rating",
      "content_rating",
      "duration",
      "resolution",
      "progress",
    ]
  ) {
    expect(app.shows("id:details-sort-" + field)).toBe(true);
  }
  expect(app.layout("id:details-row-inception")?.height).toBe(DETAILS_ROW_HEIGHT);
  expect(app.layout("id:slot-3")?.height).toBe(DETAILS_ROW_HEIGHT);
  expect(app.accessibility("id:slot-3")?.busy).toBe(true);
  expect(app.accessibility("id:details-row-inception")?.name).toBe(
    "Inception, 2010, PG-13, 2 hours 28 minutes",
  );

  // Header clicks call onSort with matching SortField and flip direction.
  await app.press("id:details-sort-year");
  expect(app.texts()).toContain("year:desc");
  expect(app.accessibility("id:details-sort-year")?.name).toBe("Sort by Year, descending");

  await app.press("id:details-sort-year");
  expect(app.texts()).toContain("year:asc");
  expect(app.accessibility("id:details-sort-year")?.name).toBe("Sort by Year, ascending");

  await app.press("id:details-sort-rating");
  expect(app.texts()).toContain("rating:desc");

  await app.press("id:details-sort-resolution");
  expect(app.texts()).toContain("resolution:desc");

  // Press opens a row.
  await app.press("id:details-row-inception");
  expect(app.texts()).toContain("OPENED: inception");

  // Right-click opens the shared TitleActions menu including "Add to list…" and NewListDialog.
  await app.rightClick("id:details-row-inception");
  expect(app.shows("id:action-Add to list…")).toBe(true);
  await app.hover("id:action-Add to list…");
  await app.waitFor("id:action-New list…");
  await app.press("id:action-New list…");
  await app.waitFor("id:card-list-name");
  expect(app.shows("id:card-list-save")).toBe(true);
  await app.press("id:card-list-cancel");
  expect(app.shows("id:card-list-name")).toBe(false);

  // Verify collapse below 760 pt.
  const narrowApp = await open("./fixtures/libraryViews.tsx", collapseCheck);
  await narrowApp.press("id:mode-details");
  await narrowApp.waitFor("id:details-row-inception");
  await narrowApp.waitFor("id:slot-3");

  expect(narrowApp.shows("id:details-sort-title")).toBe(true);
  expect(narrowApp.shows("id:details-sort-year")).toBe(true);
  expect(narrowApp.shows("id:details-sort-rating")).toBe(true);
  expect(narrowApp.shows("id:details-sort-content_rating")).toBe(false);
  expect(narrowApp.shows("id:details-sort-duration")).toBe(false);
  expect(narrowApp.shows("id:details-sort-resolution")).toBe(false);
  expect(narrowApp.shows("id:details-sort-progress")).toBe(false);
  expect(narrowApp.layout("id:details-row-inception")?.height).toBe(DETAILS_ROW_HEIGHT);
  expect(narrowApp.layout("id:slot-3")?.height).toBe(DETAILS_ROW_HEIGHT);
});
