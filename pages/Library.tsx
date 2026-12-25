import {
  batch,
  cleanup,
  computed,
  type InputRef,
  type JSX,
  keymap,
  List,
  type ListRef,
  type ReadonlyListSource,
  Scroll,
  signal,
  Storage,
  Text,
  untracked,
  View,
  type ViewToken,
} from "nsh";
import { Path, sectionPart } from "../components/Path";
import { Input } from "nsh/base";
import { landscape, seriesEpisodes } from "../library";
import { describe, fixtures, server as serverAddress, username } from "../api/client";
import { ListEnd, PageEnd, SeeAll } from "../components/BrowseControls";
import { BrowseLoadState } from "../components/BrowseLoadState";
import { overlayOpen } from "../components/Escape";
import { CollectionState, MissingParts } from "../components/MissingParts";
import { useMissingParts } from "../api/collections";
import { CollectionPage } from "./Collection";
import {
  browse,
  type BrowseQuery,
  creditsOf,
  find,
  findPeople,
  type SearchQuery,
  type SearchView,
  songs,
  videos,
} from "../api/catalog";
import { useBrowseList } from "../api/browseList";
import { pageSize, useBrowseWindow } from "../api/browseWindow";
import { loadFacets, sampleFacets } from "../api/facets";
import {
  applyQuery,
  browseOptions,
  defaultLook,
  defaultQuery,
  fieldLabels,
  filterLabels,
  foldLetters,
  type Letter,
  lettersOf,
  type LibraryLook,
  type LibraryQuery,
  optionsOf,
  readFilters,
  sortLabels,
  startsDescending,
  toParams,
} from "../api/libraryQuery";
import type { Title } from "../model";
import {
  compactGrid,
  current,
  type Entry,
  expanded,
  openAlbum,
  openEpisode,
  openPerson,
  openSection,
  openTitle,
  playVideo,
  pushView,
  selectFilter,
} from "../store";
import {
  center,
  columns,
  compact,
  gap,
  ink,
  inset,
  radius,
  row,
  tileWidth,
  type,
  width,
} from "../theme";
import { TitleCard } from "../components/Cards";
import { Circle, Empty, Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { FilterBar, scrollGuard } from "../components/Layout";
import { PersonChip } from "../components/Details";
import { LetterRail, railWidth } from "../components/LetterRail";
import { LibraryToolbar } from "../components/LibraryToolbar";
import { useEndKeys } from "../components/listKeys";
import {
  DetailsTable,
  posterGeometry,
  rowHeight,
  TileSkeleton,
  TitleRow,
  useSlot,
} from "../components/LibraryViews";
import { notify } from "../components/Toast";
import { ListsOverview, SavedPage } from "./Lists";
import { canSaveFilters, saveFilters, smartListArea, SmartListPage } from "./SmartList";
import {
  byBestHit,
  Hit,
  openSearchHit,
  searchCards,
  SearchHeading,
  searchHits,
  SearchResult,
  SearchSort,
  topHit,
  TopResult,
} from "./SearchResults";

let recentKey = "heya.recentSearches";
const recentLimit = 8;
const recentSearches = signal<string[]>([]);
let recentLoaded = false;
let recentTouched = false;

function loadRecentSearches() {
  const key = "heya.recentSearches" +
    (untracked(fixtures)
      ? ""
      : ":" + JSON.stringify([untracked(serverAddress), untracked(username)]));
  if (key !== recentKey) {
    recentKey = key;
    recentLoaded = false;
    recentTouched = false;
    recentSearches.set([]);
  }
  if (recentLoaded) return;
  recentLoaded = true;
  void Storage.getItem(recentKey)
    .catch(() => null)
    .then((raw) => {
      if (!raw || recentTouched || key !== recentKey) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          recentSearches.set(
            parsed
              .filter((v): v is string => typeof v === "string" && !!v.trim())
              .map((v) => v.trim())
              .slice(0, recentLimit),
          );
        }
      } catch {
        /* Ignore unreadable local search history. */
      }
    });
}

function rememberSearch(raw: string) {
  const term = raw.trim();
  if (!term) return;
  recentTouched = true;
  const foldTerm = term.toLowerCase();
  const next = [term, ...untracked(recentSearches).filter((s) => s.toLowerCase() !== foldTerm)]
    .slice(0, recentLimit);
  recentSearches.set(next);
  void Storage.setItem(recentKey, JSON.stringify(next)).catch(() => {});
}

function clearRecentSearches() {
  recentTouched = true;
  recentSearches.set([]);
  void Storage.removeItem(recentKey).catch(() => {});
}

const groups = ["All", "Movies", "TV", "Anime", "Music", "Books", "Audiobooks", "Podcasts"];
const groupsByKind = {
  movie: "Movies",
  tv: "TV",
  anime: "Anime",
  artist: "Music",
  book: "Books",
  podcast: "Podcasts",
};
const sorts = [
  { id: "newest", label: "Year, newest" },
  { id: "oldest", label: "Year, oldest" },
  { id: "title", label: "Title A–Z" },
  { id: "added", label: "Recently added" },
  { id: "rating", label: "Rating" },
];
/** The server puts the best match first, and the newest of equal ones. */
const serverSorts = [{ id: "newest", label: "Best match" }, ...sorts.slice(1)];
const imdb = (
  t: Title,
) => ("ratings" in t ? (t.ratings?.find((r) => r.source === "IMDb")?.value ?? 0) : 0);
const newest = (title: Title) =>
  "year" in title ? title.year : title.kind === "artist" ? (title.albums[0]?.year ?? 0) : 0;
