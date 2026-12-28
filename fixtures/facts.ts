// Invented links across the movies, people, and music of the test household.
import type { Answer, Link } from "../api/facts";

export const labelId = "00000000-0000-4000-8000-000000000023";
export const placeId = "00000000-0000-4000-8000-000000000024";
export const writerId = "00000000-0000-4000-8000-000000000025";
const sources = [{ name: "Film register", url: "https://example.org", license: "CC0" }];
type Entry = Omit<Link, "people"> & { people?: Link[] };
export const list = (...items: Entry[]) => ({
  items: items.map((item) => ({ people: [], ...item })),
  total: items.length,
  sources,
});
const film = { people: [], name: "The Paper Comet", kind: "movie", item: "f2" };
export const album = { name: "Long Evening", kind: "album", item: "al1" };
const artist = { people: [], name: "The Lanterns", kind: "artist", item: "a1" };
export const actor = {
  name: "Ivy Shore",
  people: [],
  kind: "person",
  item: "00000000-0000-4000-8000-000000000022",
};
export const awards = {
  won: 5,
  nominated: 11,
  best: { key: "oscar", won: 3 },
  sources,
  list: [{ name: "Best Editing", key: "oscar", won: true, year: 2011, with: [actor] }],
};
export const records: Record<string, Answer> = {
  f2: {
    state: "ready",
    awards,
    soundtracks: list(album),
    filmed_in: list(),
    based_on: list({ name: "A Paper Moon", kind: "book" }),
    set_in: list({ name: "Port Green", kind: "place" }),
    orders: {
      items: [{
        franchise: { people: [], name: "Wind Stories", kind: "collection" },
        position: 2,
        previous: { people: [], name: "Harbor Lights", kind: "movie", item: "f1" },
      }],
      sources,
    },
  },
  [actor.item]: {
    state: "ready",
    awards: { ...awards, list: [{ name: "Editing", won: true, for: film, with: [] }] },
  },
  a1: {
    state: "ready",
    members: list({ name: "Mia West", kind: "artist", note: "2012–2017 · Drums" }),
  },
  al1: {
    state: "ready",
    soundtrack_of: list(film),
    labels: list({ name: "Pine Tree", kind: "label", key: labelId, held: 1, note: "PT-01" }),
    credits: [
      { role: "producer", ...list(artist) },
      {
        role: "composer",
        ...list({ name: "Rey Park", kind: "person", held: 1, key: writerId + ":composer" }),
      },
    ],
    places: [{
      role: "mixed",
      places: [{
        people: [],
        name: "Pier Studio",
        kind: "place",
        note: "Port Green",
        held: 2,
        key: placeId,
      }],
      sources,
    }],
  },
  s1: {
    state: "ready",
    covers: list({ name: "Harbor Bells", kind: "song", item: "s2", people: [artist] }),
    samples: list({ name: "Slow Tide", kind: "song", item: "s4" }),
    versions: {
      ...list(
        ...Array.from({ length: 50 }, (_, n) => ({ name: "Version " + (n + 1), kind: "song" })),
      ),
      total: 128,
    },
    credits: [{ role: "performer", ...list({ ...artist, note: "Drums" }) }],
  },
};
