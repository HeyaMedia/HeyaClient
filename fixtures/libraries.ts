// Membership is explicit. A movie can belong to several libraries, and
// an anime film belongs to Movies even when a TV library has the same name.
import type { Title } from "../model";
import { books, movies, shows } from "../library";

export const shelves = {
  Movies: {
    titles: movies,
    libraries: {
      Danish: ["sidste-faerge", "nattog-fra-struer", "soendag-i-vaskeriet"],
      Foreign: [
        "dune-2",
        "dune",
        "alien",
        "inception",
        "interstellar",
        "the-matrix",
        "the-matrix-reloaded",
        "the-matrix-revolutions",
        "blade-runner",
        "blade-runner-2049",
        "the-dark-knight",
        "fight-club",
        "forrest-gump",
        "pulp-fiction",
        "starship-troopers",
      ],
      Anime: ["spirited-away"],
    },
    collections: {
      "Dune collection": ["dune", "dune-2"],
      "Nolan films": ["the-dark-knight", "inception", "interstellar"],
      "The Matrix collection": ["the-matrix", "the-matrix-reloaded", "the-matrix-revolutions"],
      "Blade Runner collection": ["blade-runner", "blade-runner-2049"],
    },
    playlists: {
      "Friday night": ["inception", "the-matrix", "alien"],
      "Other worlds": ["spirited-away", "dune", "interstellar"],
    },
    suggested: [
      "interstellar",
      "dune-2",
      "the-matrix",
      "blade-runner-2049",
      "pulp-fiction",
      "spirited-away",
      "fight-club",
    ],
  },
  TV: {
    titles: shows,
    libraries: {
      Series: shows.filter((s) => s.kind === "tv").map((s) => s.id),
      Anime: shows.filter((s) => s.kind === "anime").map((s) => s.id),
    },
    collections: {
      "Comedy nights": ["the-office", "rick-and-morty"],
      "In another world": ["frieren", "game-of-thrones", "attack-on-titan"],
    },
    playlists: {
      "Late nights": ["stranger-things", "sherlock", "breaking-bad"],
      "Anime marathon": ["jujutsu-kaisen", "chainsaw-man", "frieren"],
    },
    suggested: [
      "sherlock",
      "chainsaw-man",
      "attack-on-titan",
      "stranger-things",
      "game-of-thrones",
      "demon-slayer",
    ],
  },
  Books: {
    titles: books,
    libraries: {
      Fiction: books.slice(0, 5).map((b) => b.id),
      "Short stories": books.slice(5).filter((b) => !b.file).map((b) => b.id),
      // The sample EPUB, PDF and comic the readers open.
      "Public domain": books.filter((b) => b.file).map((b) => b.id),
    },
    collections: {
      "Across the water": ["book-weather-archive", "book-house-for-the-tide"],
      "Far away": ["book-last-orchard-on-mars", "book-cartographers-sleep"],
    },
    playlists: {
      "Weekend reading": [
        "book-paper-birds-at-dawn",
        "book-borrowed-garden",
        "book-weather-archive",
      ],
    },
    suggested: books.slice(2).map((b) => b.id),
  },
};
export type Domain = keyof typeof shelves;
export function selectTitles(all: Title[], ids: readonly string[]) {
  const selected = new Map(all.map((t) => [t.id, t]));
  return ids.flatMap((id) => selected.get(id) ?? []);
}
export const reading = [
  { book: books[0], page: 54 },
  { book: books[1], page: 122 },
];
