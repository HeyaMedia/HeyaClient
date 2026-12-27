import { computed, List, signal, Storage, Text, untracked, View } from "nsh";
import { capitals, later, number, plural, said, t } from "../i18n";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import { Page, Rail, softEnds } from "../components/Layout";
import { Card } from "../components/Cards";
import { ListEnd, SeeAll } from "../components/BrowseControls";
import { BrowseLoadState } from "../components/BrowseLoadState";
import { ArtView, Button, Empty, Tap } from "../components/Controls";
import { noLibrary, nothingYet, noTitles } from "../components/noLibrary";
import type { Domain } from "../model";
import type { Art } from "../model";
import { type Cell, Ledger } from "../components/Details";
import { cover, landscape } from "../library";
import { sessionVersion } from "../api/client";
import { notify } from "../components/Toast";
import {
  browse,
  type BrowseQuery,
  type DashboardBrowse,
  type DashboardDestination,
  type DashboardSection,
  type PageModel,
  shared,
} from "../api/catalog";
import { useSectionPages } from "../api/sectionPages";
import { loadFacets } from "../api/facets";
import { posterGeometry, TileSkeleton } from "../components/LibraryViews";
import { DisplayTools } from "../components/LibraryToolbar";
import { collectionsLook, useLibrarySettings } from "../api/librarySettings";
import type { Library as ServerLibrary } from "../api/types";
import { createList, ensureLists, namedLists } from "../api/lists";
import { rowsInTurn } from "../components/rowsInTurn";
import { useBrowseList, useBrowseRecords } from "../api/browseList";
import {
  compactGrid,
  current,
  type Entry,
  listSection,
  openLibrary,
  openSection,
  saved,
} from "../store";
import {
  cardWidth,
  compact,
  gap,
  ink,
  inset,
  mainWidth,
  rounding,
  row,
  tileWidth,
  type,
} from "../theme";
import { SearchSort } from "./SearchResults";
import { Library } from "./Library";
import { smartListArea } from "./SmartList";
import { Roulette, type RouletteFilters } from "./Roulette";
import { ListFormModal, openList } from "./Lists";
import { AudiobookCard } from "./podcasts/Cards";
import { SectionRail } from "./Sections";
import { ComingRail, Upcoming } from "./Upcoming";

export function Dashboard(p: { name: Domain }) {
  return <ServerDashboard name={p.name} />;
}

const groups: Record<Domain, string> = { Movies: "movies", TV: "tv", Books: "books" };
const kinds: Record<string, string[]> = {
  movies: ["movies"],
  tv: ["tv", "anime"],
  books: ["books", "audiobooks"],
};
const nouns = { Movies: "movies", TV: "TV shows", Books: "books" } as const;
const allOf: Record<Domain, string> = {
  Movies: later("All movies"),
  TV: later("All TV shows"),
  Books: later("All books"),
};
const icons: Record<string, "movie" | "tv" | "anime" | "book" | "headphones"> = {
  movies: "movie",
  tv: "tv",
  anime: "anime",
  books: "book",
  audiobooks: "headphones",
};
type RouletteQuery = DashboardBrowse["roulette"];
// Each group's latest libraries and roulette, so a library list beside the
// dashboard shows the same sidebar without asking for the dashboard again.
// Undefined roulette is not known yet.
const sidebars = new Map<
  string,
  { version: number; libraries: ServerLibrary[]; roulette?: RouletteQuery; collections?: number }
>();

/** How many named lists the sidebar shows before "All lists". */
const listLinks = 8;
/**
 * The viewer's lists below the libraries of Movies and TV. A list can mix movies and shows,
 * so both sections show every list. Lists on Home come first, then the others by name.
 */