// Episodes and songs match by their own titles and open directly, beside
// the titles they belong to.
const fold = (text: string) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "");
const hitLimit = 20;
function Hits(p: { heading: string; count: number; flush?: boolean; children: JSX.Element }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={[row, { gap: 10 }]}>
        <Text style={[type.mono, { color: ink.accent }]}>{p.heading}</Text>
        <Text style={[type.mono, { color: ink.muted }]}>{p.count}</Text>
      </View>
      <View style={{ marginHorizontal: -inset() }}>
        <Scroll
          {...scrollGuard()}
          horizontal
          scrollbar={false}
          contentStyle={{ flexDirection: "row", gap: 8, paddingHorizontal: inset() }}
        >
          {p.children}
        </Scroll>
      </View>
    </View>
  );
}
// Each library remembers its filters, order and look on this device. A
// history entry keeps its own, so Back returns to the same results.
const settingsKey = (library: string) => "heya.library:" + library;
const remembered = new Map<string, { query?: LibraryQuery; look?: LibraryLook }>();
const own = (record: object, key: unknown) => typeof key === "string" && Object.hasOwn(record, key);
function readSettings(raw: string | null): { query?: LibraryQuery; look?: LibraryLook } {
  try {
    const saved = JSON.parse(raw ?? "null") as {
      query?: Partial<LibraryQuery>;
      look?: Partial<LibraryLook>;
    } | null;
    const q = saved?.query;
    const f = q?.field;
    const l = saved?.look;
    return {
      query: q && own(sortLabels, q.sort)
        ? {
          quick: own(filterLabels, q.quick) ? q.quick! : "all",
          sort: q.sort!,
          descending: q.descending === true,
          field: f && own(fieldLabels, f.field) && typeof f.value === "string" &&
              typeof f.label === "string"
            ? { field: f.field, value: f.value, label: f.label }
            : undefined,
          filters: readFilters(q.filters),
          type: typeof q.type === "string" ? q.type : undefined,
        }
        : undefined,
      look: l && (l.mode === "posters" || l.mode === "list" || l.mode === "details") &&
          typeof l.size === "number"
        ? { mode: l.mode, size: Math.max(0, Math.min(1, l.size)) }
        : undefined,
    };
  } catch {
    return {};
  }
}
// A random order keeps its seed while its pages load; choosing it again reshuffles.
const reseed = (q: LibraryQuery, last?: LibraryQuery) =>
  q.sort === "random" && (q.seed == null || last?.sort !== "random")
    ? { ...q, seed: Math.floor(Math.random() * 2 ** 31) }
    : q;
function useLibrarySettings(page: Entry, library: string) {
  const known = remembered.get(library);
  const query = signal(page.library ?? (known ? reseed(known.query ?? defaultQuery()) : undefined));
  const look = signal(page.look ?? known?.look ?? defaultLook());
  page.library = untracked(query);
  if (!page.library) {
    let alive = true;
    cleanup(() => (alive = false));
    void Storage.getItem(settingsKey(library))
      .catch(() => null)
      .then((raw) => {
        const stored = readSettings(raw);
        if (!remembered.has(library)) remembered.set(library, stored);
        if (!alive || untracked(query)) return;
        const q = reseed(stored.query ?? defaultQuery());
        page.library = q;
        batch(() => {
          query.set(q);
          if (!page.look && stored.look) look.set(page.look = stored.look);
        });
      });
  }
  const save = (appearance = untracked(look)) => {
    const q = untracked(query);
    const entry = { query: q && { ...q, seed: undefined }, look: appearance };
    remembered.set(library, entry);
    void Storage.setItem(settingsKey(library), JSON.stringify(entry)).catch(() => {});
  };
  return {
    /** Undefined until this device's saved query has been read. */
    query,
    look,
    setQuery(next: LibraryQuery) {
      const last = untracked(query);
      const q = reseed(next, last);
      if (JSON.stringify(q) !== JSON.stringify(last)) {
        page.offsets.results = 0;
        page.focus = undefined;
      }
      page.library = q;
      query.set(q);
      save();
    },
    setLook(next: LibraryLook) {
      if (next.mode !== untracked(look).mode) {
        page.look ??= untracked(look);
        save(next);
        pushView(page, { look: next }, "library-view", true);
        return;
      }
      page.look = next;
      look.set(next);
      save();
    },
  };
}

const letterKeys = [..."abcdefghijklmnopqrstuvwxyz0123456789"];
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The server's `added_at` as "Dec 20, 2026". */
function addedOn(item: Title) {
  const at = item.kind !== "podcast" ? item.server?.added_at : undefined;
  const [y, m, d] = (at ?? "").slice(0, 10).split("-").map(Number);
  return y && m && d ? months[m - 1] + " " + d + ", " + y : undefined;
}
// A movie plays at once. A series or book opens its page, where the next
// episode or the saved place waits.
function playTitle(t: Title) {
  if (t.kind === "movie" || ((t.kind === "tv" || t.kind === "anime") && !t.server)) playVideo(t);
  else openTitle(t);
}

/** A library's titles in one list as long as the library: posters, rows or
 * a table, with the first letters of a title order down the right edge. A
 * server library reads the pages in view; the sample library runs the same
 * query over its titles. */
