import { cleanup, computed, List, type ListRef, signal, Storage, Text, untracked, View } from "nsh";
import { albums, artists, type PageModel } from "../../api/catalog";
import { pageSize, useBrowseWindow } from "../../api/browseWindow";
import { fixtures } from "../../api/client";
import {
  applyQuery,
  defaultQuery,
  foldLetters,
  type Letter,
  lettersOf,
} from "../../api/libraryQuery";
import { BrowseLoadState } from "../../components/BrowseLoadState";
import { PageEnd } from "../../components/BrowseControls";
import { LetterRail, railWidth } from "../../components/LetterRail";
import { TileSkeleton, useSlot } from "../../components/LibraryViews";
import { useEndKeys } from "../../components/listKeys";
import type { Album, Artist } from "../../model";
import { current, type Entry } from "../../store";
import { compact, gap, inset, mainWidth, row, tileWidth, type } from "../../theme";
import { AlbumCard, ArtistTile } from "../Music";
import { SearchSort } from "../SearchResults";

export type MusicShelfGroup = "music" | "albums";
type Release = { artist: Artist; album: Album };
export type ShelfItem = { artist: Artist; album?: Album };

export function musicShelf(
  model: PageModel,
  group: MusicShelfGroup,
  shelf = "results",
): ShelfItem[] {
  return group === "albums"
    ? model.albumsOn(shelf)
    : model.titlesOn(shelf).flatMap((t) => t.kind === "artist" ? [{ artist: t }] : []);
}

const albumOptions = [
  { id: "added", label: "Recently added" },
  { id: "year", label: "Year" },
  { id: "artist", label: "Artist" },
  { id: "title", label: "Title (A–Z)" },
];
const shelfOptions = [
  { id: "latest_releases", label: "Latest releases" },
  { id: "recently_played", label: "Recently played" },
  { id: "on_this_day", label: "On this day" },
  { id: "not_lately", label: "You haven't played in a while" },
  // The server words these with the month, artist, genre or label.
  { id: "most_played", label: "Most played" },
  { id: "more_by", label: "More by this artist" },
  { id: "more_in_genre", label: "More in this genre" },
  { id: "more_from_label", label: "More from this label" },
];
const defaultSort = "added";
const sortKey = "heya.music.albumSort";
let rememberedSort: string | undefined;
let savedSort: Promise<string> | undefined;
const entrySorts = new WeakMap<Entry, string>();

function useAlbumSort(page: Entry, initial?: string) {
  const picked = signal(entrySorts.get(page) ?? initial ?? rememberedSort);
  if (!untracked(picked)) {
    let alive = true;
    cleanup(() => (alive = false));
    savedSort ??= Storage.getItem(sortKey).catch(() => null).then((value) => {
      rememberedSort ??= albumOptions.find((option) => option.id === value)?.id ?? defaultSort;
      return rememberedSort;
    });
    void savedSort.then((value) => {
      if (alive && !untracked(picked)) picked.set(rememberedSort ?? value);
    });
  }
  return {
    picked,
    choose(id: string) {
      if (id === untracked(picked)) return false;
      picked.set(id);
      entrySorts.set(page, id);
      if (albumOptions.some((option) => option.id === id)) {
        rememberedSort = id;
        void Storage.setItem(sortKey, id).catch(() => {});
      }
      return true;
    },
  };
}

export function orderSampleAlbums(items: readonly Release[], sort: string) {
  const title = (a: Release, b: Release) => a.album.title.localeCompare(b.album.title);
  switch (sort) {
    case "year":
    case "latest_releases":
      return [...items].sort((a, b) => b.album.year - a.album.year || title(a, b));
    case "artist":
      return [...items].sort((a, b) => a.artist.title.localeCompare(b.artist.title) || title(a, b));
    case "title":
      return [...items].sort(title);
    default:
      return items;
  }
}