function useListLinks(tab: Domain) {
  const creating = signal(false);
  const video = tab !== "Books";
  if (video) void ensureLists();
  const groups = computed((): SideGroup[] => {
    if (!video) return [];
    const all = [...namedLists()].sort((a, b) =>
      (a.pinned ?? Infinity) - (b.pinned ?? Infinity) || a.name.localeCompare(b.name)
    );
    const links: SideGroup["links"] = [
      {
        name: "My list",
        label: t("My list"),
        key: "list:",
        id: "side-list-saved",
        icon: "bookmark",
        count: saved().length,
      },
      ...all.slice(0, listLinks).map((list) => ({
        name: list.name,
        key: "list:" + list.id,
        id: "side-list-" + list.id,
        icon: "queue" as const,
        count: list.count,
      })),
      {
        name: "All lists",
        label: t("All lists"),
        key: "Lists",
        id: "side-all-lists",
        icon: "libraryList",
        count: all.length + 1,
      },
      {
        name: "New list",
        label: t("New list"),
        key: "New list",
        id: "side-new-list",
        icon: "plus",
      },
    ];
    return [{ heading: "Lists", label: t("Lists"), links }];
  });
  return {
    groups,
    /** Follows a link of the group. False for a key of another group. */
    select: (key: string) => {
      // A list shows all its titles, also when one library is open.
      if (key === "Lists") openSection("My list", ":overview");
      else if (key === "New list") creating.set(true);
      else if (key.startsWith("list:")) openSection("My list", key.slice(5));
      else return false;
      return true;
    },
    dialog: () => (
      <>
        {creating()
          ? (
            <ListFormModal
              title={t("New list")}
              submitLabel={t("Create list")}
              close={() => creating.set(false)}
              onSubmit={(name) => createList(name)}
            />
          )
          : null}
      </>
    ),
  };
}

/** The sidebar link of an open page of lists, or none for another page. */
function listLink(page: Entry) {
  if (!listSection(page)) return undefined;
  return page.area === ":overview" || page.area === smartListArea
    ? "Lists"
    : "list:" + page.area.replace(smartListArea, "");
}

/** Opens where a section's See all or a collection leads. The server sends a null library. */
function follow(more: DashboardDestination, label?: string) {
  openLibrary({
    view: more.view,
    group: more.group,
    sort: more.sort,
    library_id: more.library_id ?? undefined,
    collection: more.collection,
    collection_label: label,
  });
}

/**
 * A section's dashboard from the server: the hero, the summary and the
 * server's sections in its order, beside the group's libraries. Area ""
 * is the whole group and "dashboard:<uuid>" one library; openLibrary's
 * "Library", "library:<uuid>" and "Audiobooks" list the titles.
 */
