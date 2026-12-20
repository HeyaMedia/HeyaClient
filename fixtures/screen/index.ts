import type { Episode, ScreenTitle, Series } from "../../model";
import { artwork, catalogTitles } from "./catalog";
import { details } from "./details";
import { defaultFiles, files } from "./files";
import { movies } from "./movies";
import { series } from "./series";

// The media server pairs its files with the metadata service's record for
// each title. Catalogue episodes replace the sample ones season by season;
// the library keeps only the seasons it holds.
function seasons(title: Series) {
  const info = details[title.id]?.seasonInfo ?? [];
  return title.seasons.map((season) => {
    const match = info.find((s) => s.number === season.number);
    if (!match) return season;
    const episodes: Episode[] = match.episodes?.length
      ? match.episodes.map((e) => ({
          summary: "",
          ...e,
          id: `${season.id}-e${e.number}`,
          minutes: e.minutes ?? season.episodes[0]?.minutes ?? 24,
        }))
      : season.episodes;
    return { ...season, ...match, id: season.id, episodes };
  });
}

const library: ScreenTitle[] = [
  ...movies,
  ...catalogTitles.filter((t) => t.kind === "movie"),
  ...series,
  ...catalogTitles.filter((t) => t.kind !== "movie"),
];

// Catalogue artwork fills any poster, backdrop, or logo a title lacks.
export const videos: ScreenTitle[] = library.map((title) => {
  const { seasonInfo: _, ...extra } = details[title.id] ?? {};
  const art = artwork[title.id] ?? {};
  const merged = {
    ...title,
    poster: title.poster ?? art.poster,
    backdrop: title.backdrop ?? art.backdrop,
    logo: title.logo ?? art.logo,
    ...extra,
    files: files[title.id] ?? defaultFiles(title),
  };
  return merged.kind === "movie" ? merged : { ...merged, seasons: seasons(merged) };
});
