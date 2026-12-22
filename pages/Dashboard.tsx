import { computed, List, signal, Text, untracked, View } from "nsh";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import { Page, Rail } from "../components/Layout";
import { Card, ResumeCard, TitleCard } from "../components/Cards";
import { ListEnd, SeeAll } from "../components/BrowseControls";
import { BrowseLoadState } from "../components/BrowseLoadState";
import { BookCover } from "../components/BookCover";
import { Button, Empty, Progress, Tap } from "../components/Controls";
import { type Domain, selectTitles } from "../fixtures/libraries";
import type { Art, Title } from "../model";
import { type Cell, Ledger, Section } from "../components/Details";
import { cover, landscape } from "../library";
import { fixtures, sessionVersion } from "../api/client";
import { notify } from "../components/Toast";
import {
  audiobooks,
  browse,
  type BrowseQuery,
  type DashboardBrowse,
  type DashboardDestination,
  type DashboardSection,
  libraries,
  type PageModel,
  shared,
} from "../api/catalog";
import { useSectionPages } from "../api/sectionPages";
import { loadFacets } from "../api/facets";
import { facetsOf } from "../api/libraryQuery";
import { TileSkeleton } from "../components/LibraryViews";
import type { Library as ServerLibrary } from "../api/types";
import { useBrowseList, useBrowseRecords } from "../api/browseList";
import { continueReading, current, openLibrary, openSection, readBook, unfinished } from "../store";
import {
  cardWidth,
  compact,
  gap,
  ink,
  inset,
  mainWidth,
  radius,
  row,
  tileWidth,
  type,
} from "../theme";
import { Library } from "./Library";
import { Roulette, type RouletteFilters, sampleMatches } from "./Roulette";
import { AudiobookCard } from "./Podcasts";
import { SectionRail } from "./Sections";
import { ComingRail, Upcoming } from "./Upcoming";

export function Dashboard(p: { name: Domain }) {
  return untracked(fixtures)
    ? <SampleDashboard name={p.name} />
    : <ServerDashboard name={p.name} />;
}

const groups: Record<Domain, string> = { Movies: "movies", TV: "tv", Books: "books" };
const kinds: Record<string, string[]> = {
  movies: ["movies"],
  tv: ["tv", "anime"],
  books: ["books", "audiobooks"],
};
const nouns: Record<Domain, string> = { Movies: "movies", TV: "TV shows", Books: "books" };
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
  { version: number; libraries: ServerLibrary[]; roulette?: RouletteQuery }