function ServerDashboard(p: { name: Domain }) {
  const page = untracked(current);
  const tab = p.name;
  const group = groups[tab];
  const link = listLink(page);
  const area = page.area;
  const chosen = area.startsWith("dashboard:") ? area.slice(10) : undefined;
  const board = !link && (!area || chosen != null);
  const audio = !board && (area === "Audiobooks" || page.browse?.group === "audiobooks");
  const listed = page.browse?.library_id ??
    (area.startsWith("library:") ? area.slice(8) : undefined);
  const cached = sidebars.get(group);
  const known = cached?.version === untracked(sessionVersion) ? cached : undefined;
  // One request for the dashboard, or for the sidebar when a list opens first.
  const records = useBrowseRecords(
    () => (board || !known ? { view: "dashboard", group, library_id: chosen } : undefined),
    page,
  );
  const model = () => records.model();
  const dash = () => model()?.page?.dashboard;
  // Until the dashboard answers, the libraries Home listed for this group.
  const granted = () =>
    shared()
      .filter((l) => kinds[group].includes(l.kind))
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const side = computed(() => {
    const m = model();
    const d = m?.page?.dashboard;
    if (!m || !d) {
      return known ?? { libraries: granted(), roulette: undefined, collections: undefined };
    }
    const fresh = {
      version: untracked(sessionVersion),
      libraries: m.libs,
      roulette: d.roulette,
      // One library's dashboard counts only its own collections.
      collections: d.library_id
        ? known?.collections
        : d.sections.find((s) => s.id === "collections")?.total ?? 0,
    };
    sidebars.set(group, fresh);
    return fresh;
  });
  const libs = () => side().libraries;
  const titled = () => libs().filter((l) => l.kind !== "audiobooks");
  const spoken = () => libs().filter((l) => l.kind === "audiobooks");
  const count = (list: ServerLibrary[]) => list.reduce((n, l) => n + l.roots, 0);
  const active = link ??
    (page.browse?.collection ? "Collections" : !area ? "Browse" : chosen ?? listed ?? area);
  const lists = useListLinks(tab);
  const bare = () => !count(titled());
  const links = computed(() => {
    const list: SideGroup[] = [
      {
        links: [
          { name: "Browse", label: t("Browse"), icon: "home" },
          ...(tab === "TV"
            ? [{ name: "Coming up", label: t("Coming up"), icon: "calendar" } as const]
            : []),
          {
            name: "Roulette",
            label: t("Roulette"),
            icon: "shuffle",
            disabled: !side().roulette,
            note: side().roulette !== null
              ? undefined
              : bare()
              ? t("No titles yet")
              : t("Every title is started"),
          },
          ...(titled().length
            ? [
              {
                name: "Library",
                label: t("Library"),
                icon: "grid",
                count: count(titled()),
              } as const,
            ]
            : []),
          ...(spoken().length
            ? [
              {
                name: "Audiobooks",
                label: t("Audiobooks"),
                icon: "headphones",
                count: count(spoken()),
              } as const,
            ]
            : []),
          ...(tab === "Books" || side().collections === 0 ? [] : [
            {
              name: "Collections",
              label: t("Collections"),
              icon: "folder",
              count: side().collections,
            } as const,
          ]),
        ],
      },
      {
        heading: "Libraries",
        label: t("Libraries"),
        links: libs().map((l) => ({
          name: l.name,
          key: l.id,
          id: "side-" + l.id,
          count: l.roots,
          icon: icons[l.kind] ?? icons[group],
        })),
      },
      ...lists.groups(),
    ];
    return list.filter((g) => g.links.length);
  });
  // The first hero's art behind the sidebar; a book or audiobook lends its cover.
  const art = (): Art | undefined => {
    const first = dash()?.hero[0];
    const item = first ? model()?.homeItem(first) : undefined;
    if (item?.kind === "title") return landscape(item.title);
    if (item?.kind === "audiobook") return item.book.cover;
  };
  // Roulette draws from the server's shuffle of unstarted titles, narrowed by its chips.
  const rouletteReady = computed(() => side().roulette !== undefined);
  const draw = async (f: RouletteFilters, count: number) => {
    const roulette = untracked(side).roulette;
    if (!roulette) return [];
    const result = await browse({
      ...roulette,
      filter: f.everyone ? "unwatched_everyone" : roulette.filter,
      library_id: roulette.library_id ?? undefined,
      limit: count,
      genre: f.genre,
      decade: f.decade,
      min_rating: f.minRating,
      max_minutes: f.maxMinutes,
    });
    return result.homeItemsOn("results").flatMap((item) =>
      item.kind === "title" ? [item.title] : []
    );
  };
  const genres = signal<string[]>([]);
  if (area === "Roulette") {
    void loadFacets(group, chosen, "genre", "", 0, 30)
      .then((facets) =>
        genres.set([...facets.values].sort((a, b) => b.count - a.count).map((v) => v.id))
      )
      .catch(() => {});
  }
  const listName = () =>
    page.browse?.collection_label ??
      libs().find((l) => l.id === listed)?.name ??
      (said(allOf[tab]));
  return (
    <Sidebar
      groups={links()}
      tab={tab}
      active={active}
      art={art()}
      onSelect={(key) => {
        if (lists.select(key)) return;
        const roulette = side().roulette;
        if (key === "Roulette") {
          if (roulette) openSection(tab, "Roulette");
          else if (roulette === null) {
            notify(
              bare() ? t("There are no titles here yet.") : t("You have started every title here."),
            );
          }
        } else {
          // A library lists its own titles, as Library lists the whole group's.
          const library = libs().find((l) => l.id === key);
          if (library) {
            openLibrary({
              group: library.kind === "audiobooks" ? "audiobooks" : group,
              library_id: library.id,
            });
          } else openSection(tab, key === "Browse" ? "" : key);
        }
      }}
    >
      {link != null
        ? <Library name={t("My list")} />
        : area === "Roulette"
        ? (rouletteReady() ? <Roulette tab={tab} draw={draw} genres={genres} shared /> : null)
        : area === "Coming up"
        ? <Upcoming />
        : area === "Collections"
        ? <CollectionsPage tab={tab} />
        : board
        ? <DashboardBody tab={tab} records={records} />
        : audio
        ? <AudiobookList libraries={libs()} />
        : <Library name={listName()} available={mainWidth()} />}
      {lists.dialog()}
    </Sidebar>
  );
}

