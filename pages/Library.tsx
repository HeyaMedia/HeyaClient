import {
  batch,
  cleanup,
  computed,
  effect,
  type InputRef,
  keymap,
  List,
  type ListRef,
  type ReadonlyListSource,
  Scroll,
  signal,
  Text,
  untracked,
  View,
  type ViewRef,
  type ViewToken,
  windowSize,
} from "nsh";
import { Path, sectionPart } from "../components/Path";
import { OutsideSearch } from "../components/OutsideSearch";
import { Input } from "nsh/base";
import { capitals, later, plural, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { describe, server as serverAddress, username } from "../api/client";
import { ListEnd, PageEnd, SeeAll } from "../components/BrowseControls";
import { BrowseLoadState } from "../components/BrowseLoadState";
import { overlayOpen } from "../components/Escape";
import { CollectionState, MissingParts } from "../components/MissingParts";
import { useMissingParts } from "../api/collections";
import { CollectionPage } from "./Collection";
import { browse, type BrowseQuery, type SearchQuery, type SearchView } from "../api/catalog";
import { useBrowseList } from "../api/browseList";
import { pageSize, useBrowseWindow } from "../api/browseWindow";
import { loadFacets } from "../api/facets";
import { useLibrarySettings } from "../api/librarySettings";
import {
  browseOptions,
  defaultQuery,
  foldLetters,
  type Letter,
  type LibraryQuery,
  startsDescending,
  toParams,
} from "../api/libraryQuery";
import type { Title } from "../model";
import {
  compactGrid,
  current,
  type Entry,
  expanded,
  openSection,
  openTitle,
  playVideo,
  pushView,
  selectFilter,
} from "../store";
import {
  columns,
  compact,
  gap,
  handheld,
  ink,
  inset,
  low,
  radius,
  roomWidth,
  row,
  sunken,
  tileWidth,
  tv,
  type,
} from "../theme";
import { TitleCard } from "../components/Cards";
import { Circle, Empty } from "../components/Controls";
import { Icon } from "../components/Icon";
import { FilterBar, scrollGuard, softEnds } from "../components/Layout";
import { LetterRail, railWidth } from "../components/LetterRail";
import { LibraryToolbar } from "../components/LibraryToolbar";
import { useEndKeys } from "../components/listKeys";
import {
  DETAILS_ROW_HEIGHT,
  DetailsTable,
  posterGeometry,
  rowHeight,
  rowKey,
  TileSkeleton,
  TitleRow,
  useSlot,
} from "../components/LibraryViews";
import { notify } from "../components/Toast";
import { ListsOverview, SavedPage } from "./Lists";
import { canSaveFilters, saveFilters, smartListArea, SmartListPage } from "./SmartList";
import {
  byBestHit,
  found,
  openSearchHit,
  searchCards,
  SearchHeading,
  searchHits,
  SearchResult,
  SearchSort,
  topHit,
  TopResult,
} from "./SearchResults";
import { playlistSection } from "../api/playlists";
import { autoListsRead, loadAutoLists } from "../api/smart";
import { shortDay } from "../i18n/dates";
import { PlaylistCard, shelfPlaylists } from "./music/shelf";
import { type Direction, focusTarget, moveFocus } from "../shell/focus";
import { hitOf, loadRecents, type RecentHit, remember } from "./search/recent";
import { SearchStart } from "./search/Start";
const sorts = () => [
  { id: "newest", label: t("Year, newest") },
  { id: "oldest", label: t("Year, oldest") },
  { id: "title", label: t("Title A–Z") },
  { id: "added", label: t("Recently added") },
  { id: "rating", label: t("Rating") },
];
/** The server puts the best match first, and the newest of equal ones. */
const serverSorts = () => [{ id: "newest", label: t("Best match") }, ...sorts().slice(1)];
/** Without case and accents. */
const plain = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const letterKeys = [..."abcdefghijklmnopqrstuvwxyz0123456789"];
/** The server's `added_at` as "Dec 20, 2026". */
function addedOn(item: Title) {
  const at = item.kind !== "podcast" ? item.server?.added_at : undefined;
  const [y, m, d] = (at ?? "").slice(0, 10).split("-").map(Number);
  return y && m && d ? shortDay(y, m - 1, d) : undefined;
}
// A movie plays at once. A series or book opens its page, where the next
// episode or the saved place waits.
function playTitle(entry: Title) {
  if (
    entry.kind === "movie" || ((entry.kind === "tv" || entry.kind === "anime") && !entry.server)
  ) playVideo(entry);
  else openTitle(entry);
}

/** A library's titles in one list as long as the library: posters, rows or
 * a table, with the first letters of a title order down the right edge. It
 * reads the pages in view. */
function LibraryGrid(p: { name: string; items?: Title[]; available?: number; ordered?: boolean }) {
  const page = untracked(current);
  const tab = page.tab;
  // The group and library a shelf or sidebar link chose (openLibrary), else
  // the section's own group. A library is its UUID, never its name.
  const group = page.browse?.group ?? (tab.toLowerCase() === "all" ? undefined : tab.toLowerCase());
  const libraryId = page.browse?.library_id ??
    (page.area.startsWith("library:") ? page.area.slice(8) : undefined);
  const library = untracked(() => JSON.stringify([serverAddress(), username(), libraryId, group]));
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
  const options = computed(() => browseOptions(server.first()?.options));
  const rows = (): ReadonlyListSource<Title | undefined> => server.rows();
  const total = () => server.first()?.total ?? 0;
  const letters = computed((): readonly Letter[] =>
    p.ordered || query().sort !== "title" ? [] : foldLetters(server.first()?.letters ?? [])
  );
  // The list below stays mounted, at its place, while a refresh brings new
  // counts, letters and rows. Its branches read only these.
  const waiting = computed(() => !server.ready());
  const filled = server.filled;
  const rail = computed(() => letters().length >= 2);
  const mode = computed(() => (p.ordered ? "posters" : settings.look().mode));
  const space = () => (p.available ?? roomWidth()) - inset() - (rail() ? railWidth + 8 : inset());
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
  const posterGap = 26;
  // Keep a visible title at the same height when new rows sort ahead of it.
  // A new first letter can also change the available width and hence every poster's height.
  const position = () => {
    const posters = mode() === "posters";
    return {
      rows: server.rows(),
      query: settings.query(),
      columns: posters ? grid().columns : 1,
      height: posters
        ? grid().rowHeight + posterGap
        : mode() === "list"
        ? rowHeight()
        : DETAILS_ROW_HEIGHT,
    };
  };
  let previous = untracked(position);
  effect(() => {
    const before = previous;
    const now = previous = position();
    const top = untracked(shown);
    if (!list || !top || before.query !== now.query || before.rows === now.rows) return;
    // The middle poster stays in its row when one title moves across a row boundary.
    const at = top + Math.floor(before.columns / 2);
    const anchor = before.rows.at(at);
    if (!anchor) return;
    const index = now.rows.at(at)?.id === anchor.id
      ? at
      : now.rows.find((row) => row.id === anchor.id);
    if (index === undefined) return;
    const delta = Math.floor(index / now.columns) * now.height -
      Math.floor(at / before.columns) * before.height;
    if (delta) {
      list.scrollToOffset({ offset: (page.offsets.results ?? 0) + delta, animated: false });
    }
  });
  function seen(tokens: readonly ViewToken<Title | undefined>[]) {
    if (!tokens.length) return;
    let top = Infinity;
    let last = 0;
    for (const entry of tokens) {
      top = Math.min(top, entry.index);
      last = Math.max(last, entry.index);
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
    return group === "movies" && q.quick === "all" && !q.filters &&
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
              ...(collection() ? [sectionPart(page.tab, later("Collections"))] : []),
            ]}
            accent={ink.accent}
          />
          <Text style={[compact() ? type.page : type.display, { fontSize: compact() ? 28 : 40 }]}>
            {p.name}
          </Text>
        </View>
        <CollectionState answer={films} />
        {p.ordered
          ? <Text style={type.mono}>{capitals(plural(total(), "{n} title", "{n} titles"))}</Text>
          : (
            <LibraryToolbar
              query={query}
              setQuery={settings.setQuery}
              look={settings.look}
              setLook={settings.setLook}
              options={options}
              total={() => server.first()?.total ?? undefined}
              facets={(field, q, offset) => loadFacets(group, libraryId, field, q, offset)}
              saveFilters={() =>
                canSaveFilters(group, query())
                  ? () => saveFilters(group, untracked(query))
                  : undefined}
              filterValues={(field, q, offset) => loadFacets(group, libraryId, field, q, offset)}
              play={filled() ? play : undefined}
              shuffle={rows().length > 1 ? shuffle : undefined}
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
                    added={addedOn}
                    available={space()}
                  />
                </View>
              )
              : mode() === "list"
              ? (
                <List
                  {...listProps}
                  each={rows()}
                  keyExtractor={rowKey}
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
                  keyExtractor={rowKey}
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
                    rowGap: posterGap,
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
            title={filtered()
              ? t("No matching titles")
              : t("No titles in {name}", { name: p.name })}
            text={filtered()
              ? t("Clear the filters to see the rest of this library.")
              : t("Add media on the server, or ask the server owner to scan this library.")}
            action={filtered() ? t("Clear filters") : t("Open Settings")}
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
    const collection = page.browse?.collection;
    return collection ? <CollectionPage id={collection} name={p.name} other={grid} /> : grid();
  }
  return <SearchPage />;
}

const allSearch = () => [{ id: "all", title: t("All") }];
const searchDestination = new WeakMap<Entry, SearchQuery>();
/** The latest numbers for each kind. Only a search over everything counts them,
 * and choosing one kind opens the page anew. */
let kindCounts: { about: string; found: Record<string, string> } | undefined;

function SearchPage() {
  const page = untracked(current);
  const destination = searchDestination.get(page);
  const all = "all";
  const query = signal(page.query);
  const filter = () => page.filter || all;
  const sort = signal(page.sort);
  const term = computed(() => query().trim());
  let input: InputRef | undefined;
  {
    loadRecents();
    // Playlists are found by name, also before Music was open.
    if (!untracked(autoListsRead) || !untracked(playlistSection.ready)) loadAutoLists();
    const focusSearch = () => {
      if (!expanded() && !overlayOpen()) input?.focus();
    };
    cleanup(
      keymap.bind({ "/": focusSearch, "mod+f": focusSearch }, {
        when: "notEditing",
      }),
    );
    // The arrow keys walk through what the page shows, in every layout.
    cleanup(
      keymap.bind({
        left: () => walk("left"),
        right: () => walk("right"),
        up: () => walk("up"),
        down: () => walk("down"),
      }, { when: "notEditing" }),
    );
    // What the search led to is remembered with its picture.
    cleanup(() => {
      const q = untracked(query).trim();
      const route = untracked(current).route;
      if (!q || route.page === "section") return;
      remember(q, route.page === "person" ? personHit(route.person) : hitOf(route));
    });
  }
  const starting = computed(() => !term());
  // The field stands at the left edge for the arrow keys, so Down goes to the
  // first result and not to the one below the field's middle.
  let edge: ViewRef | undefined;
  const fieldTarget = focusTarget(undefined, undefined, () => edge);
  // A text field keeps the arrow keys from the binding above, so Down has its own there.
  let leaveField: (() => void) | undefined;
  cleanup(() => leaveField?.());
  const walk = (direction: Direction) => {
    if (tv() || expanded() || overlayOpen()) return;
    void moveFocus(direction, { x: 0, y: 0, w: windowSize().width, h: windowSize().height });
  };
  const hits = useBrowseList({
    query: (): SearchQuery | undefined =>
      term()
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
    place: page,
    resetOnClear: true,
  });
  const searchView = computed(() => hits.first()?.page?.search);
  const filters = computed((previous: SearchView["filters"] | undefined) =>
    searchView()?.filters ?? previous ?? allSearch()
  );
  const counts = computed(() => {
    const view = searchView();
    const about = JSON.stringify([term(), destination?.library_id ?? page.libraryScope]);
    if (view?.group === "all") {
      const kinds = Object.fromEntries(view.filters.map((f) => [f.id, "0"]));
      for (const section of view.sections) kinds[section.id] = found(section);
      kindCounts = { about, found: { ...kinds, all: found(view) } };
    }
    return kindCounts?.about === about ? kindCounts.found : undefined;
  });
  /** The kinds that found something. The row stays as it is until new numbers are there. */
  const choices = computed((previous: SearchView["filters"] | undefined) => {
    const known = filters();
    const kinds = counts();
    if (!kinds) return previous?.some((f) => f.id === filter()) ? previous : known;
    return known.filter((f) => f.id === "all" || f.id === filter() || kinds[f.id] !== "0");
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
    remember(next.q);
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
  /** The listener's playlists by name. The app holds them, so they need no answer. */
  const lists = computed(() => {
    const words = plain(term()).split(/\s+/).filter(Boolean);
    if (!words.length || filter() !== all) return [];
    return shelfPlaylists().filter((list) => {
      const name = plain(list.name);
      return words.every((word) => name.includes(word));
    });
  });
  const listed = computed(() => lists().length > 0);
  const count = computed(() =>
    columns(roomWidth() - inset() * 2, compactGrid() ? 119 : compact() ? 136 : 164)
  );
  const size = computed(() => tileWidth(roomWidth() - inset() * 2, count()));
  const searchCount = computed(() => {
    const view = searchView();
    if (!term() || !view || (!view.total && listed())) return "";
    return plural(view.total, "{view} match", "{view} matches", { view: found(view) });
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
  function personHit(id: string): RecentHit | undefined {
    const who = untracked(() => hits.first())?.page?.people?.find((p) => p.id === id);
    return who && {
      kind: "person",
      id,
      title: who.name,
      note: t("Person"),
      image: who.photo ?? undefined,
      round: true,
    };
  }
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
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View
        style={{
          paddingHorizontal: inset(),
          paddingTop: handheld() ? 6 : starting() && !low() ? 44 : 22,
          gap: handheld() ? 10 : 16,
        }}
      >
        <View
          ref={(v) => {
            edge = v;
          }}
          style={{ position: "absolute", left: inset(), bottom: 0, width: 40, height: 1 }}
        />
        {starting() && !handheld()
          ? (
            <Text
              role="header"
              style={[compact() ? type.page : type.display, { textAlign: "center" }]}
            >
              {t("Search")}
            </Text>
          )
          : null}
        <View
          style={[
            row,
            {
              gap: 10,
              paddingHorizontal: 20,
              backgroundColor: ink.surface,
              ...sunken(),
              borderRadius: radius.round,
              height: compact() ? 54 : 62,
              width: "100%",
              maxWidth: 860,
              alignSelf: "center",
            },
          ]}
          focusWithinStyle={{ outlineColor: ink.primary, outlineWidth: 2, outlineStyle: "solid" }}
        >
          <Icon name="search" color={ink.muted} />
          <Input
            ref={(v) => {
              input = v;
              fieldTarget.ref(v);
            }}
            onFocus={() => {
              fieldTarget.onFocus();
              leaveField?.();
              leaveField = keymap.bind("down", () => walk("down"), { when: "always" });
            }}
            onBlur={() => {
              fieldTarget.onBlur();
              leaveField?.();
              leaveField = undefined;
            }}
            testID="query"
            accessibilityLabel={t("Search library")}
            // The keyboard of a phone would cover what there is to browse.
            autoFocus={!handheld() && (!page.focus || page.focus === "query")}
            value={query()}
            onChange={(e) => edit(e.value)}
            placeholder={t("Movies, shows, songs, books, people…")}
            // The arrow keys go on from the field after Return.
            submitBehavior="submit"
            onSubmit={() => {
              if (!untracked(term)) return;
              const top = best() ?? hits.rows().at(0) ??
                previews().find((preview) => preview.rows.length)?.rows[0];
              if (top) openSearchHit(top);
              else if (listed()) openSection("Music", lists()[0].area);
            }}
            style={{
              flex: 1,
              height: 48,
              fontSize: compact() ? 17 : 20,
              color: ink.text,
              caretColor: ink.accent,
              placeholderColor: ink.muted,
            }}
          />
          {query() ? <Circle icon="close" label={t("Clear search")} press={clear} /> : null}
        </View>
        <View
          style={[row, {
            gap: 10,
            flexWrap: compact() ? "wrap" : "nowrap",
            alignItems: "center",
            // Nothing to count or sort before the first letter.
            display: term() ? "flex" : "none",
          }]}
        >
          <View
            style={compact()
              ? { width: "100%", marginHorizontal: -5 }
              : { flex: 1, minWidth: 0, marginLeft: -5 }}
          >
            {term()
              ? (
                <FilterBar
                  items={choices().map((f) => fromServer(f.title))}
                  keys={choices().map((f) => f.id)}
                  counts={counts()}
                  active={filter()}
                  choose={choose}
                />
              )
              : null}
          </View>
          <Text
            testID={"search-count"}
            accessible={!!searchCount()}
            accessibilityLabel={searchCount()}
            style={[
              type.mono,
              compact() ? { flexGrow: 1, minWidth: 200 } : {},
              handheld() && { flex: 1, minWidth: 0, numberOfLines: 1 },
            ]}
          >
            {searchCount() && capitals(searchCount() + "  ·  “" + term() + "”")}
          </Text>
          <SearchSort
            options={serverSorts()}
            selected={sort()}
            choose={chooseSort}
          />
          <Circle
            id="density"
            label={compactGrid() ? t("Larger posters") : t("Smaller posters")}
            icon="grid"
            size={17}
            selected={compactGrid()}
            press={() => compactGrid.update((v) => !v)}
          />
        </View>
        {term() && searchView()?.close_only
          ? (
            <Text testID="close-matches" style={type.body}>
              {t("No exact match for “{term}”. These are the closest names.", { term: term() })}
            </Text>
          )
          : null}
      </View>
      {starting()
        ? (
          <Scroll
            testID="search-start"
            style={{ flex: 1, minHeight: 0 }}
            contentOffset={{ y: page.offsets.start ?? 0 }}
            onScroll={(e) => {
              page.offsets.start = e.offset.y;
            }}
            scrollEventThrottle={64}
            keyboardShouldPersistTaps="handled"
            contentStyle={{ paddingTop: 14 }}
          >
            <SearchStart
              search={(words) => {
                edit(words);
                input?.focus();
              }}
            />
          </Scroll>
        )
        : !hits.ready()
        ? <BrowseLoadState state={hits} kind="grid" columns={count()} tileWidth={size()} />
        : !answered() && !listed()
        ? (
          <Scroll
            style={{ flex: 1, minHeight: 0 }}
            keyboardShouldPersistTaps="handled"
            contentStyle={{ paddingBottom: 46, gap: 26 }}
          >
            <Empty
              title={t("No results")}
              text={t("Nothing matched “{term}”.", { term: term() })}
              action={filter() === all ? t("Clear search") : t("Clear filters")}
              press={filter() === all ? clear : () => choose(all)}
            />
            <View style={{ paddingHorizontal: inset() }}>
              <OutsideSearch words={term} />
            </View>
          </Scroll>
        )
        : everyGroup() || !answered()
        ? (
          <Scroll
            testID="results"
            style={{ flex: 1, minHeight: 0, maskImage: softEnds(false) }}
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
            {listed()
              ? (
                <View testID="search-section-playlists" style={{ gap: 10 }}>
                  <SearchHeading title={t("Playlists")} total={String(lists().length)} />
                  <View style={{ height: 1, backgroundColor: ink.rule, marginTop: -6 }} />
                  <View style={[row, { flexWrap: "wrap", columnGap: gap(), rowGap: 26 }]}>
                    <Each
                      of={lists()}
                      key={(list) => list.area}
                    >
                      {(list) => (
                        <View style={{ width: size() }}>
                          <PlaylistCard list={list()} />
                        </View>
                      )}
                    </Each>
                  </View>
                </View>
              )
              : null}
            <Each of={previews()} key={(preview) => preview.section.id}>
              {(preview) => (
                <View testID={"search-section-" + preview().section.id} style={{ gap: 10 }}>
                  <SearchHeading
                    title={fromServer(preview().section.title)}
                    total={found(preview().section)}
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
            <OutsideSearch words={term} />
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
            header={
              <SearchHeading title={fromServer(section()!.title)} total={found(section()!)} />
            }
          >
            {(hit) => (
              <View style={{ height: searchRowHeight() }}>
                <SearchResult hit={hit()} />
              </View>
            )}
          </List>
        )}
    </View>
  );
}
