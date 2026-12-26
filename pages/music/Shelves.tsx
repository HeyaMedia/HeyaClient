// Every artist or album of the library, of one genre, or of a shelf on Home.
import { batch, computed, List, type ListRef, signal, Text, untracked, View } from "nsh";
import { plural, said, t } from "../../i18n";
import { type PageModel } from "../../api/catalog";
import { pageSize, useBrowseWindow } from "../../api/browseWindow";
import {
  defaultQuery,
  foldLetters,
  type Letter,
  type SortField,
  sortLabels,
  toParams,
} from "../../api/libraryQuery";
import { loadFacets } from "../../api/facets";
import { DisplayTools, LibraryToolbar } from "../../components/LibraryToolbar";
import { softEnds } from "../../components/Layout";
import { BrowseLoadState } from "../../components/BrowseLoadState";
import { PageEnd } from "../../components/BrowseControls";
import { LetterRail, railWidth } from "../../components/LetterRail";
import { TileSkeleton, useSlot } from "../../components/LibraryViews";
import { useEndKeys } from "../../components/listKeys";
import type { Album, Artist } from "../../model";
import { current } from "../../store";
import { compact, gap, inset, mainWidth, row, type } from "../../theme";
import { AlbumCard, ArtistTile } from "./Cards";
import { SearchSort } from "../SearchResults";
import { coverGrid, isFiltered, musicOptions, sortedBy, useMusicLibrary } from "./library";
import { musicRowHeight } from "./Row";

export type MusicShelfGroup = "music" | "albums";
export type ShelfItem = { artist: Artist; album?: Album };

export function musicShelf(
  model: PageModel,
  group: MusicShelfGroup,
  shelf = "results",
): ShelfItem[] {
  return group === "albums"
    ? model.albumsOn(shelf)
    : model.titlesOn(shelf).flatMap((entry) => entry.kind === "artist" ? [{ artist: entry }] : []);
}