const goHome = () => openSection("Home");
const emptyText = (tab: Domain, d: DashboardBrowse) =>
  d.empty === "no_grants" ? noLibrary(nouns[tab], goHome, t("Go to Home")) : noTitles(
    d.library_id ? t("{title} is empty", { title: d.title }) : nothingYet(nouns[tab]),
    goHome,
    t("Go to Home"),
  );

function summaryCells(s: DashboardBrowse["summary"]): Cell[] {
  return [
    { label: t("Books"), value: String(s.titles) },
    { label: t("In progress"), value: String(s.in_progress), color: ink.accent },
    { label: t("Saved"), value: String(s.saved) },
    { label: t("Audiobooks"), value: String(s.audiobooks) },
  ];
}

function DashboardBody(p: { tab: Domain; records: ReturnType<typeof useBrowseRecords> }) {
  const dash = () => p.records.model()?.page?.dashboard;
  const loaded = computed(() => !!dash());
  const empty = computed(() => dash()?.empty ?? null);
  const rows = rowsInTurn(() => dash()?.sections ?? []);
  // Movies and TV open straight on their rows; Books keeps its heading and summary.
  const books = p.tab === "Books";
  // Every title of the group or the chosen library, in the list's own order.
  const everything = () => {
    const d = dash()!;
    const spoken = d.summary.titles === 0 && d.summary.audiobooks > 0;
    const count = spoken ? d.summary.audiobooks : d.summary.titles;
    if (!count) return;
    const library_id = d.library_id ?? undefined;
    return {
      label: spoken
        ? plural(count, "All {n} audiobooks", "All {n} audiobooks")
        : plural(count, "All {n} title", "All {n} titles"),
      press: () => openLibrary({ group: spoken ? "audiobooks" : d.group, library_id }),
    };
  };
  const heading = () => (
    <>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 22, gap: 8 }}>
        <Text style={[type.mono, { color: ink.accent }]}>{capitals(t("Library · books"))}</Text>
        <View
          style={[row, {
            gap: 16,
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "flex-end",
          }]}
        >
          <Text style={compact() ? type.page : type.display}>{dash()!.title}</Text>
          {everything()
            ? (
              <Button
                small
                id="dashboard-library"
                label={everything()!.label}
                press={everything()!.press}
              />
            )
            : null}
        </View>
      </View>
      <View testID="dashboard-summary">
        <Ledger cells={summaryCells(dash()!.summary)} />
      </View>
    </>
  );
  return (
    // Native Shell loses the first change inside a component that is a branch at the
    // root of a fragment, so a view holds the branches.
    <View style={{ flex: 1 }}>
      {!loaded() ? <BrowseLoadState state={p.records} kind="rail" /> : empty()
        ? (
          <Page flush>
            <Empty
              {...emptyText(p.tab, dash()!)}
            />
          </Page>
        )
        : (
          <Page flush>
            {books ? heading() : null}
            <View testID="dashboard-rows" style={{ marginTop: books ? 6 : 0 }}>
              <Each of={rows()} key={(s) => s.id}>
                {(s, i) => {
                  const calendar = computed(() =>
                    p.tab === "TV" && i() === 0 && !dash()!.library_id
                  );
                  // One view for both: with two roots, Native Shell builds the second one
                  // anew for every row that joins below.
                  return (
                    <View>
                      <DashboardRow tab={p.tab} section={s()} records={p.records} />
                      {calendar() ? <ComingRail /> : null}
                    </View>
                  );
                }}
              </Each>
            </View>
          </Page>
        )}
    </View>
  );
}

