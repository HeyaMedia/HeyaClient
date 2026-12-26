// Every song of the library, or of one genre: a list as long as the library,
// which reads only the part it shows.
import { computed, List, type ListRef, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../../i18n";
import { useBrowseWindow } from "../../api/browseWindow";
import { type BrowseQuery, shuffledSongs, songPage, songQueue } from "../../api/catalog";
import { loadFacets } from "../../api/facets";
import { defaultQuery, foldLetters, type Letter, toParams } from "../../api/libraryQuery";
import { PageEnd, PageStatus } from "../../components/BrowseControls";
import { softEnds } from "../../components/Layout";
import { Block } from "../../components/BrowseLoadState";
import { ColumnsButton } from "../../components/Columns";
import { Button } from "../../components/Controls";
import { LetterRail, railWidth } from "../../components/LetterRail";
import { LibraryToolbar } from "../../components/LibraryToolbar";
import { TileSkeleton, useSlot } from "../../components/LibraryViews";
import { busy, playFrom } from "../../components/PlayFrom";
import { TrackRow, type TrackSortControls } from "../../components/Tracks";
import { TrackSelectionBar, useTrackSelection } from "../../components/TrackSelection";
import { useEndKeys } from "../../components/listKeys";
import type { Playable } from "../../library";
import { current, queueSourceForPage, start } from "../../store";
import { gap, inset, mainWidth, row, type } from "../../theme";
import { coverGrid, isFiltered, musicOptions, useMusicLibrary } from "./library";
import { PlaylistHeader } from "./PlaylistEdit";
import { isSongOrder, songOrders } from "./ServerTracks";
import { SongCard } from "./SongCard";

const rowHeight = 61;

/** `genre` is the genre whose page this is. */
export function LibrarySongs(p: { title: string; genre?: string }) {
  const page = untracked(current);
  let list: ListRef | undefined;
  const settings = useMusicLibrary("songs", p.genre, () => {
    page.offsets.songs = 0;
    picked.set(undefined);
    list?.scrollToOffset({ offset: 0, animated: false });
  });
  const chosen = () => settings.query() ?? defaultQuery();
  const query = (): BrowseQuery => ({
    view: "library",
    group: "songs",
    library_id: page.browse?.library_id,
    genre: p.genre,
    limit: 60,
    ...toParams(chosen()),
  });
  // The headings of the table and the menu above it choose the same order.
  const sort: TrackSortControls = {
    picked: () => {
      const { sort, descending } = chosen();
      return settings.query() && isSongOrder(sort)
        ? { key: sort, order: descending ? "desc" : "asc" }
        : undefined;
    },
    choose: (key) => {
      const now = untracked(chosen);
      const descending = key === now.sort ? !now.descending : songOrders[key] === "desc";
      settings.setQuery({ ...now, sort: key, descending });
    },
  };
  const state = useBrowseWindow<Playable>({
    query: () => settings.query() ? query() : undefined,
    pick: songPage,
    place: page,
  });
  const total = computed(() => state.first()?.total);
  const letters = computed((): readonly Letter[] =>
    chosen().sort === "title" ? foldLetters(state.first()?.letters ?? []) : []
  );
  const options = musicOptions(() => state.first()?.options, "songs", p.genre);
  const mode = computed(() => settings.look().mode);
  const covers = computed(() => mode() === "posters");
  const rail = computed(() => letters().length > 1);
  const grid = computed(() =>
    coverGrid(mainWidth() - inset() * 2 - (rail() ? railWidth : 0), settings.look().size)
  );
  const height = () => (covers() ? grid().height : rowHeight);
  const shown = signal(0);
  // A letter that was jumped to stays lit while its first song is on screen.
  const picked = signal<Letter | undefined>();
  const active = computed(() =>
    picked()?.letter ?? letters().findLast((letter) => letter.offset <= shown())?.letter
  );
  function jump(letter: Letter) {
    picked.set(letter);
    shown.set(letter.offset);
    state.jump(letter.offset);
    list?.scrollToIndex({ index: letter.offset, animated: false });
  }

  useEndKeys(() => state.rows().length, (index) => {
    picked.set(undefined);
    state.jump(index);
    list?.scrollToIndex({ index, animated: false });
  });

  const selection = useTrackSelection(() => state.rows().loaded(), {
    query,
    complete: () => !state.uncounted() && state.rows().loaded().length === state.rows().length,
    total: () => total() ?? undefined,
    place: (id) => untracked(state.rows).find((song) => song.id === id),
    loaded: (start, end) => {
      const songs = untracked(state.rows).slice(start, end);
      return songs.length === end - start ? songs : undefined;
    },
  });
  const source = () => queueSourceForPage(p.title);
  // The queue takes the loaded songs around this one. The last page among them
  // carries the place where the server goes on.
  const play = (index: number) => {
    const near = untracked(state.rows).around(index);
    if (near.rows[index - near.start]) {
      start(near.rows, index - near.start, true, { source: source() });
    } else {
      void playFrom("songs", () => songQueue({ ...untracked(query), offset: index }), source());
    }
  };
  // Shuffle by itself leaves out songs the listener dislikes, but knows no filter.
  const shuffled = () => {
    const now = untracked(query);
    return isFiltered(untracked(chosen))
      ? songQueue({
        ...now,
        sort: "random",
        order: "asc",
        seed: Math.floor(Math.random() * 2 ** 31),
        limit: 100,
      })
      : shuffledSongs({ view: "library", library_id: now.library_id, genre: p.genre });
  };
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View
        style={{ paddingHorizontal: inset(), paddingTop: 24, paddingBottom: 14, gap: 6 }}
      >
        <Text role="header" style={[type.page, { numberOfLines: 2 }]}>{p.title}</Text>
        {total() != null
          ? (
            <Text style={type.mono}>
              {capitals(plural(total()!, "{n} song", "{n} songs"))}
            </Text>
          )
          // The page below says that it loads; this line only keeps its height.
          : <Text style={type.mono}>{" "}</Text>}
        {state.filled()
          ? (
            <View style={[row, { gap: 10, marginTop: 8, flexWrap: "wrap" }]}>
              <Button
                primary
                small
                id="songs-play"
                icon="play"
                label={t("Play")}
                disabled={!!busy()}
                press={() => play(0)}
              />
              <Button
                small
                icon="shuffle"
                label={t("Shuffle")}
                disabled={!!busy()}
                press={() => void playFrom("shuffle", shuffled, source())}
              />
            </View>
          )
          : null}
      </View>
      <View style={{ paddingHorizontal: inset(), paddingBottom: 6 }}>
        <LibraryToolbar
          music
          query={chosen}
          setQuery={settings.setQuery}
          look={settings.look}
          setLook={settings.setLook}
          options={options}
          total={() => undefined}
          facets={(field, q, offset) =>
            loadFacets("songs", page.browse?.library_id ?? undefined, field, q, offset)}
          filterValues={(field, q, offset) =>
            loadFacets("songs", page.browse?.library_id ?? undefined, field, q, offset)}
        />
      </View>
      {/* The headings stay mounted while a new order loads, so they keep the focus. */}
      <View
        style={[row, { flex: 1, minHeight: 0, alignItems: "stretch" }]}
      >
        <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          {state.ready() && !covers()
            ? (
              <TrackSelectionBar
                selection={selection}
                inset={inset()}
                empty={!state.filled()}
                extra={mode() === "details" ? <ColumnsButton /> : undefined}
              />
            )
            : null}
          {mode() === "details" ? <PlaylistHeader own={false} sort={sort} /> : null}
          {!state.ready() ? <PageStatus state={state} /> : state.filled()
            ? (
              <List
                testID="songs"
                ref={(node) => (list = node)}
                each={state.rows()}
                keyExtractor={(_, index) => String(index)}
                numColumns={covers() ? grid().columns : 1}
                estimatedItemSize={height()}
                style={{ flex: 1, minHeight: 0, maskImage: softEnds(false) }}
                contentOffset={{ y: page.offsets.songs ?? 0 }}
                onScroll={(e) => {
                  page.offsets.songs = e.offset.y;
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
                contentStyle={{
                  paddingHorizontal: inset(),
                  paddingTop: covers() ? 10 : 0,
                  paddingBottom: 46,
                  columnGap: covers() ? gap() : 0,
                  rowGap: covers() ? 26 : 0,
                }}
              >
                {(item, index) => {
                  const slot = useSlot(item);
                  if (untracked(covers)) {
                    return (
                      <View style={{ height: height() }}>
                        {slot.loaded()
                          ? <SongCard song={slot.item()} play={() => play(index())} />
                          : (
                            <TileSkeleton
                              width={grid().tile}
                              height={grid().tile}
                              testID={"song-slot-" + index()}
                            />
                          )}
                      </View>
                    );
                  }
                  return (
                    <View style={{ minHeight: rowHeight, justifyContent: "center" }}>
                      {slot.loaded()
                        ? (
                          <TrackRow
                            number={index() + 1}
                            item={slot.item()}
                            showArt
                            columns={mode() === "details"}
                            selection={selection}
                            press={() => play(index())}
                          />
                        )
                        : (
                          <View
                            testID={"song-slot-" + index()}
                            style={[row, { gap: 12, paddingLeft: 43 }]}
                          >
                            <Block width={44} height={44} radius={6} />
                            <View style={{ gap: 8 }}>
                              <Block width={180} height={12} radius={5} raised />
                              <Block width={110} height={10} radius={5} />
                            </View>
                          </View>
                        )}
                    </View>
                  );
                }}
              </List>
            )
            : (
              <Text style={[type.body, { paddingHorizontal: inset(), paddingTop: 16 }]}>
                {isFiltered(settings.query())
                  ? t("No songs match this filter.")
                  : t("No songs here yet.")}
              </Text>
            )}
        </View>
        {rail() ? <LetterRail letters={letters()} active={active()} jump={jump} /> : null}
        <PageEnd state={state} />
      </View>
    </View>
  );
}
