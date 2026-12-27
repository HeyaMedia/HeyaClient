import { type App, expect } from "nsh/test";
import { DETAILS_ROW_HEIGHT, ROW_HEIGHT } from "../../components/LibraryViews";
import { browseCalls, movieLibrary, movieRow, waitFor } from "../support/library";
import { serverTest } from "../support/server";

async function view(app: App, mode: "list" | "details" | "posters") {
  await app.press("id:library-view");
  await app.press("id:library-view-" + mode);
}

serverTest(
  "poster and list views use the same scanned title and the list opens its detail",
  async () => {
    const app = await movieLibrary();
    await app.waitFor(movieRow("blade-runner"));
    const pages = browseCalls(app).length;
    await view(app, "list");
    const row = movieRow("blade-runner");
    await app.waitFor(row);
    expect(app.layout(row)?.height).toBe(ROW_HEIGHT);
    expect(app.accessibility(row)?.name).toContain("Blade Runner");
    expect(app.accessibility(row)?.name).toContain("1982");
    expect(app.accessibility(row)?.name).toContain("R");
    expect(browseCalls(app).length).toBe(pages);
    await app.press(row);
    await app.waitUntil(() => browseCalls(app, "detail").length === 1);
    await app.press("id:back");
    await app.waitFor(row);
    expect(app.layout(row)?.height).toBe(ROW_HEIGHT);
  },
);

serverTest(
  "details rows show server facts and sorting a header changes the browse order",
  async () => {
    const app = await movieLibrary();
    await view(app, "details");
    const row = movieRow("blade-runner", "details-row");
    await app.waitFor(row);
    expect(app.layout(row)?.height).toBe(DETAILS_ROW_HEIGHT);
    expect(app.accessibility(row)?.name).toContain("Blade Runner, 1982, R");
    for (const [sort, order] of [["year", "desc"], ["year", "asc"], ["rating", "desc"]]) {
      await app.press("id:details-sort-" + sort);
      await app.waitUntil(() => {
        const request = browseCalls(app).at(-1);
        return request?.get("sort") === sort && request.get("order") === order;
      });
      await waitFor(app, "library-count");
    }
    await app.waitFor(row);
    expect(app.layout(row)?.height).toBe(DETAILS_ROW_HEIGHT);
  },
);

serverTest("a narrower details view keeps its vital headers and its server rows", async () => {
  const app = await movieLibrary();
  await view(app, "details");
  await app.waitFor(movieRow("blade-runner", "details-row"));
  expect(app.shows("id:details-sort-duration")).toBe(true);
  await app.setViewport(680, 840);
  for (const id of ["title", "year", "rating"]) {
    expect(app.shows("id:details-sort-" + id)).toBe(true);
  }
  for (const id of ["content_rating", "duration", "resolution", "progress"]) {
    expect(app.shows("id:details-sort-" + id)).toBe(false);
  }
  expect(app.layout(movieRow("blade-runner", "details-row"))?.height).toBe(DETAILS_ROW_HEIGHT);
});
