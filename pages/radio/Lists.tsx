// The public directory from the Radio sidebar: countries, genres and languages as
// folding groups, and one of them as a page of stations.
import { signal, untracked, View } from "nsh";
import { plural, t } from "../../i18n";
import {
  ensureCountries,
  homeCountry,
  radioCountries,
  radioGenres,
  radioLanguages,
  shownCountry,
  type StationFacet,
  stationList,
  type StationOrder,
} from "../../api/directory";
import { officialCountry } from "../../api/countries";
import type { PathPart } from "../../components/Path";
import type { SideGroup, SideLink } from "../../components/Sidebar";
import { openSection } from "../../store";
import { compact } from "../../theme";
import { Pick } from "../admin/parts";
import { countryName, Directory, SearchField, StationTile } from "../Discover";

/** The Radio tab's area of a directory list, such as "country:DK". */
export const listArea = (by: StationFacet, value: string) => by + ":" + value;
export const parseArea = (area: string) => {
  const found = /^(country|tag|language):(.+)$/.exec(area);
  return found ? { by: found[1] as StationFacet, value: found[2] } : undefined;
};

export const radioPath = (...rest: PathPart[]): PathPart[] => [
  { id: "go-to-radio", label: t("Radio"), open: () => openSection("Radio") },
  ...rest,
];

const countrySearch = signal("");
/** The groups that show every entry, not only the first ones. */
const whole = signal<readonly string[]>([]);
export const showAll = (area: string) => {
  if (!area.startsWith("all:")) return false;
  whole.update((all) => [...all, area.slice(4)]);
  return true;
};

/** The first `first` rows, or all of them by name after "Show all". */
function cut(heading: string, rows: (SideLink & { key: string })[], first: number): SideLink[] {
  if (rows.length <= first + 3) return rows;
  if (whole().includes(heading)) return [...rows].sort((a, b) => a.name.localeCompare(b.name));
  return [...rows.slice(0, first), {
    name: t("Show all {rows}", { rows: rows.length }),
    key: "all:" + heading,
    id: "side-all-" + heading,
  }];
}

const link = (by: StationFacet, value: string, name: string, count: number) => ({
  name,
  key: listArea(by, value),
  id: "side-" + name,
  count,
});

function countryLinks(): SideLink[] {
  const own = homeCountry();
  const sorted = [...radioCountries()]
    .sort((a, b) => Number(b.code === own) - Number(a.code === own) || b.stations - a.stations);
  const row = (c: (typeof sorted)[number]) =>
    link("country", c.code, shownCountry(c.name, c.code), c.stations);
  const words = countrySearch().trim().toLowerCase();
  if (!words) return cut("Countries", sorted.map(row), 12);
  // The usual name and the official one both find a country.
  return sorted.filter((c) =>
    [c.name, shownCountry(c.name, c.code), officialCountry(c.code)].join(" ").toLowerCase()
      .includes(words)
  ).slice(0, 40).map(row);
}

const CountrySearch = () => (
  <View style={{ flexDirection: "row", paddingHorizontal: 4, paddingBottom: 6 }}>
    <SearchField
      narrow
      id="country-search"
      label={t("Find a country")}
      value={countrySearch()}
      change={(words) =>
        countrySearch.set(words)}
      submit={() => {}}
    />
  </View>
);

/**
 * The sidebar's directory groups. A narrow window has one row of chips, so it
 * leaves them out: Discover has the same choices there.
 */
export function directoryGroups(): SideGroup[] {
  if (compact()) return [];
  untracked(() => {
    void ensureCountries();
    radioGenres.ensure();
    radioLanguages.ensure();
  });
  return [
    ...(radioCountries().length
      ? [{
        heading: "Countries",
        label: t("Countries"),
        icon: "globe" as const,
        tools: CountrySearch,
        links: countryLinks(),
      }]
      : []),
    ...(radioGenres.items().length
      ? [{
        heading: "Genres",
        label: t("Genres"),
        icon: "music" as const,
        folded: true,
        links: cut(
          "Genres",
          radioGenres.items().map((g) => link("tag", g.name, g.name, g.stations)),
          30,
        ),
      }]
      : []),
    ...(radioLanguages.items().length
      ? [{
        heading: "Languages",
        label: t("Languages"),
        icon: "captions" as const,
        folded: true,
        links: cut(
          "Languages",
          radioLanguages.items().map((l) => link("language", l.name, l.name, l.stations)),
          20,
        ),
      }]
      : []),
  ];
}

const orders = (): { id: StationOrder; label: string }[] => [
  { id: "popular", label: t("Most played") },
  { id: "votes", label: t("Most votes") },
  { id: "name", label: t("Name") },
];

export const listTitle = (by: StationFacet, value: string) =>
  by === "country" ? countryName(value) ?? value : value;

/** The stations of one country, genre or language. */
export function StationListPage(p: { by: StationFacet; value: string }) {
  void ensureCountries();
  const list = stationList(p.by, p.value);
  list.ensure();
  const count = () => {
    const total = list.total();
    if (total === undefined) return t("Stations from the public directory.");
    return plural(total, "{n} station.", "{n} stations.");
  };
  return (
    <Directory
      path={radioPath()}
      title={listTitle(p.by, p.value)}
      text={count()}
      tools={
        <>
          <SearchField
            id="list-search"
            label={t("Search in this list")}
            value={list.query().q}
            change={(q) => list.set({ q }, true)}
            submit={list.submit}
          />
          <Pick
            id="station-order"
            label={t("Sort")}
            value={list.query().order}
            items={orders()}
            choose={(order) => list.set({ order: order as StationOrder })}
          />
        </>
      }
      chips={null}
      items={list.items}
      keyOf={(s) => s.id}
      cell={(s) => (
        <StationTile
          station={s}
          id={"directory-" + untracked(list.items).findIndex((i) => i.id === s.id)}
        />
      )}
      loading={list.loading}
      error={list.error}
      retry={list.retry}
      clear={() => list.set({ q: "" })}
      more={() => (list.hasMore() ? list.more : undefined)}
    />
  );
}
