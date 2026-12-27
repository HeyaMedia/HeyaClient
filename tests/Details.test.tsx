import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import type { ServerItem } from "../api/library";
import { ink } from "../theme";
import { titleTone } from "../pages/Season";

const wide = { width: 1440, height: 900, platform: "macos" } as const;

test("rating cards show each source in its own form, and a title without ratings has none", async () => {
  const items: ServerItem[] = [
    {
      id: "single-tmdb",
      library_id: "movies",
      kind: "movie",
      title: "Solo Rating Film",
      details: { collection: { id: "series-1", label: "Solo Collection" } },
      year: 2024,
      rating: 7.8,
      children: 0,
    },
    {
      id: "bare-movie",
      library_id: "movies",
      kind: "movie",
      title: "Bare Movie",
      year: 2022,
      children: 0,
    },
    {
      id: "multi-rating",
      library_id: "movies",
      kind: "movie",
      title: "Critic Split",
      year: 2023,
      children: 0,
      ratings: [
        { source: "Metacritic", value: 32, scale: 100 },
        { source: "Rotten Tomatoes", value: 28, scale: 100 },
        { source: "Letterboxd", value: 4.2, scale: 5 },
      ],
    },
    {
      id: "liked",
      library_id: "movies",
      kind: "movie",
      title: "Well Liked",
      year: 2021,
      children: 0,
      ratings: [
        { source: "IMDb", value: 8.4, scale: 10, votes: 798_000 },
        { source: "Rotten Tomatoes", value: 92, scale: 100 },
        { source: "Metacritic", value: 79, scale: 100 },
        { source: "TMDB", value: 8.1, scale: 10, votes: 9_000 },
      ],
    },
    {
      id: "divided",
      library_id: "movies",
      kind: "movie",
      title: "Divided",
      year: 2020,
      children: 0,
      ratings: [{ source: "Metacritic", value: 47, scale: 100 }],
    },
  ];
  const catalog: Catalog = {
    libraries: [{ id: "movies", name: "Cinema", kind: "movies", roots: items.length }],
    items,
  };
  const app = await open("../App.tsx", {
    ...wide,
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  await app.waitFor("id:movies-single-tmdb");
  await app.press("id:movies-single-tmdb");
  await app.waitFor("id:ratings-section");
  // The collection beside the kind is a link that opens it.
  expect(app.texts()).toContain("Solo Collection");
  expect(app.accessibility("id:title-collection")?.name).toBe("Go to Solo Collection");
  expect(app.shows("id:rating-tmdb")).toBe(true);
  expect(app.shows("id:rating-imdb")).toBe(false);
  const tmdb = app.accessibility("id:rating-tmdb")?.label ?? "";
  expect(tmdb).toContain("7.8");
  expect(tmdb).not.toContain("votes");

  await app.press("id:back");
  await app.waitFor("id:movies-bare-movie");
  await app.press("id:movies-bare-movie");
  await app.waitFor("id:hero-play");
  expect(app.shows("id:ratings-section")).toBe(false);

  await app.press("id:back");
  await app.waitFor("id:movies-multi-rating");
  await app.press("id:movies-multi-rating");
  await app.waitFor("id:ratings-section");
  expect(app.accessibility("id:rating-metacritic")?.label).toContain("Unfavorable");
  expect(app.accessibility("id:rating-rotten-tomatoes")?.label).toContain("Rotten");
  expect(app.accessibility("id:rating-letterboxd")?.label).toContain("4.2");

  const label = (source: string) => app.accessibility("id:rating-" + source)?.label ?? "";
  await app.press("id:back");
  await app.waitFor("id:movies-liked");
  await app.press("id:movies-liked");
  await app.waitFor("id:ratings-section");
  for (const source of ["imdb", "rotten-tomatoes", "metacritic", "tmdb"]) {
    expect(app.shows("id:rating-meter-" + source)).toBe(true);
  }
  expect(label("imdb")).toContain("8.4");
  expect(label("imdb")).toContain("798K votes");
  expect(label("metacritic")).toContain("79");
  expect(label("metacritic")).toContain("Favorable");
  expect(label("rotten-tomatoes")).toContain("92%");
  expect(label("rotten-tomatoes")).toContain("Fresh");
  expect(label("tmdb")).toContain("9K votes");

  await app.press("id:back");
  await app.waitFor("id:movies-divided");
  await app.press("id:movies-divided");
  await app.waitFor("id:ratings-section");
  expect(label("metacritic")).toContain("47");
  expect(label("metacritic")).toContain("Mixed");
});

test("titleTone accepts high-contrast hex tones and falls back to ink.accent", () => {
  expect(titleTone({ tone: "#e8b86d" })).toBe("#e8b86d");
  expect(titleTone({ server: { tone: "#8ce2d2" } })).toBe("#8ce2d2");
  expect(titleTone({ tone: "#221133" })).toBe(ink.accent);
  expect(titleTone({ tone: "#ff0000" })).toBe(ink.accent);
  expect(titleTone({ tone: "not-a-color" })).toBe(ink.accent);
  expect(titleTone({})).toBe(ink.accent);
  expect(titleTone(undefined)).toBe(ink.accent);
});