function DashboardRow(
  p: { tab: Domain; section: DashboardSection; records: ReturnType<typeof useBrowseRecords> },
) {
  const collections = computed(() => p.section.layout === "collections");
  const more = () => {
    const destination = p.section.more;
    if (destination) follow(destination);
  };
  // The section's later pages, in the dashboard's group and library.
  const query = (): BrowseQuery | undefined => {
    const d = p.records.model()?.page?.dashboard;
    return d
      ? {
        view: "dashboard",
        group: d.group,
        library_id: d.library_id ?? undefined,
        section: p.section.id,
      }
      : undefined;
  };
  return (
    <>
      {collections()
        ? <CollectionRail tab={p.tab} section={p.section} records={p.records} query={query()} />
        : (
          <SectionRail
            section={p.section}
            items={p.records.model()?.homeItemsOn(p.section.shelf) ?? []}
            page={p.records.model()?.page}
            query={query()}
            more={p.section.more ? more : undefined}
            available={mainWidth()}
          />
        )}
    </>
  );
}

type Collection = DashboardBrowse["collections"][number];
/** A collection with its cover from the page that listed it. */
const withCover = (model: PageModel | undefined, c: Collection) => {
  const item = model?.homeItem(c.cover_item_id);
  return { ...c, art: item?.kind === "title" ? cover(item.title) : undefined };
};

/** Collections as cards with their cover poster; each opens the library filtered to it. */
function CollectionRail(
  p: {
    tab: Domain;
    section: DashboardSection;
    records: ReturnType<typeof useBrowseRecords>;
    query?: BrowseQuery;
  },
) {
  const pages = useSectionPages({
    query: () => p.query,
    head: () => {
      const model = p.records.model();
      return (model?.page?.dashboard?.collections ?? []).map((c) => withCover(model, c));
    },
    page: () => p.records.model()?.page,
    total: () => p.section.total,
    pick: (model) => (model.page?.collections ?? []).map((c) => withCover(model, c)),
    key: (c) => c.id,
    place: untracked(current),
  });
  const tile = () => cardWidth(mainWidth());
  return (
    <Rail
      id={p.section.id}
      title={p.section.title}
      note={number(p.section.total)}
      itemWidth={tile()}
      items={pages.rows()}
      keyOf={(c) => c.id}
      onEnd={pages.more}
      more={() => openSection(p.tab, "Collections")}
      extra={
        <SeeAll
          id="see-all-collections"
          label={t("collections")}
          press={() => openSection(p.tab, "Collections")}
        />
      }
      end={pages.done() ? undefined : (
        <TileSkeleton
          testID={p.section.id + "-loading"}
          width={tile()}
          height={tile() * 1.5}
          label={t("Loading more collections")}
        />
      )}
      cell={(c) => <CollectionCard item={c} />}
    />
  );
}

function CollectionCard(p: { item: ReturnType<typeof withCover> }) {
  return (
    <Card
      id={"collection-" + p.item.id}
      title={p.item.name}
      subtitle={plural(p.item.count, "{n} title", "{n} titles")}
      src={p.item.art}
      icon="folder"
      press={() => follow(p.item.more, p.item.name)}
    />
  );
}