const shelfOptions = () => [
  { id: "latest_releases", label: t("Latest releases") },
  { id: "recently_played", label: t("Recently played") },
  { id: "on_this_day", label: t("On this day") },
  { id: "not_lately", label: t("You haven't played in a while") },
  // The server words these with the month, artist, genre or label.
  { id: "most_played", label: t("Most played") },
  { id: "more_by", label: t("More by this artist") },
  { id: "more_in_genre", label: t("More in this genre") },
  { id: "more_from_label", label: t("More from this label") },
];
export function MusicShelf(p: { group: MusicShelfGroup; genre?: string }) {
  const page = untracked(current);
  const isAlbums = p.group === "albums";
  const toTop = () => {
    page.offsets.shelf = 0;
    picked.set(undefined);
    list?.scrollToOffset({ offset: 0, animated: false });
  };
  const settings = useMusicLibrary(p.group, p.genre, toTop);
  // See all of a shelf on Home shows that shelf in its own order, until another is chosen.
  const known = shelfOptions().find((option) => option.id === page.browse?.sort);
  const shelf = signal(known && { ...known, label: page.browse?.sort_label ?? known.label });
  const state = useBrowseWindow<ShelfItem>({
    query: () => {
      const base = {
        view: "library",
        group: p.group,
        library_id: page.browse?.library_id,
        genre: p.genre,
        limit: pageSize,
      } as const;
      const order = shelf();
      if (order) return { ...base, sort: order.id };
      const query = settings.query();
      return query && { ...base, ...toParams(query) };
    },
    pick: (model) => musicShelf(model, p.group),
    place: page,
  });
  const query = () => settings.query() ?? defaultQuery();
  const options = musicOptions(() => state.first()?.options, p.group, p.genre);
  const shelfSorts = computed(() => [
    ...(shelf() ? [shelf()!] : []),
    ...(isAlbums ? (["added", "year", "artist", "title"] as const) : (["title", "added"] as const))
      .map((id) => ({ id, label: said(sortLabels[id]) })),
  ]);
  const choose = (id: string) => {
    if (id === untracked(shelf)?.id) return;
    // Back returns to the order chosen here.
    if (page.browse) page.browse = { ...page.browse, sort: undefined, sort_label: undefined };
    toTop();
    batch(() => {
      shelf.set(undefined);
      settings.setQuery(sortedBy(id as SortField));
    });
  };
  const ready = computed(() => !!state.first());
  const letters = computed((): readonly Letter[] =>
    shelf() || query().sort !== "title" ? [] : foldLetters(state.first()?.letters ?? [])
  );
  const shown = signal(0);
  // A jumped-to letter stays lit while its first item is on screen; a row
  // peeking in above it, or the end of the list, would otherwise win.
  const picked = signal<Letter | undefined>();
  const active = computed(() =>
    picked()?.letter ?? letters().findLast((letter) => letter.offset <= shown())?.letter
  );
  const rail = computed(() => letters().length > 0);
  const available = () => mainWidth() - inset() * 2 - (rail() ? railWidth : 0);
  const lines = computed(() => settings.look().mode !== "posters");
  const grid = computed(() => coverGrid(available(), settings.look().size));
  const height = () => (lines() ? musicRowHeight : grid().height);
  const total = () => state.first()?.total;
  const none = computed(() => total() === 0);
  const label = isAlbums ? t("Albums") : t("Artists");
  let list: ListRef | undefined;

  function jump(letter: Letter) {
    picked.set(letter);
    shown.set(letter.offset);
    state.jump(letter.offset);
    list?.scrollToIndex({ index: letter.offset, animated: false, viewOffset: 20 });
  }

  useEndKeys(() => state.rows().length, (index) => {
    picked.set(undefined);
    state.jump(index);
    list?.scrollToIndex({ index, animated: false, viewOffset: 20 });
  });

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View
        style={[row, {
          paddingHorizontal: inset(),
          paddingTop: 26,
          paddingBottom: 10,
          gap: 16,
          flexWrap: "wrap",
        }]}
      >
        <View style={{ flex: 1, minWidth: 140, gap: 6 }}>
          <Text role="header" style={type.page}>{p.genre ? p.genre + " · " + label : label}</Text>
          {total() != null
            ? (
              <Text style={type.mono}>
                {isAlbums
                  ? plural(total()!, "{n} album", "{n} albums")
                  : plural(total()!, "{n} artist", "{n} artists")}
              </Text>
            )
            : null}
        </View>
        {shelf()
          ? (
            <View style={[row, { gap: 5 }]}>
              <SearchSort options={shelfSorts()} selected={shelf()!.id} choose={choose} />
              <DisplayTools
                look={settings.look}
                setLook={settings.setLook}
                narrow={compact()}
                simple
                music
              />
            </View>
          )
          : null}
      </View>
      {shelf() ? null : (
        <View style={{ paddingHorizontal: inset(), paddingBottom: 6 }}>
          <LibraryToolbar
            music
            simple
            query={query}
            setQuery={settings.setQuery}
            look={settings.look}
            setLook={settings.setLook}
            options={options}
            total={() => undefined}
            facets={(field, q, offset) =>
              loadFacets(p.group, page.browse?.library_id ?? undefined, field, q, offset)}
            filterValues={(field, q, offset) =>
              loadFacets(p.group, page.browse?.library_id ?? undefined, field, q, offset)}
          />
        </View>
      )}
      {ready()
        ? (
          <View
            style={[row, { flex: 1, minHeight: 0, alignItems: "stretch" }]}
          >
            {none()
              ? (
                <Text style={[type.body, { padding: inset() }]}>
                  {!shelf() && isFiltered(settings.query())
                    ? (isAlbums
                      ? t("No albums match this filter.")
                      : t("No artists match this filter."))
                    : (isAlbums ? t("No albums to show.") : t("No artists to show."))}
                </Text>
              )
              : (
                <List
                  testID="shelf"
                  ref={(ref) => (list = ref)}
                  each={state.rows()}
                  keyExtractor={(_, index) => String(index)}
                  numColumns={lines() ? 1 : grid().columns}
                  estimatedItemSize={height()}
                  style={{ flex: 1, minHeight: 0, maskImage: softEnds(false) }}
                  contentStyle={{
                    paddingHorizontal: inset(),
                    paddingTop: 10,
                    paddingBottom: 46,
                    columnGap: lines() ? 0 : gap(),
                    rowGap: lines() ? 0 : 26,
                  }}
                  contentOffset={{ y: page.offsets.shelf ?? 0 }}
                  onScroll={(e) => {
                    page.offsets.shelf = e.offset.y;
                  }}
                  onViewableItemsChange={({ viewableItems }) => {
                    if (!viewableItems.length) return;
                    const indices = viewableItems.map((item) => item.index);
                    const jumped = untracked(picked);
                    if (jumped && !indices.includes(jumped.offset)) picked.set(undefined);
                    const top = Math.min(...indices);
                    shown.set(top);
                    state.show(top, Math.max(...indices));
                  }}
                  onLoadMore={state.loadMore}
                >
                  {(item, index) => {
                    const slot = useSlot(item);
                    return (
                      <View style={{ height: height() }}>
                        {!slot.loaded()
                          ? (
                            <TileSkeleton
                              width={lines() ? 44 : grid().tile}
                              height={lines() ? 44 : grid().tile}
                              testID={"music-slot-" + index()}
                            />
                          )
                          : isAlbums
                          ? (
                            <AlbumCard
                              artist={slot.item().artist}
                              album={slot.item().album!}
                              credits
                              line={lines()}
                            />
                          )
                          : (
                            <ArtistTile
                              artist={slot.item().artist}
                              played={!shelf() && query().sort === "plays"}
                              line={lines()}
                            />
                          )}
                      </View>
                    );
                  }}
                </List>
              )}
            {rail() ? <LetterRail letters={letters()} active={active()} jump={jump} /> : null}
            <PageEnd state={state} />
          </View>
        )
        : (
          <BrowseLoadState
            state={state}
            kind="grid"
            columns={grid().columns}
            tileWidth={grid().tile}
            square
          />
        )}
    </View>
  );
}
