import { expect, open, test } from "./fixtures/launch";
import { open as openRaw } from "nsh/test";
import { browseNetwork, type Catalog } from "./fixtures/browse";
import { signedInStorage } from "./fixtures/server";
import type { ServerItem } from "./api/library";
import { ink } from "./theme";
import { titleTone } from "./pages/Season";

const wide = { width: 1440, height: 900, platform: "macos" } as const;

async function openMovie(app: Awaited<ReturnType<typeof open>>, query: string, id: string) {
  await app.keyboard.press("/");
  await app.type("id:query", query);
  await app.press("id:result-" + id);
  await app.waitFor("id:hero-play");
}

test("rating cards show per source with Rotten Tomatoes and Metacritic formatting", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:hero-info");
  await app.waitFor("id:ratings-section");
  expect(app.shows("id:rating-imdb")).toBe(true);
  expect(app.shows("id:rating-metacritic")).toBe(true);
  expect(app.shows("id:rating-rotten-tomatoes")).toBe(true);
  expect(app.shows("id:rating-tmdb")).toBe(true);
  expect(app.shows("id:rating-meter-imdb")).toBe(true);
  expect(app.shows("id:rating-meter-metacritic")).toBe(true);
  expect(app.shows("id:rating-meter-rotten-tomatoes")).toBe(true);
  expect(app.shows("id:rating-meter-tmdb")).toBe(true);

  const imdbLabel = app.accessibility("id:rating-imdb")?.label ?? "";
  expect(imdbLabel).toContain("8.4");
  expect(imdbLabel).toContain("798K votes");

  const metaLabel = app.accessibility("id:rating-metacritic")?.label ?? "";
  expect(metaLabel).toContain("79");
  expect(metaLabel).toContain("Favorable");

  const rtLabel = app.accessibility("id:rating-rotten-tomatoes")?.label ?? "";
  expect(rtLabel).toContain("92%");
  expect(rtLabel).toContain("Fresh");

  const tmdbLabel = app.accessibility("id:rating-tmdb")?.label ?? "";
  expect(tmdbLabel).toContain("8.1");
  expect(tmdbLabel).toContain("9K votes");

  // Low/mixed ratings on The Matrix Revolutions.
  await openMovie(app, "Revolutions", "the-matrix-revolutions");
  await app.waitFor("id:ratings-section");
  const revRt = app.accessibility("id:rating-rotten-tomatoes")?.label ?? "";
  expect(revRt).toContain("34%");
  expect(revRt).toContain("Rotten");
  const revMeta = app.accessibility("id:rating-metacritic")?.label ?? "";
  expect(revMeta).toContain("47");
  expect(revMeta).toContain("Mixed");
});

test("trailers are grouped by type with Trailers first and keep fold-clips behavior", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:hero-info");
  await app.waitFor("id:fold-clips");
  expect(app.texts()).not.toContain("Show less");
  expect(app.accessibility("id:fold-clips")?.selected).toBe(false);

  const trailers = app.layout("id:clip-group-trailers");
  const teasers = app.layout("id:clip-group-teasers");
  expect(trailers).not.toBeNull();
  expect(teasers).not.toBeNull();
  expect(trailers!.y).toBeLessThan(teasers!.y);

  await app.press("id:fold-clips");
  expect(app.accessibility("id:fold-clips")?.selected).toBe(true);
  expect(app.texts()).toContain("Show less");
  await app.press("id:fold-clips");
  expect(app.accessibility("id:fold-clips")?.selected).toBe(false);
  expect(app.texts()).not.toContain("Show less");

  // Game of Thrones has Trailers, Teasers, Featurettes, and Behind the scenes.
  await openMovie(app, "Game of Thrones", "game-of-thrones");
  await app.waitFor("id:clip-group-trailers");
  const gtTrailers = app.layout("id:clip-group-trailers");
  const gtTeasers = app.layout("id:clip-group-teasers");
  const gtFeaturettes = app.layout("id:clip-group-featurettes");
  const gtBehind = app.layout("id:clip-group-behind-the-scenes");
  expect(gtTrailers && gtTeasers && gtFeaturettes && gtBehind).toBeTruthy();
  expect(gtTrailers!.y).toBeLessThan(gtTeasers!.y);
  expect(gtTeasers!.y).toBeLessThan(gtFeaturettes!.y);
  expect(gtFeaturettes!.y).toBeLessThan(gtBehind!.y);
});

