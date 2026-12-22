import { mount, signal, Storage, Text, View } from "nsh";
import type { FacetPage } from "../api/facets";
import {
  defaultLook,
  defaultQuery,
  type FacetField,
  type FacetValue,
  type LibraryOptions,
} from "../api/libraryQuery";
import { LibraryToolbar } from "../components/LibraryToolbar";
import { navigationInputs } from "../shell/inputs";
import { ink, type, width } from "../theme";

const options: LibraryOptions = {
  filters: [
    { id: "hdr", count: 96 },
    { id: "dolby_vision", count: 24 },
    { id: "hdr10_plus", count: 12 },
    { id: "atmos", count: 47 },
    { id: "unwatched", count: 362 },
    { id: "in_progress", count: 13 },
    { id: "unmatched", count: 3 },
    { id: "duplicates", count: 7 },
  ],
  fields: ["genre", "year", "decade", "content_rating", "actor"],
  filterFields: [],
  sorts: ["title", "year", "release", "rating", "duration", "added", "random"],
  types: [{ id: "movies", label: "Movies" }, { id: "folders", label: "Folders" }],
};

const names = [
  "Adele",
  "Aisha",
  "Alma",
  "Amelia",
  "Ana",
  "Ari",
  "Casey",
  "Eden",
  "Emery",
  "Jules",
  "Kai",
  "Reese",
];
const surnames = ["Chen", "Gray", "Morgan", "Patel", "Rivera", "Rivera-Lane"];
const actors = surnames.flatMap((last, surnameIndex) =>
  names.map((first, nameIndex) => ({
    id: "actor-" + (surnameIndex * names.length + nameIndex),
    label: first + " " + last,
    count: 1 + (surnameIndex + nameIndex) % 8,
  }))
);
const values: Partial<Record<FacetField, FacetValue[]>> = {
  genre: [
    { id: "Action", label: "Action", count: 23 },
    { id: "Drama", label: "Drama", count: 89 },
    { id: "Science Fiction", label: "Science Fiction", count: 48 },
  ],
  year: [{ id: "2025", label: "2025", count: 72 }, { id: "2024", label: "2024", count: 54 }],
  decade: [{ id: "2020", label: "2020s", count: 256 }, { id: "2010", label: "2010s", count: 178 }],
  content_rating: [{ id: "PG", label: "PG", count: 47 }, {
    id: "PG-13",
    label: "PG-13",
    count: 59,
  }],
  actor: actors,
};

function Screen() {
  const inputs = navigationInputs();
  const query = signal(defaultQuery());
  const look = signal(defaultLook());
  const total = () => {
    const filter = query();
    if (filter.field && filter.field.field !== "keyword") {
      return values[filter.field.field]?.find(({ id }) => id === filter.field?.value)?.count;
    }
    if (filter.type === "folders") return 9;
    return filter.quick === "all"
      ? 574
      : options.filters.find(({ id }) => id === filter.quick)?.count;
  };
  const record = (key: string, value: unknown) =>
    void Storage.setItem("toolbar." + key, JSON.stringify(value));
  const calls: { field: FacetField; q: string; offset: number }[] = [];
  async function facets(field: FacetField, q: string, offset: number): Promise<FacetPage> {
    calls.push({ field, q, offset });
    record("facets", calls);
    const matches = (values[field] ?? []).filter(({ label }) =>
      label.toLowerCase().includes(q.toLowerCase())
    );
    const end = offset + 18;
    return { values: matches.slice(offset, end), next: end < matches.length ? end : null };
  }
  return (
    <View
      {...inputs}
      style={{ flex: 1, backgroundColor: ink.page, padding: width() < 500 ? 14 : 32, gap: 16 }}
    >
      <Text style={type.page}>Movies</Text>
      <LibraryToolbar
        query={query}
        setQuery={(value) => {
          query.set(value);
          record("query", value);
        }}
        look={look}
        setLook={(value) => {
          look.set(value);
          record("look", value);
        }}
        options={() => options}
        total={total}
        facets={facets}
        play={() => record("action", "play")}
        shuffle={() => record("action", "shuffle")}
        playNext={() => record("action", "playNext")}
        addToQueue={() => record("action", "addToQueue")}
      />
    </View>
  );
}

mount(Screen);