>();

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
  const area = page.area;
  const chosen = area.startsWith("dashboard:") ? area.slice(10) : undefined;
  const board = !area || chosen != null;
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
    if (!m || !d) return known ?? { libraries: granted(), roulette: undefined };
    const fresh = { version: untracked(sessionVersion), libraries: m.libs, roulette: d.roulette };
    sidebars.set(group, fresh);
    return fresh;
  });
  const libs = () => side().libraries;
  const titled = () => libs().filter((l) => l.kind !== "audiobooks");
  const spoken = () => libs().filter((l) => l.kind === "audiobooks");
  const count = (list: ServerLibrary[]) => list.reduce((n, l) => n + l.roots, 0);
  const active = !area ? "Browse" : (chosen ?? listed ?? area);
  const links = computed(() => {
    const list: SideGroup[] = [
      {
        links: [
          { name: "Browse", icon: "home" },
          ...(tab === "TV" ? [{ name: "Coming up", icon: "calendar" } as const] : []),
          {
            name: "Roulette",
            icon: "shuffle",
            disabled: !side().roulette,
            note: side().roulette === null ? "Every title is started" : undefined,
          },
          ...(titled().length
            ? [{ name: "Library", icon: "grid", count: count(titled()) } as const]
            : []),
          ...(spoken().length
            ? [{ name: "Audiobooks", icon: "headphones", count: count(spoken()) } as const]
            : []),
        ],
      },
      {
        heading: "Libraries",
        links: libs().map((l) => ({
          name: l.name,
          key: l.id,
          id: "side-" + l.id,
          count: l.roots,
          icon: icons[l.kind] ?? icons[group],
        })),
      },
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
      (tab === "TV" ? "All TV shows" : "All " + tab.toLowerCase());
  return (
    <Sidebar
      groups={links()}
      tab={tab}
      active={active}
      art={art()}
      onSelect={(key) => {
        const roulette = side().roulette;
        if (key === "Roulette") {
          if (roulette) openSection(tab, "Roulette");
          else if (roulette === null) notify("You have started every title here.");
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
      {area === "Roulette"
        ? (rouletteReady() ? <Roulette tab={tab} draw={draw} genres={genres} shared /> : null)
        : area === "Coming up"
        ? <Upcoming />
        : board
        ? <DashboardBody tab={tab} records={records} />
        : audio
        ? <AudiobookList libraries={libs()} />
        : <Library name={listName()} available={mainWidth()} />}
    </Sidebar>
  );
}

const emptyText = (tab: Domain, d: DashboardBrowse) =>
  d.empty === "no_grants"
    ? {
      title: "No " + nouns[tab] + " shared with you",
      text: "Ask the server owner for access to a " + (tab === "TV" ? "TV" : tab.toLowerCase()) +
        " library.",
    }
    : {
      title: d.library_id ? d.title + " is empty" : "No " + nouns[tab] + " yet",
      text: "Titles appear here once the library is scanned.",
    };

function summaryCells(s: DashboardBrowse["summary"]): Cell[] {
  return [
    { label: "Books", value: String(s.titles) },
    { label: "In progress", value: String(s.in_progress), color: ink.accent },
    { label: "Saved", value: String(s.saved) },
    { label: "Audiobooks", value: String(s.audiobooks) },
  ];
}

function DashboardBody(p: { tab: Domain; records: ReturnType<typeof useBrowseRecords> }) {
  const dash = () => p.records.model()?.page?.dashboard;
  const loaded = computed(() => !!dash());
  const empty = computed(() => dash()?.empty ?? null);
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
      label: "All " + count + " " + (spoken ? "audiobooks" : count === 1 ? "title" : "titles"),
      press: () => openLibrary({ group: spoken ? "audiobooks" : d.group, library_id }),
    };
  };
  const heading = () => (
    <>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 22, gap: 8 }}>
        <Text style={[type.mono, { color: ink.accent }]}>LIBRARY · BOOKS</Text>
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
    <>
      {!loaded() ? <BrowseLoadState state={p.records} kind="rail" /> : empty()
        ? (
          <Page flush>
            <Empty
              {...emptyText(p.tab, dash()!)}
              action={empty() === "no_grants" ? "Go to Home" : "Open Settings"}
              press={() => openSection(empty() === "no_grants" ? "Home" : "Settings")}
            />
          </Page>
        )
        : (
          <Page flush>
            {books ? heading() : <View style={{ height: 18 }} />}
            <View testID="dashboard-rows" style={{ marginTop: 6 }}>
              <Each of={dash()!.sections} key={(s) => s.id}>
                {(s, i) => (
                  <>
                    <DashboardRow section={s()} records={p.records} />
                    {p.tab === "TV" && i() === 0 && !dash()!.library_id ? <ComingRail /> : null}
                  </>
                )}
              </Each>
            </View>
          </Page>
        )}
    </>
  );
}

function DashboardRow(
  p: { section: DashboardSection; records: ReturnType<typeof useBrowseRecords> },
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
        ? <CollectionRail section={p.section} records={p.records} query={query()} />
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
      note={String(p.section.total)}
      itemWidth={tile()}
      items={pages.rows()}
      keyOf={(c) => c.id}
      onEnd={pages.more}
      end={pages.done() ? undefined : (
        <TileSkeleton
          testID={p.section.id + "-loading"}
          width={tile()}
          height={tile() * 1.5}
          label="Loading more collections"
        />
      )}
      cell={(c) => (
        <Card
          id={"collection-" + c.id}
          title={c.name}
          subtitle={c.count + (c.count === 1 ? " title" : " titles")}
          src={c.art}
          icon="bookmark"
          press={() => follow(c.more, c.name)}
        />
      )}
    />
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
    () => (booksPage.done() ? booksPage.rows().length : (total() ?? booksPage.rows().length));
  const title = () => p.libraries.find((l) => l.id === library)?.name ?? "Audiobooks";
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
        <Text style={type.page}>{title()}</Text>
        <Text style={type.mono}>
          {bookCount() + (bookCount() === 1 ? " AUDIOBOOK" : " AUDIOBOOKS")}
        </Text>
      </View>
      {!booksPage.first()
        ? (
          <BrowseLoadState
            state={booksPage}
            kind="grid"
            columns={columns()}
            tileWidth={tile()}
            square
          />
        )
        : booksPage.rows().length
        ? (
          <List
            testID="audiobooks"
            each={booksPage.rows()}
            keyExtractor={(book) => book.id}
            numColumns={columns()}
            estimatedItemSize={tile() + 52}
            style={{ flex: 1, minHeight: 0 }}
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
            title="No audiobooks yet"
            text="Add an audiobook library on the server, or ask the server owner for access."
            action="Browse books"
            press={() => openSection("Books")}
          />
        )}
    </View>
  );
}

