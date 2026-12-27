// The list of songs of a playlist, a genre or the library, with its search and its order.
import { hoursOf } from "../../library";
import { cleanup, computed, effect, List, signal, Storage, Text, untracked, View } from "nsh";
import { capitals, number, t } from "../../i18n";
import { Rows, useBrowseList } from "../../api/browseList";
import {
  type BrowseQuery,
  gapsAt,
  type MissingSong,
  playlistPage,
  shuffledSongs,
} from "../../api/catalog";
import { mayChange, type Playlist, playlistSection } from "../../api/playlists";
import { autoArea, type AutoList, type SoundList } from "../../api/smart";
import { ListEnd, PageStatus } from "../../components/BrowseControls";
import { softEnds } from "../../components/Layout";
import { ColumnsButton } from "../../components/Columns";
import { Button, Second } from "../../components/Controls";
import { collectTracks } from "../../components/MusicTracks";
import { playFrom } from "../../components/PlayFrom";
import { pickedSongs, PlaylistArt } from "../../components/PlaylistArt";
import { Retry } from "../../components/Retry";
import type { Art } from "../../model";
import { TrackSelectionBar, useTrackSelection } from "../../components/TrackSelection";
import {
  MissingRow,
  TrackRow,
  type TrackSort,
  type TrackSortControls,
  type TrackSortKey,
} from "../../components/Tracks";
import {
  current,
  loved,
  lovedSection,
  openSection,
  queueSourceForPage,
  start,
  trackId,
} from "../../store";
import { inset, type } from "../../theme";
import { Notice } from "../admin/parts";
import { addedBy, playlistEditor, PlaylistHeader, PlaylistMenu, PlaylistRow } from "./PlaylistEdit";
import { heroArt, PlaylistHero, usePlaylistBackdrop } from "./PlaylistHero";
import { smartArea, startSmart } from "./Smart";
import { playlistRadio, shuffle } from "./play";
import { coversOf, trackCover } from "./shelf";

// The playlists could not be read: why, and Retry.
export function ProfileProblem(p: { problem: string; retry: () => void }) {
  return (
    <Notice
      id="music-profile-error"
      tone="poor"
      text={t("Could not load your playlists. {problem}", { problem: p.problem })}
      action={
        <Retry small id="music-profile-retry" icon="restart" label={t("Retry")} press={p.retry} />
      }
    />
  );
}

type SongListKind = "loved";

/** Where each heading starts. */
export const songOrders: Record<TrackSortKey, TrackSort["order"]> = {
  title: "asc",
  artist: "asc",
  album: "asc",
  year: "desc",
  duration: "asc",
  added: "desc",
};

export const isSongOrder = (key: unknown): key is TrackSortKey =>
  typeof key === "string" && Object.hasOwn(songOrders, key);

const songSorts = new Map<SongListKind, TrackSort>();

function useSongSort(
  kind: SongListKind,
  reset: () => void,
  initial?: string | null,
): TrackSortControls {
  const key = "heya.music.songSort." + kind;
  const fallback: TrackSort = isSongOrder(initial)
    ? { key: initial, order: songOrders[initial] }
    : { key: "title", order: "asc" };
  const picked = signal<TrackSort | undefined>(songSorts.get(kind));
  if (!untracked(picked)) {
    let alive = true;
    cleanup(() => {
      alive = false;
    });
    void Storage.getItem(key).catch(() => null).then((value) => {
      if (!alive || untracked(picked)) return;
      const [sort, order] = value?.split(":") ?? [];
      if (isSongOrder(sort) && (order === "asc" || order === "desc")) {
        songSorts.set(kind, { key: sort, order });
      }
      picked.set(songSorts.get(kind) ?? fallback);
    });
  }
  return {
    picked,
    choose(sort) {
      const current = untracked(picked) ?? fallback;
      const order = sort === current.key
        ? (current.order === "asc" ? "desc" : "asc")
        : songOrders[sort];
      const next = { key: sort, order } satisfies TrackSort;
      reset();
      songSorts.set(kind, next);
      picked.set(next);
      void Storage.setItem(key, sort + ":" + order).catch(() => {});
    },
  };
}