function LibraryGrid(p: { name: string; items?: Title[]; available?: number; ordered?: boolean }) {
  const page = untracked(current);
  const tab = page.tab;
  // The group and library a shelf or sidebar link chose (openLibrary), else
  // the section's own group. A library is its UUID, never its name.
  const group = page.browse?.group ?? (tab.toLowerCase() === "all" ? undefined : tab.toLowerCase());
  const libraryId = page.browse?.library_id ??
    (page.area.startsWith("library:") ? page.area.slice(8) : undefined);
  const library = untracked(() =>
    fixtures()
      ? "sample:" + tab + "/" + p.name
      : JSON.stringify([serverAddress(), username(), libraryId, group])
  );
  const settings = useLibrarySettings(page, library);
  const query = () => settings.query() ?? defaultQuery();
  const browseQuery = (q: LibraryQuery, limit: number): BrowseQuery => ({
    view: "library",
    group,
    library_id: libraryId,
    ...toParams(q),
    limit,
  });
  const server = useBrowseWindow({
    query: () => (settings.query() ? browseQuery(settings.query()!, pageSize) : undefined),
    pick: (model) => model.titlesOn("results"),
    place: page,
  });
  const local = computed(() => (p.ordered ? (p.items ?? []) : applyQuery(p.items ?? [], query())));
  const options = computed(() =>
    fixtures() ? optionsOf(p.items ?? []) : browseOptions(server.first()?.options)
  );
  const rows = (): ReadonlyListSource<Title | undefined> => (fixtures() ? local() : server.rows());
  const total = () => (fixtures() ? local().length : (server.first()?.total ?? 0));
  const letters = computed((): readonly Letter[] =>
    p.ordered || query().sort !== "title"
      ? []
      : fixtures()
      ? lettersOf(local())
      : foldLetters(server.first()?.letters ?? [])
  );
  // The list below stays mounted, at its place, while a refresh brings new
  // counts, letters and rows. Its branches read only these.
  const waiting = computed(() => !fixtures() && !server.ready());
  const filled = computed(() => total() > 0);
  const rail = computed(() => letters().length >= 2);
  const mode = computed(() => (p.ordered ? "posters" : settings.look().mode));
  const space = () => (p.available ?? width()) - inset() - (rail() ? railWidth + 8 : inset());
  // The list shares the width out exactly, and the card's height follows
  // its cell's width. Rows are whole points tall, as layout rounds them, so
  // the estimate is the measured height and the list never shifts.
  const grid = computed(() => {
    const g = posterGeometry(space(), settings.look().size, compactGrid());
    return { ...g, rowHeight: Math.ceil(((space() - (g.columns - 1) * g.gap) / g.columns) * 1.5) };
  });
  // The first row in view, for the rail's highlight.
  const shown = signal(0);
  const active = computed(() => {
    let at = letters()[0]?.letter;
    for (const l of letters()) {
      if (l.offset > shown()) break;
      at = l.letter;
    }
    return at;
  });
  let list: ListRef | undefined;
  function seen(tokens: readonly ViewToken<Title | undefined>[]) {
    if (!tokens.length) return;
    let top = Infinity;
    let last = 0;
    for (const t of tokens) {
      top = Math.min(top, t.index);
      last = Math.max(last, t.index);
    }
    shown.set(top);
    server.show(top, last);
  }
  // The row lands below the list's top padding, as the first row does.
  function reach(index: number) {
    shown.set(index);
    server.jump(index);
    const pad = mode() === "posters" ? 21 : mode() === "list" ? 8 : 0;
    list?.scrollToIndex({ index, animated: false, viewOffset: pad });
  }
  const jump = (letter: Letter) => reach(letter.offset);
  useEndKeys(() => rows().length, reach);
  // A letter typed in the list jumps to it, or to the next letter there is.
  function typed(key: string) {
    const all = letters();
    const want = /[0-9]/.test(key) ? "#" : key.toUpperCase();
    const down = query().descending;
    const hit = all.find((l) => l.letter === want) ??
      (want === "#"
        ? all[0]
        : all.find((l) => l.letter !== "#" && (down ? l.letter < want : l.letter > want))) ??
      all.at(-1);
    if (hit) jump(hit);
  }
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);
  const filtered = () =>
    query().quick !== "all" || !!query().field || !!query().filters ||
    !!query().type;
  // Play starts the first title in the current order; Shuffle a random one.
  const play = () => {
    const first = rows().at(0);
    if (first) playTitle(first);
  };
  const shuffle = () => {
    if (fixtures()) {
      const all = local();
      if (all.length) playTitle(all[Math.floor(Math.random() * all.length)]);
      return;
    }
    const seed = Math.floor(Math.random() * 2 ** 31);
    void browse(browseQuery({ ...query(), sort: "random", seed }, 1))
      .then((model) => {
        const pick = model.titlesOn("results")[0];
        if (pick) playTitle(pick);
      })
      .catch((e) => notify(describe(e)));
  };
  const listProps = {
    ref: (r: ListRef) => (list = r),
    testID: "results",
    // Read again by a list that mounts later, such as after a filter found nothing.
    get contentOffset() {
      return { y: page.offsets.results ?? 0 };
    },
    onScroll: (e: { offset: { y: number } }) => {
      page.offsets.results = e.offset.y;
    },
    onViewableItemsChange: (e: { viewableItems: ViewToken<Title | undefined>[] }) =>
      seen(e.viewableItems),
    onLoadMore: server.loadMore,
  };
  // Under a whole movie collection: its films that are not in the library.
  const collection = computed(() => {
    const q = query();
    return !fixtures() && group === "movies" && q.quick === "all" && !q.filters &&
        q.field?.field === "collection"
      ? q.field.value
      : "";
  });
  const films = useMissingParts(collection);
  const footer = <MissingParts answer={films} />;
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 6, gap: 16 }}>
        <View style={{ gap: 6 }}>
          <Path
            parts={[
              sectionPart(page.tab),
              ...(collection() ? [sectionPart(page.tab, "Collections")] : []),
            ]}
            accent={ink.accent}
          />
          <Text style={[compact() ? type.page : type.display, { fontSize: compact() ? 28 : 40 }]}>
            {p.name}
          </Text>
        </View>
        <CollectionState answer={films} />
        {p.ordered
          ? <Text style={type.mono}>{total() + (total() === 1 ? " TITLE" : " TITLES")}</Text>
          : (
            <LibraryToolbar
              query={query}
              setQuery={settings.setQuery}
              look={settings.look}
              setLook={settings.setLook}
              options={options}
              total={() => (fixtures() || server.first() ? total() : undefined)}
              facets={(field, q, offset) =>
                fixtures()
                  ? sampleFacets(p.items ?? [], field, q, offset)
                  : loadFacets(group, libraryId, field, q, offset)}
              saveFilters={() =>
                canSaveFilters(group, query())
                  ? () => saveFilters(group, untracked(query))
                  : undefined}
              filterValues={(field, q, offset) => loadFacets(group, libraryId, field, q, offset)}
              play={total() ? play : undefined}
              shuffle={total() > 1 ? shuffle : undefined}
            />
          )}
      </View>
      {waiting()
        ? (
          <BrowseLoadState
            state={server}
            kind="grid"
            columns={grid().columns}
            tileWidth={grid().tileWidth}
          />
        )
        : filled()
        ? (
          <View
            style={[row, { flex: 1, minHeight: 0, alignItems: "stretch" }]}
            onFocusIn={() => {
              release();
              if (rail()) {
                unbind = keymap.bind(
                  Object.fromEntries(letterKeys.map((k) => [k, () => typed(k)])),
                  { forFocus: true },
                );
              }
            }}
            onFocusOut={release}
          >
            {mode() === "details"
              ? (
                <View
                  style={{
                    flex: 1,
                    minHeight: 0,
                    paddingLeft: inset(),
                    paddingRight: rail() ? 8 : inset(),
                  }}
                >
                  <DetailsTable
                    testID="results"
                    listRef={listProps.ref}
                    contentOffset={listProps.contentOffset}
                    onScroll={listProps.onScroll}
                    onViewableItemsChange={listProps.onViewableItemsChange}
                    onLoadMore={listProps.onLoadMore}
                    rows={rows()}
                    sort={query().sort}
                    descending={query().descending}
                    onSort={(sort) =>
                      settings.setQuery({
                        ...query(),
                        sort,
                        descending: sort === query().sort
                          ? !query().descending
                          : startsDescending(sort),
                      })}
                    press={openTitle}
                    added={fixtures() ? undefined : addedOn}
                    available={space()}
                  />
                </View>
              )
              : mode() === "list"
              ? (
                <List
                  {...listProps}
                  each={rows()}
                  keyExtractor={(_, i) => String(i)}
                  estimatedItemSize={rowHeight()}
                  footer={footer}
                  style={{ flex: 1, minHeight: 0 }}
                  contentStyle={{
                    paddingLeft: inset(),
                    paddingRight: rail() ? 8 : inset(),
                    paddingTop: 8,
                    paddingBottom: 46,
                  }}
                >
                  {(item, index) => (
                    <TitleRow item={item()} index={index()} press={openTitle} prefix="result" />
                  )}
                </List>
              )
              : (
                <List
                  {...listProps}
                  each={rows()}
                  keyExtractor={(_, i) => String(i)}
                  numColumns={grid().columns}
                  estimatedItemSize={grid().rowHeight}
                  footer={footer}
                  style={{ flex: 1, minHeight: 0 }}
                  contentStyle={{
                    paddingLeft: inset(),
                    paddingRight: rail() ? 8 : inset(),
                    paddingTop: 21,
                    paddingBottom: 46,
                    columnGap: grid().gap,
                    rowGap: 26,
                  }}
                >
                  {(item, index) => {
                    const slot = useSlot(item);
                    return (
                      <View style={{ height: grid().rowHeight }}>
                        {slot.loaded()
                          ? <TitleCard item={slot.item()} prefix="result" badge />
                          : (
                            <TileSkeleton
                              width={grid().tileWidth}
                              height={grid().rowHeight}
                              testID={"slot-" + index()}
                            />
                          )}
                      </View>
                    );
                  }}
                </List>
              )}
            {rail() ? <LetterRail letters={letters()} active={active()} jump={jump} /> : null}
            <PageEnd state={server} />
          </View>
        )
        : (
          <Empty
            title={filtered() ? "No matching titles" : "No titles in " + p.name}
            text={filtered()
              ? "Clear the filters to see the rest of this library."
              : "Add media on the server, or ask the server owner to scan this library."}
            action={filtered() ? "Clear filters" : "Open Settings"}
            press={filtered()
              ? () =>
                settings.setQuery({ ...query(), quick: "all", field: undefined, type: undefined })
              : () => openSection("Settings")}
          />
        )}
    </View>
  );
}

