// Every song of the library, or of one genre: a list as long as the library,
// which reads only the part it shows.
import { computed, List, type ListRef, signal, Text, untracked, View } from "nsh";
import { useBrowseWindow } from "../../api/browseWindow";
import { type BrowseQuery, shuffledSongs, songPage, songQueue } from "../../api/catalog";
import { foldLetters, type Letter } from "../../api/libraryQuery";
import { PageEnd, PageStatus } from "../../components/BrowseControls";
import { Block } from "../../components/BrowseLoadState";
import { ColumnsButton } from "../../components/Columns";
import { Button } from "../../components/Controls";
import { LetterRail } from "../../components/LetterRail";
import { useSlot } from "../../components/LibraryViews";
import { busy, playFrom } from "../../components/PlayFrom";
import { TrackRow } from "../../components/Tracks";
import { TrackSelectionBar, useTrackSelection } from "../../components/TrackSelection";
import { useEndKeys } from "../../components/listKeys";
import type { Playable } from "../../library";
import { current, queueSourceForPage, start } from "../../store";
import { ink, inset, row, type } from "../../theme";
import { PlaylistHeader, type SongListKind, useSongSort } from "../Music";

const rowHeight = 61;

export function LibrarySongs(p: { title: string; query: BrowseQuery; sortKind: SongListKind }) {
  const page = untracked(current);
  let list: ListRef | undefined;
  const sort = useSongSort(p.sortKind, () => {
    page.offsets.songs = 0;
    picked.set(undefined);
    list?.scrollToOffset({ offset: 0, animated: false });
  }, p.query.sort);
  const query = (): BrowseQuery => {
    const chosen = sort.picked();
    return chosen ? { ...p.query, sort: chosen.key, order: chosen.order } : p.query;
  };
  const state = useBrowseWindow<Playable>({
    query: () => sort.picked() ? query() : undefined,
    pick: songPage,
    place: page,
  });
  const total = computed(() => state.first()?.total);
  const letters = computed((): readonly Letter[] => {
    const chosen = sort.picked();
    return chosen?.key === "title" && chosen.order === "asc"
      ? foldLetters(state.first()?.letters ?? [])
      : [];
  });
  const rail = computed(() => letters().length > 1);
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
    complete: () => state.rows().loaded().length === state.rows().length,
    between: (from, to) => {
      const rows = state.rows();
      const at = untracked(shown);
      const near = rows.around(at).rows;
      const [a, b] = [from, to].map((id) => near.findIndex((song) => song.id === id));
      return a < 0 || b < 0 ? undefined : near.slice(Math.min(a, b), Math.max(a, b) + 1);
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
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View
        style={{ paddingHorizontal: inset(), paddingTop: 24, paddingBottom: 14, gap: 6 }}
      >
        <Text role="header" style={[type.page, { numberOfLines: 2 }]}>{p.title}</Text>
        {total() != null
          ? (
            <Text style={type.mono}>
              {total()!.toLocaleString("en-US")} {total() === 1 ? "TRACK" : "TRACKS"}
            </Text>
          )
          : state.problem()
          ? null
          : state.problem()
          ? null
          : (
            <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
              LOADING…
            </Text>
          )}
        {state.filled()
          ? (
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Button
                primary
                small
                id="songs-play"
                icon="play"
                label="Play"
                disabled={!!busy()}
                press={() => play(0)}
              />
              <Button
                small
                icon="shuffle"
                label="Shuffle"
                disabled={!!busy()}
                press={() => void playFrom("shuffle", () => shuffledSongs(p.query), source())}
              />
            </View>
          )
          : null}
      </View>
      {/* The headings stay mounted while a new order loads, so they keep the focus. */}
      <View
        style={[row, { flex: 1, minHeight: 0, alignItems: "stretch" }]}
      >
        <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          {state.ready()
            ? (
              <TrackSelectionBar
                selection={selection}
                inset={inset()}
                empty={!state.filled()}
                extra={<ColumnsButton />}
              />
            )
            : null}
          <PlaylistHeader own={false} sort={sort} />
          {!state.ready() ? <PageStatus state={state} /> : state.filled()
            ? (
              <List
                testID="songs"
                ref={(node) => (list = node)}
                each={state.rows()}
                keyExtractor={(_, index) => String(index)}
                estimatedItemSize={rowHeight}
                style={{ flex: 1, minHeight: 0 }}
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
                contentStyle={{ paddingHorizontal: inset(), paddingBottom: 46 }}
              >
                {(item, index) => {
                  const slot = useSlot(item);
                  return (
                    <View style={{ minHeight: rowHeight, justifyContent: "center" }}>
                      {slot.loaded()
                        ? (
                          <TrackRow
                            number={index() + 1}
                            item={slot.item()}
                            showArt
                            columns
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
                No songs here yet.
              </Text>
            )}
        </View>
        {rail() ? <LetterRail letters={letters()} active={active()} jump={jump} /> : null}
        <PageEnd state={state} />
      </View>
    </View>
  );
}