export function MusicShelf(p: { group: MusicShelfGroup; genre?: string }) {
  const page = untracked(current);
  const isAlbums = p.group === "albums";
  const initial = page.browse?.sort ?? (p.genre && isAlbums ? "year" : undefined);
  const albumSort = isAlbums ? useAlbumSort(page, initial ?? undefined) : undefined;
  const sort = () => isAlbums ? albumSort?.picked() : initial ?? "title";
  const sampleArtists = computed(() => {
    const selected = artists().filter((artist) => !p.genre || artist.genres.includes(p.genre));
    return applyQuery(selected, { ...defaultQuery(), sort: "title", descending: false })
      .filter((title): title is Artist => title.kind === "artist");
  });
  const local = computed<ShelfItem[]>(() => {
    if (!fixtures()) return [];
    if (!isAlbums) return sampleArtists().map((artist) => ({ artist }));
    return [...orderSampleAlbums(
      albums().filter(({ artist }) => !p.genre || artist.genres.includes(p.genre)),
      sort() ?? defaultSort,
    )];
  });
  const state = useBrowseWindow<ShelfItem>({
    query: () => {
      const selected = sort();
      if (!selected) return undefined;
      return {
        view: "library",
        group: p.group,
        library_id: page.browse?.library_id,
        genre: p.genre,
        sort: selected,
        order: !isAlbums && page.library && selected !== "plays"
          ? (page.library.descending ? "desc" : "asc")
          : undefined,
        limit: pageSize,
      };
    },
    pick: (model) => musicShelf(model, p.group),
    place: page,
  });
  const ready = computed(() => fixtures() || !!state.first());
  const letters = computed((): readonly Letter[] =>
    sort() !== "title" || isAlbums && fixtures()
      ? []
      : fixtures()
      ? lettersOf(sampleArtists())
      : foldLetters(state.first()?.letters ?? [])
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
  const columns = () => compact() ? 2 : Math.max(2, Math.round(available() / 190));
  const tile = () => Math.floor(tileWidth(available(), columns()));
  const height = () => tile() + (isAlbums ? 22 : 0);
  const total = () => fixtures() ? local().length : state.first()?.total;
  const none = computed(() => total() === 0);
  const label = isAlbums ? "Albums" : "Artists";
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

  const known = shelfOptions.find((option) => option.id === initial);
  const extra = known && { ...known, label: page.browse?.sort_label ?? known.label };
  const sortOptions = extra ? [...albumOptions, extra] : albumOptions;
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
                {total()!.toLocaleString("en-US")} {label.toLowerCase()}
              </Text>
            )
            : null}
        </View>
        {albumSort && albumSort.picked()
          ? (
            <SearchSort
              options={sortOptions}
              selected={albumSort.picked()!}
              choose={(id) => {
                if (!albumSort.choose(id)) return;
                page.offsets.shelf = 0;
                page.focus = undefined;
                list?.scrollToOffset({ offset: 0, animated: false });
              }}
            />
          )
          : null}
      </View>
      {ready()
        ? (
          <View
            style={[row, { flex: 1, minHeight: 0, alignItems: "stretch" }]}
          >
            {none()
              ? (
                <Text style={[type.body, { padding: inset() }]}>
                  No {label.toLowerCase()} to show.
                </Text>
              )
              : (
                <List
                  testID="shelf"
                  ref={(ref) => (list = ref)}
                  each={fixtures() ? local() : state.rows()}
                  keyExtractor={(_, index) => String(index)}
                  numColumns={columns()}
                  estimatedItemSize={height()}
                  style={{ flex: 1, minHeight: 0 }}
                  contentStyle={{
                    paddingHorizontal: inset(),
                    paddingTop: 10,
                    paddingBottom: 46,
                    columnGap: gap(),
                    rowGap: 26,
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
                              width={tile()}
                              height={tile()}
                              testID={"music-slot-" + index()}
                            />
                          )
                          : isAlbums
                          ? (
                            <AlbumCard
                              artist={slot.item().artist}
                              album={slot.item().album!}
                              credits
                            />
                          )
                          : <ArtistTile artist={slot.item().artist} />}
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
            columns={columns()}
            tileWidth={tile()}
            square
          />
        )}
    </View>
  );
}