/** The entries of a playlist from elsewhere that have no song here, at their place. */
function MissingRows(p: { songs: () => MissingSong[] }) {
  return (
    <View>
      <Each of={p.songs()} key={(m) => String(m.position)}>
        {(m) => <MissingRow song={m()} />}
      </Each>
    </View>
  );
}

// A server page owns the sorted sequence, including the pages added on scroll.
export function ServerTracks(p: {
  title: string;
  query: BrowseQuery;
  size: number;
  list?: () => Playlist | undefined;
  loved?: boolean;
  /** Songs that rules pick. The server keeps their order and count. */
  auto?: AutoList | SoundList;
  sortKind?: SongListKind;
}) {
  const page = untracked(current);
  const sort = p.sortKind
    ? useSongSort(p.sortKind, () => {
      page.offsets.songs = 0;
    }, p.query.sort)
    : undefined;
  const typed = signal("");
  // The server searches a playlist, once the listener pauses.
  const words = signal("");
  const search = (text: string) => {
    typed.set(text);
    clearTimeout(waiting);
    waiting = setTimeout(() => words.set(untracked(typed).trim()), text ? 250 : 0);
  };
  let waiting: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(waiting));
  const query = (): BrowseQuery => {
    const picked = sort?.picked();
    const asked = words() ? { ...p.query, q: words() } : p.query;
    return picked ? { ...asked, sort: picked.key, order: picked.order } : asked;
  };
  const state = useBrowseList({
    query: () => !sort || sort.picked() ? query() : undefined,
    pick: playlistPage,
    key: (song) => song.id,
    place: page,
  });
  const ready = computed(() => !!state.first());
  const own = () => p.list?.();
  // A new copy of the playlist from the server keeps the same page and menu.
  const mine = computed(() => !!own());
  /** Somebody else can share a playlist only to listen. */
  const changes = computed(() => !!own() && mayChange(own()!));
  const shared = () => own()?.shared;
  /** Rules pick the songs, here and in the automatic lists. */
  const smart = computed(() => !!own()?.rules);
  const ruled = () => !!p.auto || smart();
  const section = p.loved ? lovedSection : playlistSection;
  // Until the section arrives, the rows show as the server sends them, with
  // no count; a failed read offers Retry.
  const profiled = !p.auto;
  const known = () => profiled && !smart() ? section.ready() : state.first()?.total != null;
  if (profiled && !untracked(section.ready)) void section.load();
  const members = computed(
    () => (known() && !ruled() ? (own()?.tracks ?? (p.loved ? loved() : undefined)) : undefined),
  );
  effect(() => {
    section.revision();
    const rules = own()?.rules;
    const now = rules ? JSON.stringify(rules) : members()?.join("\n");
    untracked(() => {
      if (now === undefined || section.busy()) return;
      const read = shownMembers.get(page);
      shownMembers.set(page, now);
      if (read !== undefined && read !== now) state.reload();
    });
  });
  const items = computed(() => {
    const rows = state.rows();
    const list = members();
    if (!list) return rows;
    const at = new Map(list.map((id, i) => [id, i]));
    let last = -1;
    for (let i = 0; i < rows.length; i++) {
      const n = at.get(trackId(rows.at(i)));
      if (n === undefined || (!sort && n < last)) {
        const shown = rows.slice().filter((song) => at.has(trackId(song)));
        if (!sort) shown.sort((a, b) => at.get(trackId(a))! - at.get(trackId(b))!);
        return new Rows(shown);
      }
      last = n;
    }
    return rows;
  });
  const edit = playlistEditor(own, () => items().slice());
  const selection = useTrackSelection(() => items().slice(), {
    query,
    complete: state.done,
    revision: () => members()?.join("\n") ?? "",
  });
  const artKey = () => (p.auto ? autoArea(p.auto) : own()?.id ?? "loved");
  // An automatic list takes its colors from its first page.
  const songIds = () =>
    ruled()
      ? state.first()?.tracksOn("results").map(trackId) ?? []
      : own()?.tracks ?? (p.loved ? loved() : []);
  const covers = computed(() => coversOf(songIds()));
  const chosen = computed(() => pickedSongs(artKey(), songIds()));
  const picked = computed(() => chosen().map(trackCover));
  // The first artist with a wide picture, kept while a search shows other songs.
  let seen: Art | undefined;
  const wide = computed(() =>
    seen ??= state.rows().slice(0, 12).find((song) => song.artist?.backdrop)?.artist?.backdrop
  );
  const y = usePlaylistBackdrop(
    wide,
    () => own()?.cover ?? picked()[0],
    page.offsets.songs ?? 0,
  );
  // The length of the whole playlist, kept while a search shows part of it.
  let whole: number | undefined;
  const runtime = computed(() => {
    const first = state.first();
    if (first && !words()) whole = first.page?.duration_ms ?? undefined;
    return whole;
  });
  let gone = 0;
  /** The entries without a song here, kept while a search shows part of the list. */
  const missing = computed(() => {
    const first = state.first();
    if (first && !words()) gone = first.page?.missing_count ?? 0;
    return gone;
  });
  let length: number | undefined;
  /** The songs in the whole list, kept while a search shows part of it. */
  const size = computed(() => {
    const first = state.first();
    if (ruled() && first && !words()) length = first.total ?? 0;
    return ruled() ? length ?? 0 : p.size;
  });
  const source = () => queueSourceForPage(p.title);
  // Found songs play as a list of their own: the page's cursor would go on with the search.
  const play = (index: number) => {
    const from = untracked(() => items().at(index))?.id;
    // The queue cannot continue a list of rules, so it takes all of its songs.
    if (untracked(ruled) && !untracked(state.done)) {
      return void playFrom(
        () => collectTracks(untracked(query)),
        (all) =>
          start(all, Math.max(0, all.findIndex((song) => song.id === from)), true, {
            source: source(),
          }),
      );
    }
    start(
      untracked(words) || untracked(ruled)
        ? items().slice().map((song) => ({ ...song }))
        : items().slice(),
      index,
      true,
      { source: source() },
    );
  };
  return (
    <List
      testID="songs"
      each={items()}
      keyExtractor={(song) => song.id}
      estimatedItemSize={62}
      style={{ flex: 1, maskImage: softEnds() }}
      contentOffset={{ y: page.offsets.songs ?? 0 }}
      scrollValue={y}
      onScroll={(e) => {
        page.offsets.songs = e.offset.y;
      }}
      onLoadMore={state.loadMore}
      contentStyle={{ paddingBottom: 30 }}
      header={
        <View>
          <PlaylistHero
            title={p.title}
            about={own()?.description}
            tone={[own()?.cover, ...covers().slice(0, 2)]}
            tags={own()?.tags}
            eyebrow={p.loved
              ? capitals(t("Loved songs"))
              : p.auto
              ? capitals(p.auto.text)
              : smart()
              ? capitals(t("Smart playlist"))
              : capitals(t("Playlist"))}
            art={
              <PlaylistArt
                id={artKey()}
                picture={own()?.cover}
                covers={picked()}
                collage={covers()}
                mark={p.loved ? "heart" : p.auto?.mark}
                size={heroArt()}
              />
            }
            facts={[
              { label: capitals(t("Songs")), value: known() ? number(size()) : "…" },
              ...(runtime() ? [{ label: capitals(t("Runtime")), value: hoursOf(runtime()!) }] : []),
              ...(missing()
                ? [{ label: capitals(t("Not in your library")), value: number(missing()) }]
                : []),
              ...(shared()
                ? [
                  shared()!.mine
                    ? { label: capitals(t("Shared with")), value: number(shared()!.people) }
                    : { label: capitals(t("Shared by")), value: shared()!.owner.name },
                ]
                : []),
              // Songs of libraries that this account cannot open.
              ...(shared()?.hidden
                ? [{ label: capitals(t("Hidden from you")), value: number(shared()!.hidden) }]
                : []),
            ]}
            query={typed()}
            search={search}
            actions={
              <>
                {size() || items().length
                  ? (
                    <>
                      <Button
                        primary
                        wide
                        icon="play"
                        label={t("Play")}
                        disabled={!items().length}
                        press={() => play(0)}
                      />
                      <Second
                        icon="shuffle"
                        label={t("Shuffle")}
                        press={() =>
                          ruled()
                            ? void playFrom(
                              () => collectTracks(p.query),
                              (all) => shuffle(all, source()),
                            )
                            : void playFrom(
                              () => shuffledSongs(p.query),
                              source(),
                            )}
                      />
                      <Second
                        id="playlist-radio"
                        icon="radio"
                        label={t("Radio")}
                        disabled={!songIds().length}
                        press={() =>
                          playlistRadio(songIds(), {
                            name: t("{title} radio", { title: p.title }),
                            open: source().open,
                          })}
                      />
                    </>
                  )
                  : null}
                {p.auto && "rules" in p.auto
                  ? (
                    <Second
                      id="use-rules"
                      icon="equalizer"
                      label={t("Make a smart playlist")}
                      press={() => startSmart((p.auto as SoundList).rules)}
                    />
                  )
                  : null}
                {smart() && changes()
                  ? (
                    <Second
                      id="edit-rules"
                      icon="equalizer"
                      label={t("Edit rules")}
                      press={() => openSection("Music", smartArea(own()!.id))}
                    />
                  )
                  : null}
                {mine() ? <PlaylistMenu list={() => own()!} /> : null}
              </>
            }
          />
          <TrackSelectionBar
            selection={selection}
            inset={inset()}
            empty={!items().length}
            extra={<ColumnsButton />}
          />
          <PlaylistHeader own={changes() && !smart()} sort={sort} />
        </View>
      }
      footer={
        <View style={{ paddingHorizontal: inset() }}>
          {!ready()
            ? <PageStatus state={state} />
            : !items().length && known() && !words() && missing()
            ? <MissingRows songs={() => state.first()?.page?.missing ?? []} />
            : !items().length && known()
            ? (
              <Text style={[type.body, { paddingTop: 16 }]}>
                {words()
                  ? t("No songs match this search.")
                  : p.auto && "rules" in p.auto
                  ? t("No songs have this sound now.")
                  : p.auto
                  ? t("Nothing here yet. This list fills itself as you listen.")
                  : smart()
                  ? t("No songs match these rules now.")
                  : p.loved
                  ? t("Songs that you love appear here. Press the heart beside a song.")
                  : t("This playlist has no songs on this server yet.")}
              </Text>
            )
            : <ListEnd state={state} />}
          {profiled && section.problem()
            ? (
              <ProfileProblem
                problem={section.problem()}
                retry={() => void section.load()}
              />
            )
            : null}
        </View>
      }
    >
      {(item, index) => (
        <View style={{ paddingHorizontal: inset() }}>
          {gapsAt(item())?.before.length
            ? <MissingRows songs={() => gapsAt(item())?.before ?? []} />
            : null}
          {changes() && !smart()
            ? (
              <PlaylistRow
                edit={edit}
                selection={selection}
                song={item()}
                index={index()}
                press={() => play(index())}
              />
            )
            : (
              <TrackRow
                number={index() + 1}
                item={item()}
                showArt
                columns
                reason={addedBy(own(), item())}
                selection={selection}
                press={() => play(index())}
              />
            )}
          {gapsAt(item())?.after.length
            ? <MissingRows songs={() => gapsAt(item())?.after ?? []} />
            : null}
        </View>
      )}
    </List>
  );
}

/** The members a playlist page last showed, so a return reads its rows again after an edit elsewhere. */
const shownMembers = new WeakMap<object, string>();