test("season page shows the ghost number hidden from accessibility at wide and narrow widths", async () => {
  const wideApp = await open("./App.tsx", wide);
  await wideApp.keyboard.press("/");
  await wideApp.type("id:query", "Breaking");
  await wideApp.press("id:result-breaking-bad");
  await wideApp.press("id:season-1");
  await wideApp.waitFor("id:season-play");
  expect(wideApp.shows("id:season-ghost-number")).toBe(true);
  const ghostWide = wideApp.layout("id:season-ghost-number");
  expect(ghostWide && ghostWide.width > 0 && ghostWide.height > 0).toBe(true);
  expect(wideApp.accessibility("id:season-ghost-number")).toBeNull();
  expect(wideApp.shows("id:go-to-series")).toBe(true);

  await wideApp.press("id:season-tab-2");
  await wideApp.waitFor("id:season-play");
  expect(wideApp.shows("id:season-ghost-number")).toBe(true);
  expect(wideApp.accessibility("id:season-ghost-number")).toBeNull();

  // Narrow 400px with reduced motion.
  const narrowApp = await open("./App.tsx", { width: 400, height: 844, reducedMotion: true });
  await narrowApp.setViewport(400, 844);
  await narrowApp.press("id:search");
  await narrowApp.type("id:query", "Breaking");
  await narrowApp.press("id:result-breaking-bad");
  await narrowApp.press("id:season-1");
  await narrowApp.waitFor("id:season-play");
  expect(narrowApp.shows("id:season-ghost-number")).toBe(true);
  const ghostNarrow = narrowApp.layout("id:season-ghost-number");
  expect(ghostNarrow && ghostNarrow.x >= 0 && ghostNarrow.x + ghostNarrow.width <= 401).toBe(true);
  expect(narrowApp.accessibility("id:season-ghost-number")).toBeNull();
  await narrowApp.press("id:go-to-series");
  await narrowApp.waitFor("id:season-1");
});

test("ratings and clips sections are hidden when a title has none", async () => {
  const app = await open("./App.tsx", wide);
  await openMovie(app, "Sidste", "sidste-faerge");
  expect(app.shows("id:ratings-section")).toBe(false);
  expect(app.shows("id:fold-clips")).toBe(false);
});

test("server mode shows a single TMDB rating card, hides empty sections, and formats custom ratings", async () => {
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
  ];
  const catalog: Catalog = {
    libraries: [{ id: "movies", name: "Cinema", kind: "movies", roots: items.length }],
    items,
  };
  const app = await openRaw("./App.tsx", {
    ...wide,
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
  await app.waitFor("id:movies-single-tmdb");
  await app.press("id:movies-single-tmdb");
  await app.waitFor("id:ratings-section");
  // The collection beside the kind is a link that opens it.
  expect(app.texts()).toContain("SOLO COLLECTION");
  expect(app.accessibility("id:title-collection")?.name).toBe("Open Solo Collection");
  expect(app.shows("id:rating-tmdb")).toBe(true);
  expect(app.shows("id:rating-imdb")).toBe(false);
  expect(app.shows("id:fold-clips")).toBe(false);
  const tmdb = app.accessibility("id:rating-tmdb")?.label ?? "";
  expect(tmdb).toContain("7.8");
  expect(tmdb).not.toContain("votes");

  await app.press("id:back");
  await app.waitFor("id:movies-bare-movie");
  await app.press("id:movies-bare-movie");
  await app.waitFor("id:hero-play");
  expect(app.shows("id:ratings-section")).toBe(false);
  expect(app.shows("id:fold-clips")).toBe(false);

  await app.press("id:back");
  await app.waitFor("id:movies-multi-rating");
  await app.press("id:movies-multi-rating");
  await app.waitFor("id:ratings-section");
  expect(app.accessibility("id:rating-metacritic")?.label).toContain("Unfavorable");
  expect(app.accessibility("id:rating-rotten-tomatoes")?.label).toContain("Rotten");
  expect(app.accessibility("id:rating-letterboxd")?.label).toContain("4.2");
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
