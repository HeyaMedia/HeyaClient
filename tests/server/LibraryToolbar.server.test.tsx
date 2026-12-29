import { type App, expect } from "nsh/test";
import { browseCalls, movieLibrary, movieRow, waitFor } from "../support/library";
import { serverTest } from "../support/server";

const count = (app: App) => app.accessibility("id:library-count")?.label;

async function facet(app: App, field: string, value: string) {
  await app.press("id:library-filter");
  await waitFor(app, "library-field-" + field);
  await app.press("id:library-field-" + field);
  await waitFor(app, "facet-" + value);
  await app.press("id:facet-" + value);
}

serverTest("the quick filters reflect media facts from the scanner's probes", async () => {
  const app = await movieLibrary();
  const total = count(app);
  await app.press("id:library-filter");
  expect(app.shows("id:library-quick-uhd")).toBe(true);
  expect(app.shows("id:library-quick-dolby_vision")).toBe(false);
  expect(app.shows("id:library-quick-hdr10_plus")).toBe(false);
  expect(app.shows("id:library-quick-atmos")).toBe(false);
  await app.press("id:library-quick-hdr");
  await app.waitFor(movieRow("hdr-crossing"));
  // Glass Horizon has both SDR and HDR editions. It qualifies once.
  await app.waitFor(movieRow("glass-horizon"));
  expect(browseCalls(app).at(-1)?.get("filter")).toBe("hdr");
  expect(count(app)).toBe("2 results");
  await app.press("id:library-filter-clear");
  await app.waitUntil(() => count(app) === total);
});

serverTest("the genre, year and certification filters use server facet values", async () => {
  const app = await movieLibrary();
  const all = count(app);
  const cases = [
    { field: "genre", value: "Science Fiction", total: "4 results" },
    { field: "year", value: "1982", total: "1 results" },
    { field: "content_rating", value: "R", total: "2 results" },
  ];
  for (const { field, value, total } of cases) {
    await facet(app, field, value);
    await app.waitUntil(() =>
      browseCalls(app).at(-1)?.get(field) === value && count(app) === total
    );
    await app.waitFor(movieRow("blade-runner"));
    expect(browseCalls(app, "facets").some((query) => query.get("field") === field)).toBe(true);
    expect(app.accessibility("id:library-filter")?.expanded).toBe(false);
    await app.press("id:library-filter-clear");
    await app.waitUntil(() => count(app) === all);
    expect(app.shows("id:library-quick-all")).toBe(false);
  }
});

serverTest("collection and actor facets filter by the stable server identifiers", async () => {
  const app = await movieLibrary();
  const all = count(app);
  // The totals request can arrive before or after the title page. Check the
  // filter on the page itself and wait for both rows before changing it.
  const page = () => browseCalls(app).filter((query) => !query.has("part")).at(-1);
  const collection = "tmdb:collection:422837";
  await facet(app, "collection", collection);
  await app.waitUntil(() => page()?.get("collection") === collection && count(app) === "2 results");
  await app.waitFor(movieRow("blade-runner"));
  await app.waitFor(movieRow("blade-runner-2049"));
  await app.press("id:library-filter-clear");
  // Clearing can restore the cached page without making another request.
  await app.waitUntil(() => count(app) === all);
  await waitFor(app, "letter-Z");
  // The server makes the ID of a person from the provider's one, always the same.
  const ford = "11e17536-cc74-59d4-8a0a-26d153a44e2a";
  await facet(app, "actor", ford);
  await app.waitUntil(() => page()?.get("person") === ford && count(app) === "2 results");
  expect(page()?.get("role")).toBe("actor");
  expect(page()?.has("collection")).toBe(false);
  await app.waitFor(movieRow("blade-runner-2049"));
});

serverTest("the active sort flips and a second random sort sends a new seed", async () => {
  const app = await movieLibrary();
  for (
    const [sort, order] of [["title", "desc"], ["year", "desc"], ["year", "asc"], [
      "random",
      "desc",
    ]]
  ) {
    await app.press("id:library-sort");
    await app.press("id:library-sort-" + sort);
    await app.waitUntil(() => {
      const request = browseCalls(app).at(-1);
      return request?.get("sort") === sort && request.get("order") === order;
    });
    await waitFor(app, "library-count");
  }
  const first = browseCalls(app).at(-1)?.get("seed");
  expect(Number.isInteger(Number(first)) && !!first).toBe(true);
  await app.press("id:library-sort");
  await app.press("id:library-sort-random");
  await app.waitUntil(() => browseCalls(app).at(-1)?.get("seed") !== first);
  expect(browseCalls(app).at(-1)?.get("sort")).toBe("random");
});