function CollectionRow(p: { item: ReturnType<typeof withCover> }) {
  const titles = () => plural(p.item.count, "{n} title", "{n} titles");
  return (
    <Tap
      id={"collection-" + p.item.id}
      label={p.item.name + ", " + titles()}
      press={() => follow(p.item.more, p.item.name)}
      style={[row, {
        gap: 14,
        height: 72,
        paddingHorizontal: 12,
        ...rounding.button,
        borderBottomWidth: 1,
        borderColor: ink.rule,
        // Native Shell draws specks where a border of one side meets an eased corner.
        borderCurve: "circular",
      }]}
    >
      <View style={{ width: 38, height: 56 }}>
        <ArtView src={p.item.art} radius={6} fallbackIcon="folder" />
      </View>
      <Text style={[type.title, { flex: 1, fontSize: 15, numberOfLines: 1 }]}>{p.item.name}</Text>
      <Text style={type.meta}>{titles()}</Text>
    </Tap>
  );
}

// A page starts with the sort "newest", so no order here has that name.
const collectionOrders = [
  { id: "title", label: later("Name"), sort: "title", order: "asc" },
  { id: "count", label: later("Most titles"), sort: "count", order: "desc" },
  { id: "added", label: later("Recently added"), sort: "added", order: "desc" },
  { id: "latest", label: later("Newest"), sort: "year", order: "desc" },
  { id: "oldest", label: later("Oldest"), sort: "year", order: "asc" },
] as const;

const collectionSortKey = "heya.collections.sort";
/** The order that was chosen last on this device. Undefined until it has been read. */
const collectionSort = signal<string | undefined>(undefined);

/** Every collection of Movies or TV, by name unless another order was chosen. */
function CollectionsPage(p: { tab: Domain }) {
  if (untracked(collectionSort) === undefined) {
    void Storage.getItem(collectionSortKey).catch(() => null)
      .then((saved) => {
        if (untracked(collectionSort) === undefined) collectionSort.set(saved ?? "title");
      });
  }
  const known = computed(() => collectionSort() !== undefined);
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {known() ? <CollectionsGrid tab={p.tab} /> : null}
    </View>
  );
}

function CollectionsGrid(p: { tab: Domain }) {
  const page = untracked(current);
  const chosen = signal(
    collectionOrders.some((o) => o.id === page.sort) ? page.sort : untracked(collectionSort),
  );
  const order = computed(() =>
    collectionOrders.find((o) => o.id === chosen()) ?? collectionOrders[0]
  );
  const state = useBrowseList({
    query: () => ({
      view: "dashboard",
      group: groups[p.tab],
      section: "collections",
      sort: order().sort,
      order: order().order,
      limit: 48,
    }),
    pick: (model) => (model.page?.collections ?? []).map((c) => withCover(model, c)),
    key: (c) => c.id,
    place: page,
  });
  const settings = useLibrarySettings(page, collectionsLook());
  const grid = computed(() =>
    posterGeometry(mainWidth() - inset() * 2, settings.look().size, compactGrid())
  );
  const posters = computed(() => settings.look().mode === "posters");
  const total = () => state.first()?.page?.total;
  const tv = p.tab === "TV";
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View
        style={[row, {
          paddingHorizontal: inset(),
          paddingTop: 26,
          gap: 12,
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "flex-end",
        }]}
      >
        <View style={{ gap: 6 }}>
          <Text role="header" style={type.page}>{t("Collections")}</Text>
          <Text style={type.mono}>
            {total() == null ? "" : capitals(plural(total()!, "{n} collection", "{n} collections"))}
          </Text>
        </View>
        <View style={[row, { gap: 8 }]}>
          <SearchSort
            options={collectionOrders.map(({ id, label }) => ({ id, label: said(label) }))}
            selected={order().id}
            choose={(id) => {
              page.sort = id;
              page.offsets.collections = 0;
              chosen.set(id);
              collectionSort.set(id);
              void Storage.setItem(collectionSortKey, id).catch(() => {});
            }}
          />
          <DisplayTools
            simple
            look={settings.look}
            setLook={settings.setLook}
            narrow={mainWidth() < 560}
          />
        </View>
      </View>
      {!state.ready()
        ? (
          <BrowseLoadState
            state={state}
            kind="grid"
            columns={grid().columns}
            tileWidth={grid().tileWidth}
          />
        )
        : state.filled()
        ? (
          <List
            testID="collections"
            each={state.rows()}
            keyExtractor={(c) => c.id}
            numColumns={posters() ? grid().columns : 1}
            estimatedItemSize={posters() ? grid().rowHeight : 72}
            style={{ flex: 1, minHeight: 0, maskImage: softEnds(false) }}
            contentStyle={{
              paddingHorizontal: inset(),
              paddingTop: 22,
              paddingBottom: 46,
              columnGap: posters() ? grid().gap : 0,
              rowGap: posters() ? 26 : 0,
            }}
            contentOffset={{ y: page.offsets.collections ?? 0 }}
            onScroll={(e) => {
              page.offsets.collections = e.offset.y;
            }}
            onLoadMore={state.loadMore}
            footer={<ListEnd state={state} />}
          >
            {(c) => (
              <View>
                {posters() ? <CollectionCard item={c()} /> : <CollectionRow item={c()} />}
              </View>
            )}
          </List>
        )
        : (
          <Empty
            title={tv ? t("No TV collections yet") : t("No collections yet")}
            text={tv
              ? t(
                "None of your shows belong to a collection. To group shows yourself, make a list.",
              )
              : t("Movies that belong to a series, such as a trilogy, appear here together.")}
            action={tv ? t("Go to lists") : t("Browse movies")}
            press={() => tv ? openList(":overview") : openSection("Movies")}
          />
        )}
    </View>
  );
}