// The sample dashboards below run over the fixture titles.

// An empty shelf shows nothing, not a heading over no titles.
function Shelf(p: { items: Title[]; name: string; id: string; more?: () => void; note?: string }) {
  return (
    <>
      {p.items.length
        ? (
          <Rail
            title={p.name}
            note={p.note ?? p.items.length + (p.items.length === 1 ? " title" : " titles")}
            id={p.id}
            more={p.more}
            extra={p.more
              ? <SeeAll id={"see-all-" + p.id} label={p.name} press={p.more} />
              : undefined}
            itemWidth={cardWidth(mainWidth())}
            items={p.items}
            keyOf={(t) => t.id}
            cell={(t) => <TitleCard prefix={p.id} item={t} />}
          />
        )
        : null}
    </>
  );
}
function GroupList(
  p: { tab: Domain; active: string; sets: Record<string, string[]>; all: Title[] },
) {
  const entries = Object.entries(p.sets);
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 29, gap: 6 }}>
        <Text style={type.page}>{p.active}</Text>
        <Text style={type.mono}>{entries.length + " " + p.active.toUpperCase()}</Text>
      </View>
      {entries.length
        ? (
          <Each of={entries}>
            {(pair) => (
              <Shelf
                id={"group-" + pair()[0]}
                name={pair()[0]}
                items={selectTitles(p.all, pair()[1])}
                more={() => openSection(p.tab, pair()[0])}
              />
            )}
          </Each>
        )
        : (
          <Empty
            title={"No " + p.active.toLowerCase() + " yet"}
            text={"Titles grouped into " + p.active.toLowerCase() + " appear here."}
            action={"Browse " + p.tab.toLowerCase()}
            press={() => openSection(p.tab)}
          />
        )}
    </Page>
  );
}
// The sample Books ledger: its size, what is being read, authors, pages and span.
function summary(all: Title[], reading: number): Cell[] {
  const years = all.map((t) => ("year" in t ? t.year : 0)).filter(Boolean);
  const span = years.length
    ? [{ label: "Span", value: Math.min(...years) + "–" + Math.max(...years) }]
    : [];
  const authors = new Set(all.map((t) => (t.kind === "book" ? t.author : "")).filter(Boolean)).size;
  const pages = all.reduce((n, t) => n + (t.kind === "book" ? t.pages : 0), 0);
  return [
    { label: "Books", value: String(all.length) },
    { label: "Reading", value: String(reading), color: ink.accent },
    ...(authors ? [{ label: "Authors", value: String(authors) }] : []),
    ...(pages ? [{ label: "Pages", value: String(pages) }] : []),
    ...span,
  ];
}

