import { cast, directors } from "./credits";
import type { Movie } from "../../model";

import sidsteFaergePoster from "./art/sidste-faerge-poster.svg";
import nattogFraStruerPoster from "./art/nattog-fra-struer-poster.svg";
import soendagIVaskerietPoster from "./art/soendag-i-vaskeriet-poster.svg";

export const movies: Movie[] = [
  {
    id: "dune-2",
    collection: "Dune collection",
    kind: "movie",
    title: "Dune: Part Two",
    year: 2024,
    genres: ["Science Fiction", "Adventure"],
    rating: "PG-13",
    summary:
      "Paul Atreides joins Chani and the Fremen on Arrakis as House Harkonnen tightens its grip on the desert planet.",
    cast: cast("Timothée Chalamet", "Zendaya", "Rebecca Ferguson", "Javier Bardem"),
    minutes: 166,
    crew: directors("Denis Villeneuve"),
  },
  {
    id: "interstellar",
    kind: "movie",
    title: "Interstellar",
    year: 2014,
    genres: ["Science Fiction", "Adventure", "Drama"],
    rating: "PG-13",
    summary:
      "As crops fail on Earth, a former pilot leaves his family to search for a new home beyond a wormhole.",
    cast: cast("Matthew McConaughey", "Anne Hathaway", "Jessica Chastain", "Michael Caine"),
    minutes: 169,
    crew: directors("Christopher Nolan"),
  },
  {
    id: "blade-runner-2049",
    kind: "movie",
    title: "Blade Runner 2049",
    year: 2017,
    genres: ["Science Fiction", "Mystery", "Drama"],
    rating: "R",
    summary:
      "A replicant hunter uncovers a secret that sends him looking for Rick Deckard, a blade runner missing for decades.",
    cast: cast("Ryan Gosling", "Harrison Ford", "Ana de Armas", "Sylvia Hoeks"),
    minutes: 164,
    crew: directors("Denis Villeneuve"),
  },
  {
    id: "dune",
    collection: "Dune collection",
    kind: "movie",
    title: "Dune",
    year: 2021,
    genres: ["Science Fiction", "Adventure"],
    rating: "PG-13",
    summary:
      "Paul Atreides travels with his family to Arrakis, where rival houses vie for control of the desert planet's spice.",
    cast: cast("Timothée Chalamet", "Rebecca Ferguson", "Oscar Isaac", "Jason Momoa"),
    minutes: 155,
    crew: directors("Denis Villeneuve"),
  },
  {
    id: "inception",
    kind: "movie",
    title: "Inception",
    year: 2010,
    genres: ["Science Fiction", "Action", "Thriller"],
    rating: "PG-13",
    summary:
      "A thief who enters people's dreams takes on a job that requires him to plant an idea in a sleeping heir's mind.",
    cast: cast("Leonardo DiCaprio", "Joseph Gordon-Levitt", "Elliot Page", "Tom Hardy"),
    minutes: 148,
    crew: directors("Christopher Nolan"),
  },
  {
    id: "the-matrix",
    kind: "movie",
    title: "The Matrix",
    year: 1999,
    genres: ["Science Fiction", "Action"],
    rating: "R",
    summary:
      "A hacker named Neo meets a group of rebels who can show him what exists beyond the world he knows.",
    cast: cast("Keanu Reeves", "Laurence Fishburne", "Carrie-Anne Moss", "Hugo Weaving"),
    minutes: 136,
    crew: directors("Lana Wachowski", "Lilly Wachowski"),
  },
  {
    id: "alien",
    kind: "movie",
    title: "Alien",
    year: 1979,
    genres: ["Science Fiction", "Horror"],
    rating: "R",
    summary:
      "A distress signal draws the crew of the Nostromo to a barren moon. Something comes back aboard with them.",
    cast: cast("Sigourney Weaver", "Tom Skerritt", "Veronica Cartwright", "John Hurt"),
    minutes: 117,
    crew: directors("Ridley Scott"),
  },
  {
    id: "the-dark-knight",
    kind: "movie",
    title: "The Dark Knight",
    year: 2008,
    genres: ["Action", "Crime", "Thriller"],
    rating: "PG-13",
    summary:
      "Batman and Gotham's new district attorney unite against organized crime as the Joker turns the city against them.",
    cast: cast("Christian Bale", "Heath Ledger", "Aaron Eckhart", "Maggie Gyllenhaal"),
    minutes: 152,
    crew: directors("Christopher Nolan"),
  },
  {
    id: "spirited-away",
    kind: "movie",
    title: "Spirited Away",
    year: 2001,
    genres: ["Animation", "Fantasy", "Adventure"],
    rating: "PG",
    summary:
      "After her parents are transformed, Chihiro takes a job in a bathhouse for spirits while she looks for a way home.",
    cast: cast("Rumi Hiiragi", "Miyu Irino", "Mari Natsuki", "Bunta Sugawara"),
    minutes: 125,
    crew: directors("Hayao Miyazaki"),
  },
  // Fictional Danish features with original artwork.
  {
    id: "sidste-faerge",
    kind: "movie",
    title: "Sidste færge",
    year: 2022,
    genres: ["Drama"],
    rating: "11+",
    summary:
      "Two sisters return to their island home to sell the family boat on the day its ferry service makes its final crossing.",
    cast: cast("Maja Vesterholm", "Signe Haldager", "Poul Ravnsholt"),
    minutes: 101,
    crew: directors("Ida Brøndvig"),
    poster: sidsteFaergePoster,
  },
  {
    id: "nattog-fra-struer",
    kind: "movie",
    title: "Nattog fra Struer",
    year: 2024,
    genres: ["Mystery", "Thriller"],
    rating: "15+",
    summary:
      "A conductor on a late train finds a passenger's coat and ticket after the passenger vanishes between stations.",
    cast: cast("Rune Skovbæk", "Asta Kærholm", "Elias Vesterlund"),
    minutes: 112,
    crew: directors("Mikkel Højmark"),
    poster: nattogFraStruerPoster,
  },
  {
    id: "soendag-i-vaskeriet",
    kind: "movie",
    title: "Søndag i vaskeriet",
    year: 2025,
    genres: ["Comedy", "Drama"],
    rating: "7+",
    summary:
      "When a washing machine floods their building's basement, three neighbors start a laundry service in the courtyard to save the caretaker's job.",
    cast: cast("Freja Lillevang", "Adam Birkholt", "Tove Hesselby"),
    minutes: 94,
    crew: directors("Laura Egebjerg"),
    poster: soendagIVaskerietPoster,
  },
];