/** The audiobooks of the group, or of one library, in the order a See all chose. */
function AudiobookList(p: { libraries: ServerLibrary[] }) {
  const page = untracked(current);
  const library = page.browse?.library_id ??
    (page.area.startsWith("library:") ? page.area.slice(8) : undefined);
  const order = page.library;
  const booksPage = useBrowseList({
    query: () => ({
      view: "library",
      group: "audiobooks",
      library_id: library,
      sort: order?.sort ?? page.browse?.sort,
      order: order ? (order.descending ? "desc" : "asc") : undefined,
      limit: 60,
    }),
    pick: (model) => model.spoken,
    key: (book) => book.id,
    place: page,
  });
  const columns = () => (compact() ? 2 : Math.max(3, Math.round(mainWidth() / 205)));
  const tile = () => tileWidth(mainWidth() - inset() * 2, columns());
  const total = () => booksPage.first()?.page?.total;
  // The server's count until the last page; then the rows it sent.
  const bookCount =
    () => (booksPage.done() ? booksPage.rows().length : total() ?? booksPage.rows().length);
  const title = () => p.libraries.find((l) => l.id === library)?.name ?? t("Audiobooks");
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
        <Text style={type.page}>{title()}</Text>
        <Text style={type.mono}>
          {capitals(plural(bookCount(), "{n} audiobook", "{n} audiobooks"))}
        </Text>
      </View>
      {!booksPage.ready()
        ? (
          <BrowseLoadState
            state={booksPage}
            kind="grid"
            columns={columns()}
            tileWidth={tile()}
            square
          />
        )
        : booksPage.filled()
        ? (
          <List
            testID="audiobooks"
            each={booksPage.rows()}
            keyExtractor={(book) => book.id}
            numColumns={columns()}
            estimatedItemSize={tile() + 52}
            style={{ flex: 1, minHeight: 0, maskImage: softEnds(false) }}
            contentStyle={{
              paddingHorizontal: inset(),
              paddingTop: 22,
              paddingBottom: 46,
              columnGap: gap(),
              rowGap: 26,
            }}
            contentOffset={{ y: page.offsets.audiobooks ?? 0 }}
            onScroll={(e) => {
              page.offsets.audiobooks = e.offset.y;
            }}
            onLoadMore={booksPage.loadMore}
            footer={<ListEnd state={booksPage} />}
          >
            {(book) => <AudiobookCard book={book()} prefix="audiobook" />}
          </List>
        )
        : (
          <Empty
            title={t("No audiobooks yet")}
            text={t("Add an audiobook library on the server, or ask the server owner for access.")}
            action={t("Browse books")}
            press={() => openSection("Books")}
          />
        )}
    </View>
  );
}