function SampleDashboard(p: { name: Domain }) {
  const page = untracked(current);
  const tab = p.name;
  const data = computed(() => libraries()[tab]);
  const active = page.area || "Browse";
  const all = computed((): Title[] => data().titles);
  const sets = computed((): Record<string, string[]> => ({
    ...data().libraries,
    ...data().collections,
    ...data().playlists,
  }));
  const items = computed(
    () => (active === "Library" ? all() : selectTitles(all(), sets()[active] ?? [])),
  );
  const spoken = computed(() => (tab === "Books" ? audiobooks() : []));
  // The samples' own Continue entries on this shelf.
  const reading = computed(() =>
    continueReading().filter((r) => all().some((t) => t.id === r.book.id))
  );
  const groups = computed(() => {
    const list: SideGroup[] = [
      {
        links: [
          { name: "Browse", icon: "home" },
          ...(all().length ? [{ name: "Roulette", icon: "shuffle" } as const] : []),
          { name: "Library", icon: "grid", count: all().length },
          ...(Object.keys(data().collections).length
            ? [{ name: "Collections", icon: "bookmark" } as const]
            : []),
          ...(Object.keys(data().playlists).length
            ? [{ name: "Playlists", icon: "queue" } as const]
            : []),
        ],
      },
      {
        heading: "Libraries",
        links: Object.entries(data().libraries).map(([name, ids]) => ({
          name,
          count: ids.length,
          icon: name === "Anime"
            ? "anime"
            : tab === "Movies"
            ? "movie"
            : tab === "Books"
            ? "book"
            : "tv",
        })),
      },
      {
        heading: "Playlists",
        links: Object.entries(data().playlists).map(([name, ids]) => {
          const first = selectTitles(all(), ids)[0];
          return { name, cover: first && cover(first), note: ids.length + " titles" };
        }),
      },
    ];
    // A group without links would leave an empty heading.
    return list.filter((g) => g.links.length);
  });
  const resume = computed(() =>
    unfinished().filter((item) => all().some((t) => t.id === item.video?.id))
  );
  // Roulette draws from the samples nobody has started.
  const sampleDraw = async (f: RouletteFilters, count: number) => {
    const pool = all().filter((t) =>
      !unfinished().some((u) => u.video?.id === t.id) && sampleMatches(t, f)
    );
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
  };
  const sampleGenres = () =>
    facetsOf(all(), "genre").sort((a, b) => b.count - a.count).map((v) => v.label);
  const art = () => {
    const first = items()[0] ?? all()[0];
    return first ? landscape(first) : undefined;
  };
  const wide = () =>
    compact()
      ? Math.min(295, mainWidth() * 0.74)
      : tileWidth(mainWidth() - inset() * 2, mainWidth() > 950 ? 3 : 2);
  const audioShelf = () => (
    <Rail
      title="Audiobooks"
      id="audiobooks"
      note={spoken().length + (spoken().length === 1 ? " audiobook" : " audiobooks")}
      more={() => openSection("Podcasts", "Audiobooks")}
      extra={
        <SeeAll
          id="see-all-audiobooks"
          label="audiobooks"
          press={() => openSection("Podcasts", "Audiobooks")}
        />
      }
      itemWidth={cardWidth(mainWidth(), true)}
      items={spoken()}
      keyOf={(b) => b.id}
      cell={(b) => <AudiobookCard book={b} prefix="audiobook" />}
    />
  );
  return (
    <Sidebar
      groups={groups()}
      tab={tab}
      active={active}
      art={art()}
      onSelect={(name) => openSection(tab, name === "Browse" ? "" : name)}
    >
      {active === "Roulette"
        ? <Roulette tab={tab} draw={sampleDraw} genres={sampleGenres} />
        : active === "Browse"
        ? (
          <Page flush>
            {tab === "Books"
              ? (
                <View
                  style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 22, gap: 8 }}
                >
                  <Text style={[type.mono, { color: ink.accent }]}>LIBRARY · BOOKS</Text>
                  <Text style={compact() ? type.page : type.display}>{tab}</Text>
                </View>
              )
              : <View style={{ height: 18 }} />}
            {all().length
              ? (tab === "Books" ? <Ledger cells={summary(all(), reading().length)} /> : null)
              : !spoken().length
              ? (
                <Empty
                  title={"No " + (tab === "TV" ? "TV shows" : tab.toLowerCase()) + " yet"}
                  text="Scan a library in Settings, or ask the server owner for access."
                  action="Open Settings"
                  press={() => openSection("Settings")}
                />
              )
              : null}
            {tab === "Books"
              ? (
                reading().length
                  ? (
                    <Rail
                      title="Continue reading"
                      id="reading"
                      note={reading().length + " in progress"}
                      itemWidth={wide()}
                      items={reading()}
                      keyOf={(r) => r.book.id}
                      cell={({ book, place }) => (
                        <Tap
                          id={"reading-" + book.id}
                          label={"Resume " + book.title + ", " + place.label}
                          press={() => readBook(book)}
                          style={[
                            row,
                            {
                              backgroundColor: ink.mutedGlass,
                              padding: 12,
                              gap: 14,
                              borderRadius: radius.card,
                            },
                          ]}
                        >
                          <View style={{ width: 70, height: 105 }}>
                            <BookCover
                              cover={book.cover}
                              title={book.title}
                              author={book.author}
                              radius={6}
                            />
                          </View>
                          <View style={{ flex: 1, gap: 11 }}>
                            <Text style={type.title}>{book.title}</Text>
                            <Text style={[type.meta, { numberOfLines: 1 }]}>{place.label}</Text>
                            <Progress fraction={place.fraction} />
                          </View>
                        </Tap>
                      )}
                    />
                  )
                  : null
              )
              : resume().length
              ? (
                <Rail
                  title="Continue watching"
                  id="watching"
                  note={resume().length + " in progress"}
                  itemWidth={wide()}
                  items={resume()}
                  keyOf={(v) => v.id}
                  cell={(v) => <ResumeCard item={v} />}
                />
              )
              : all().length
              ? (
                <View style={{ marginTop: compact() ? 14 : 20 }}>
                  <Section title="Continue watching" count={0}>
                    <View
                      testID="empty-watching"
                      style={[
                        row,
                        {
                          gap: 16,
                          padding: 16,
                          borderRadius: radius.card,
                          backgroundColor: ink.surface,
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                        },
                      ]}
                    >
                      <View style={{ flex: 1, minWidth: 200, gap: 4 }}>
                        <Text style={type.title}>Nothing in progress</Text>
                        <Text style={type.meta}>
                          {"Start " + (tab === "TV" ? "an episode" : "a movie") +
                            " to pick up where you left off."}
                        </Text>
                      </View>
                      <Button
                        small
                        label={"Browse all " + (tab === "TV" ? "TV shows" : "movies")}
                        press={() => openSection(tab, "Library")}
                      />
                    </View>
                  </Section>
                </View>
              )
              : null}
            <Shelf
              name="Suggested for you"
              note={selectTitles(all(), data().suggested).length + " picks · Ranked by your taste"}
              id="suggested"
              items={selectTitles(all(), data().suggested)}
            />
            <Shelf
              name="Recently added"
              note={all().length + " total"}
              id="recent"
              items={all().slice().reverse()}
              more={() => openSection(tab, "Library")}
            />
            {spoken().length ? audioShelf() : null}
            <Each of={Object.entries(data().libraries)}>
              {(library) => (
                <Shelf
                  id={"shelf-" + library()[0]}
                  name={library()[0]}
                  items={selectTitles(all(), library()[1])}
                  more={() => openSection(tab, library()[0])}
                />
              )}
            </Each>
          </Page>
        )
        : active === "Audiobooks"
        ? (
          <Page flush>
            {spoken().length
              ? (
                audioShelf()
              )
              : (
                <Empty
                  title="No audiobooks yet"
                  text="Add an audiobook library on the server, or ask the server owner for access."
                  action="Browse books"
                  press={() => openSection("Books")}
                />
              )}
          </Page>
        )
        : active === "Collections" || active === "Playlists"
        ? (
          <GroupList
            tab={tab}
            active={active}
            sets={active === "Collections" ? data().collections : data().playlists}
            all={all()}
          />
        )
        : (
          <Library
            name={active === "Library"
              ? (tab === "TV" ? "All TV shows" : "All " + tab.toLowerCase())
              : active}
            items={items()}
            available={mainWidth()}
            ordered={active in data().playlists}
          />
        )}
    </Sidebar>
  );
}