export function Library(
  p: { name: string; items?: Title[]; available?: number; ordered?: boolean },
) {
  const page = untracked(current);
  if (p.name === "My list" && page.area === ":overview") return <ListsOverview />;
  if (p.name === "My list" && page.area.startsWith(smartListArea)) {
    return <SmartListPage id={page.area.slice(smartListArea.length)} />;
  }
  if (p.name === "My list") return <SavedPage listKey={page.area || undefined} />;
  if (p.name !== "Search") {
    const grid = () => (
      <LibraryGrid name={p.name} items={p.items} available={p.available} ordered={p.ordered} />
    );
    const collection = untracked(fixtures) ? undefined : page.browse?.collection;
    return collection ? <CollectionPage id={collection} name={p.name} other={grid} /> : grid();
  }
  return <SearchPage />;
}

const allSearch = [{ id: "all", title: "All" }];
const searchDestination = new WeakMap<Entry, SearchQuery>();
/** The latest numbers for each kind. Only a search over everything counts them,
 * and choosing one kind opens the page anew. */
let kindCounts: { about: string; found: Record<string, number> } | undefined;

function SearchPage() {
  const page = untracked(current);
  const connected = !untracked(fixtures);
  const destination = searchDestination.get(page);
  const all = connected ? "all" : "All";
  const query = signal(page.query);
  const filter = () => page.filter || all;
  const sort = signal(page.sort);
  const term = computed(() => query().trim());
  let input: InputRef | undefined;
  {
    loadRecentSearches();
    const focusSearch = () => {
      if (!expanded() && !overlayOpen()) input?.focus();
    };
    cleanup(
      keymap.bind({ "/": focusSearch, "mod+f": focusSearch }, {
        when: "notEditing",
      }),
    );
    cleanup(() => {
      const q = untracked(query).trim();
      if (q && untracked(current).route.page !== "section") rememberSearch(q);
    });
  }
  const hits = useBrowseList({
    query: (): SearchQuery | undefined =>
      connected && term()
        ? {
          view: "search",
          group: filter(),
          q: term(),
          sort: sort(),
          limit: destination?.limit ?? 60,
          library_id: destination?.library_id ?? page.libraryScope,
          genre: destination?.genre,
          id: destination?.id,
        }
        : undefined,
    pick: (model) => {
      const view = model.page?.search;
      const section = view?.sections[0];
      return view?.group !== "all" && section ? searchHits(model, section) : [];
    },
    key: (hit) => hit.id,
    place: connected ? page : undefined,
    resetOnClear: true,
  });
  const searchView = computed(() => hits.first()?.page?.search);
  const filters = computed((previous: SearchView["filters"] | undefined) =>
    searchView()?.filters ?? previous ?? allSearch
  );
  const counts = computed(() => {
    const view = searchView();
    const about = JSON.stringify([term(), destination?.library_id ?? page.libraryScope]);
    if (view?.group === "all") {
      const found = Object.fromEntries(view.filters.map((f) => [f.id, 0]));
      for (const section of view.sections) found[section.id] = section.total;
      kindCounts = { about, found: { ...found, all: view.total } };
    }
    return kindCounts?.about === about ? kindCounts.found : undefined;
  });
  const previews = computed(() => {
    const model = hits.first();
    const view = searchView();
    if (!model || view?.group !== "all") return [];
    return byBestHit(view.sections).map((section) => ({
      section,
      rows: searchHits(model, section),
    }));
  });
  const best = computed(() => {
    const model = hits.first();
    return model && searchView()?.group === "all" ? topHit(model) : undefined;
  });
  function showGroup(next: SearchQuery) {
    rememberSearch(next.q);
    batch(() => {
      openSection("Search", "from:" + page.key);
      const place = current();
      place.query = next.q;
      place.libraryScope = next.library_id ?? undefined;
      place.filter = next.group;
      place.sort = next.sort;
      searchDestination.set(place, next);
    });
  }
  const result = computed(() => {
    if (!fixtures()) return [];
    const matches = find(query()).filter((t) =>
      filter() === "All" || groupsByKind[t.kind] === filter()
    );
    switch (sort()) {
      case "title":
        return matches.sort((a, b) => a.title.localeCompare(b.title));
      case "oldest":
        return matches.sort((a, b) => newest(a) - newest(b));
      case "added":
        return matches.reverse();
      case "rating":
        return matches.sort((a, b) => imdb(b) - imdb(a));
      default:
        return matches.sort((a, b) => newest(b) - newest(a));
    }
  });
  const count = computed(() =>
    columns(width() - inset() * 2, compactGrid() ? 119 : compact() ? 136 : 164)
  );
  const size = computed(() => tileWidth(width() - inset() * 2, count()));
  const people = computed(() =>
    fixtures() && filter() === "All"
      ? findPeople(query()).map((p) => ({ ...p, titles: creditsOf(p.id).length }))
      : []
  );
  const words = computed(() => fold(query()).split(/\s+/).filter(Boolean));
  const matches = (text: string) => words().every((w) => fold(text).includes(w));
  const episodes = computed(() =>
    fixtures() && words().length
      ? videos()
        .flatMap((v) =>
          v.kind !== "movie" && (filter() === "All" || groupsByKind[v.kind] === filter())
            ? seriesEpisodes(v)
              .filter(({ episode }) => matches(episode.title))
              .map(({ season, episode }) => ({ series: v, season, episode }))
            : []
        )
        .slice(0, hitLimit)
      : []
  );
  const tracks = computed(() =>
    fixtures() && words().length && (filter() === "All" || filter() === "Music")
      ? songs()
        .filter((s) => matches(s.title))
        .slice(0, hitLimit)
      : []
  );
  const grouped = computed(() =>
    groups
      .slice(1)
      .map((name) => ({
        name,
        items: result().slice().filter((t) => groupsByKind[t.kind] === name),
      }))
      .filter((g) => g.items.length)
  );
  const showGrouped = () => !connected && !!term() && filter() === "All";
  const counted = (one: string, many: string) =>
    result().length + (result().length === 1 ? one : many);
  const searchCount = computed(() => {
    const matches = searchView()?.total;
    if (!term() || matches == null) return "";
    return matches.toLocaleString() + (matches === 1 ? " match" : " matches");
  });
  const section = computed(() => searchView()?.sections[0]);
  // The results stay mounted while a refresh brings new copies of them.
  const answered = computed(() => !!section());
  const everyGroup = computed(() => searchView()?.group === "all");
  const searchGrid = () => !!section() && searchCards(section()!.layout);
  const searchRowHeight = computed(() => {
    switch (section()?.layout) {
      case "posters":
        return Math.round(size() * 1.5);
      case "artists":
        return size() + 52;
      case "albums":
      case "audiobooks":
        return size();
      default:
        return 52;
    }
  });
  const choose = (value: string) => selectFilter(value, all, true);
  function edit(v: string) {
    if (page.query !== v) {
      page.offsets.results = 0;
      page.focus = undefined;
    }
    page.query = v;
    query.set(v);
  }
  function chooseSort(id: string) {
    if (page.sort !== id) {
      page.offsets.results = 0;
      page.focus = undefined;
    }
    page.sort = id;
    sort.set(id);
  }
  function clear() {
    if (filter() !== all) {
      pushView(page, { filter: all, query: "" }, "query", true);
    } else {
      edit("");
      input?.focus();
    }
  }
  const peopleStrip = () => (
    <View style={{ gap: 10 }}>
      <View style={[row, { gap: 10 }]}>
        <Text style={[type.mono, { color: ink.accent }]}>PEOPLE</Text>
        <Text style={[type.mono, { color: ink.muted }]}>{people().length}</Text>
      </View>
      <View style={{ marginHorizontal: -inset() }}>
        <Scroll
          {...scrollGuard()}
          horizontal
          scrollbar={false}
          contentStyle={{ flexDirection: "row", gap: 8, paddingHorizontal: inset() }}
        >
          <Each of={people()} key={(who) => who.id}>
            {(who) => (
              <PersonChip
                id={who().id}
                name={who().name}
                photo={who().photo}
                note={who().titles + (who().titles === 1 ? " title" : " titles")}
                press={() => {
                  rememberSearch(query());
                  openPerson(who().id);
                }}
              />
            )}
          </Each>
        </Scroll>
      </View>
    </View>
  );
  const episodesStrip = () => (
    <Hits heading="EPISODES" count={episodes().length}>
      <Each of={episodes()} key={(h) => h.episode.id}>
        {(h) => (
          <Hit
            id={"episode-hit-" + h().episode.id}
            title={h().episode.title}
            note={h().series.title + "  ·  S" + h().season.number + " E" + h().episode.number}
            art={h().episode.still ?? landscape(h().series)}
            press={() => {
              rememberSearch(query());
              openEpisode(h().series, h().episode);
            }}
          />
        )}
      </Each>
    </Hits>
  );
  const tracksStrip = () => (
    <Hits heading="SONGS" count={tracks().length}>
      <Each of={tracks()} key={(t) => t.id}>
        {(t) => (
          <Hit
            id={"song-hit-" + t().id}
            title={t().title}
            note={t().artist!.title + "  ·  " + t().album!.title}
            art={t().album!.cover}
            press={() => {
              rememberSearch(query());
              openAlbum(t().artist!, t().album!);
            }}
          />
        )}
      </Each>
    </Hits>
  );
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 16 }}>
        <View style={{ gap: 6 }}>
          <Text style={[type.mono, { color: ink.accent }]}>
            ALL LIBRARIES
          </Text>
          <Text style={[compact() ? type.page : type.display, { fontSize: compact() ? 28 : 40 }]}>
            Search
          </Text>
        </View>
        <View
          style={[row, {
            gap: 10,
            flexWrap: compact() ? "wrap" : "nowrap",
            // Nothing to count or sort before the first letter.
            display: connected && !term() ? "none" : "flex",
          }]}
        >
          <Text
            testID={connected ? "search-count" : undefined}
            accessible={connected ? !!searchCount() : undefined}
            accessibilityLabel={connected ? searchCount() : undefined}
            style={[type.mono, compact() ? { width: "100%" } : { flex: 1 }]}
          >
            {connected
              ? searchCount() && (searchCount() + "  ·  “" + term() + "”").toUpperCase()
              : query()
              ? counted(" MATCH", " MATCHES") +
                (people().length
                  ? "  ·  " + people().length + (people().length === 1 ? " PERSON" : " PEOPLE")
                  : "") +
                (episodes().length
                  ? "  ·  " + episodes().length +
                    (episodes().length === 1 ? " EPISODE" : " EPISODES")
                  : "") +
                (tracks().length
                  ? "  ·  " + tracks().length + (tracks().length === 1 ? " SONG" : " SONGS")
                  : "") +
                "  ·  “" +
                query().toUpperCase() +
                "”"
              : counted(" TITLE", " TITLES")}
          </Text>
          <SearchSort
            options={connected ? serverSorts : sorts}
            selected={sort()}
            choose={chooseSort}
          />
          <Circle
            id="density"
            label={compactGrid() ? "Larger posters" : "Smaller posters"}
            icon="grid"
            size={17}
            selected={compactGrid()}
            press={() => compactGrid.update((v) => !v)}
          />
        </View>
        <View
          style={[
            row,
            {
              gap: 10,
              paddingHorizontal: 14,
              backgroundColor: ink.surface,
              borderRadius: radius.button,
              height: 52,
            },
          ]}
          focusWithinStyle={{ outlineColor: ink.primary, outlineWidth: 2, outlineStyle: "solid" }}
        >
          <Icon name="search" color={ink.muted} />
          <Input
            ref={(v) => {
              input = v;
            }}
            testID="query"
            accessibilityLabel="Search library"
            autoFocus={!page.focus || page.focus === "query"}
            value={query()}
            onChange={(e) => edit(e.value)}
            placeholder="Titles, people, artists, tracks, authors…"
            onSubmit={() => {
              rememberSearch(query());
              if (connected) {
                const top = best() ?? hits.rows().at(0) ??
                  previews().find((preview) => preview.rows.length)?.rows[0];
                if (top) openSearchHit(top);
                return;
              }
              const top = result().at(0);
              if (top) openTitle(top);
            }}
            style={{
              flex: 1,
              height: 48,
              fontSize: 17,
              color: ink.text,
              caretColor: ink.accent,
              placeholderColor: ink.muted,
            }}
          />
          {query() ? <Circle icon="close" label="Clear search" press={clear} /> : null}
        </View>
        {!query().trim() && recentSearches().length
          ? (
            <View testID="recent-searches" style={{ gap: 10 }}>
              <View style={[row, { gap: 10 }]}>
                <Text style={[type.mono, { color: ink.accent }]}>RECENT SEARCHES</Text>
                <Text style={[type.mono, { color: ink.muted }]}>{recentSearches().length}</Text>
                <View style={{ flex: 1 }} />
                <Tap
                  id="clear-recent-searches"
                  label="Clear recent searches"
                  press={clearRecentSearches}
                  style={[row, center, {
                    minHeight: 44,
                    paddingHorizontal: 10,
                    borderRadius: radius.button,
                  }]}
                >
                  <Text style={[type.label, { fontSize: 13, color: ink.muted }]}>Clear recent</Text>
                </Tap>
              </View>
              <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                <Each of={recentSearches()}>
                  {(term, i) => (
                    <Tap
                      id={"recent-search-" + i()}
                      label={"Search " + term()}
                      press={() => edit(term())}
                      style={[
                        row,
                        center,
                        {
                          gap: 8,
                          minHeight: 44,
                          paddingHorizontal: 14,
                          borderRadius: radius.round,
                          backgroundColor: ink.surface,
                        },
                      ]}
                    >
                      <Icon name="search" size={14} color={ink.muted} />
                      <Text style={[type.label, { fontSize: 13, color: ink.text }]}>{term()}</Text>
                    </Tap>
                  )}
                </Each>
              </View>
            </View>
          )
          : null}
        <View style={{ marginHorizontal: -5 }}>
          {connected
            ? (
              term()
                ? (
                  <FilterBar
                    items={filters().map((f) => f.title)}
                    keys={filters().map((f) => f.id)}
                    counts={counts()}
                    active={filter()}
                    choose={choose}
                  />
                )
                : null
            )
            : <FilterBar items={groups} active={filter()} choose={choose} />}
        </View>
        {connected && term() && searchView()?.close_only
          ? (
            <Text testID="close-matches" style={type.body}>
              No exact match for “{term()}”. These are the closest names.
            </Text>
          )
          : null}
        {!showGrouped() && people().length ? peopleStrip() : null}
        {!showGrouped() && episodes().length ? episodesStrip() : null}
        {!showGrouped() && tracks().length ? tracksStrip() : null}
      </View>
      {connected
        ? (
          !term()
            ? null
            : !hits.ready()
            ? <BrowseLoadState state={hits} kind="grid" columns={count()} tileWidth={size()} />
            : !answered()
            ? (
              <Empty
                title="No results"
                text={"Nothing matched “" + term() + "”."}
                action={filter() === all ? "Clear search" : "Clear filters"}
                press={filter() === all ? clear : () => choose(all)}
              />
            )
            : everyGroup()
            ? (
              <Scroll
                testID="results"
                style={{ flex: 1, minHeight: 0 }}
                contentOffset={{ y: page.offsets.results ?? 0 }}
                onScroll={(e) => {
                  page.offsets.results = e.offset.y;
                }}
                scrollEventThrottle={64}
                keyboardShouldPersistTaps="handled"
                contentStyle={{
                  paddingHorizontal: inset(),
                  paddingTop: 10,
                  paddingBottom: 46,
                  gap: 26,
                }}
              >
                <Each of={best() ? [best()!] : []} key={(hit) => hit.id}>
                  {(hit) => <TopResult hit={hit()} />}
                </Each>
                <Each of={previews()} key={(preview) => preview.section.id}>
                  {(preview) => (
                    <View testID={"search-section-" + preview().section.id} style={{ gap: 10 }}>
                      <SearchHeading
                        title={preview().section.title}
                        total={preview().section.total}
                      >
                        {preview().section.more
                          ? (
                            <SeeAll
                              id={"search-more-" + preview().section.id}
                              label={preview().section.title}
                              press={() => showGroup(preview().section.more!)}
                            />
                          )
                          : null}
                      </SearchHeading>
                      <View style={{ height: 1, backgroundColor: ink.rule, marginTop: -6 }} />
                      {searchCards(preview().section.layout)
                        ? (
                          <View
                            style={[row, {
                              flexWrap: "wrap",
                              columnGap: gap(),
                              rowGap: 26,
                              alignItems: "flex-start",
                            }]}
                          >
                            <Each
                              of={preview().rows}
                              key={(hit) => hit.id}
                            >
                              {(hit) => (
                                <View style={{ width: size() }}>
                                  <SearchResult hit={hit()} />
                                </View>
                              )}
                            </Each>
                          </View>
                        )
                        : (
                          <View style={{ marginHorizontal: -inset() }}>
                            <Scroll
                              {...scrollGuard()}
                              horizontal
                              scrollbar={false}
                              contentStyle={{
                                flexDirection: "row",
                                gap: 8,
                                paddingHorizontal: inset(),
                              }}
                            >
                              <Each
                                of={preview().rows}
                                key={(hit) => hit.id}
                              >
                                {(hit) => <SearchResult hit={hit()} />}
                              </Each>
                            </Scroll>
                          </View>
                        )}
                    </View>
                  )}
                </Each>
              </Scroll>
            )
            : (
              <List
                testID="results"
                each={hits.rows()}
                keyExtractor={(hit) => hit.id}
                numColumns={searchGrid() ? count() : 1}
                estimatedItemSize={searchRowHeight()}
                style={{ flex: 1, minHeight: 0 }}
                contentStyle={{
                  paddingHorizontal: inset(),
                  paddingTop: 10,
                  paddingBottom: 46,
                  columnGap: gap(),
                  rowGap: searchGrid() ? 26 : 8,
                }}
                contentOffset={{ y: page.offsets.results ?? 0 }}
                onScroll={(e) => {
                  page.offsets.results = e.offset.y;
                }}
                keyboardShouldPersistTaps="handled"
                onLoadMore={hits.loadMore}
                footer={<ListEnd state={hits} />}
                header={<SearchHeading title={section()!.title} total={section()!.total} />}
              >
                {(hit) => (
                  <View style={{ height: searchRowHeight() }}>
                    <SearchResult hit={hit()} />
                  </View>
                )}
              </List>
            )
        )
        : showGrouped() &&
            (result().length || people().length || episodes().length || tracks().length)
        ? (
          <Scroll
            testID="results"
            style={{ flex: 1, minHeight: 0 }}
            contentOffset={{ y: page.offsets.results ?? 0 }}
            onScroll={(e) => {
              page.offsets.results = e.offset.y;
            }}
            scrollEventThrottle={64}
            keyboardShouldPersistTaps="handled"
            contentStyle={{
              paddingHorizontal: inset(),
              paddingTop: 18,
              paddingBottom: 46,
              gap: 26,
            }}
          >
            {people().length ? peopleStrip() : null}
            {episodes().length ? episodesStrip() : null}
            {tracks().length ? tracksStrip() : null}
            <Each of={grouped()} key={(g) => g.name}>
              {(g) => (
                <View style={{ gap: 14 }}>
                  <View style={[row, { gap: 10 }]}>
                    <Text
                      role="header"
                      style={[type.mono, {
                        fontSize: 12.5,
                        letterSpacing: 2.4,
                        fontWeight: 650,
                        color: ink.text,
                      }]}
                    >
                      {g().name.toUpperCase()}
                    </Text>
                    <Text style={[type.mono, { color: ink.accent, fontSize: 12.5 }]}>
                      {g().items.length}
                    </Text>
                  </View>
                  <View style={{ height: 1, backgroundColor: ink.rule, marginTop: -6 }} />
                  <View
                    style={[row, {
                      flexWrap: "wrap",
                      columnGap: gap(),
                      rowGap: 26,
                      alignItems: "flex-start",
                    }]}
                  >
                    <Each
                      of={g().items}
                      key={(t) => t.id}
                    >
                      {(item) => (
                        <View style={{ width: size() }}>
                          <TitleCard item={item()} prefix="result" badge />
                        </View>
                      )}
                    </Each>
                  </View>
                </View>
              )}
            </Each>
          </Scroll>
        )
        : result().length
        ? (
          <List
            testID="results"
            each={result()}
            keyExtractor={(t) => t.id}
            numColumns={count()}
            style={{ flex: 1, minHeight: 0 }}
            estimatedItemSize={size()}
            contentStyle={{
              paddingHorizontal: inset(),
              paddingTop: 21,
              paddingBottom: 46,
              columnGap: gap(),
              rowGap: 26,
            }}
            contentOffset={{ y: page.offsets.results ?? 0 }}
            onScroll={(e) => {
              page.offsets.results = e.offset.y;
            }}
          >
            {(item) => <TitleCard item={item()} prefix="result" uniform badge />}
          </List>
        )
        : episodes().length || tracks().length || people().length
        ? null
        : (
          <Empty
            title="No results"
            text={filter() !== "All" && query().trim()
              ? "Nothing in " + filter() + " matched “" + query().trim() + "”."
              : query().trim()
              ? "Nothing matched “" + query().trim() + "”. Try another search or clear filters."
              : "Try a different title or filter."}
            action="Clear filters"
            press={filter() !== "All" ? () => choose("All") : clear}
          />
        )}
    </View>
  );
}
