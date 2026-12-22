import type { Person } from "../model";

// Biography fields from the metadata service's person records. People
// without a record still get a page built from their library credits.
export const people: Person[] = [
  {
    id: "timothee-chalamet",
    name: "Timothée Chalamet",
    department: "Acting",
    born: "1995-12-27",
    birthplace: "New York City, New York, USA",
    bio:
      "Timothée Chalamet is an American and French actor. His role in Call Me by Your Name earned him an Academy Award nomination for Best Actor. He plays Paul Atreides in Denis Villeneuve's Dune films.",
  },
  {
    id: "zendaya",
    name: "Zendaya",
    department: "Acting",
    born: "1996-09-01",
    birthplace: "Oakland, California, USA",
    bio:
      "Zendaya is an American actor and singer. She began on the Disney Channel series Shake It Up and won two Primetime Emmy Awards for Euphoria. She plays Chani in Dune and Dune: Part Two.",
  },
  {
    id: "denis-villeneuve",
    name: "Denis Villeneuve",
    department: "Directing",
    born: "1967-10-03",
    birthplace: "Bécancour, Quebec, Canada",
    bio:
      "Denis Villeneuve is a Canadian filmmaker. His films include Incendies, Prisoners, Arrival, Blade Runner 2049, and the Dune films.",
  },
  {
    id: "christopher-nolan",
    name: "Christopher Nolan",
    department: "Directing",
    born: "1970-07-30",
    birthplace: "London, England, UK",
    bio:
      "Christopher Nolan is a British and American filmmaker. His films include Memento, the Dark Knight trilogy, Inception, Interstellar, and Oppenheimer, which won him the Academy Awards for Best Director and Best Picture.",
  },
  {
    id: "bryan-cranston",
    name: "Bryan Cranston",
    department: "Acting",
    born: "1956-03-07",
    birthplace: "Hollywood, California, USA",
    bio:
      "Bryan Cranston is an American actor. After seven seasons as Hal in Malcolm in the Middle, he played Walter White in Breaking Bad and won four Primetime Emmy Awards for the role.",
  },
  {
    id: "hans-zimmer",
    name: "Hans Zimmer",
    department: "Sound",
    born: "1957-09-12",
    birthplace: "Frankfurt am Main, West Germany",
    bio:
      "Hans Zimmer is a German film composer. His scores include The Dark Knight, Inception, Interstellar, and Dune, which won him his second Academy Award.",
  },
];
