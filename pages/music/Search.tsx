import {
  cleanup,
  computed,
  effect,
  type InputRef,
  List,
  type ListRef,
  Scroll,
  type ScrollRef,
  signal,
  Storage,
  Text,
  untracked,
  View,
} from "nsh";
import { Input } from "nsh/base";
import { useBrowseList } from "../../api/browseList";
import { albums, artists, songs } from "../../api/catalog";
import { fixtures, server, username } from "../../api/client";
import {
  type MusicHit,
  musicHits,
  type MusicPlaylistHit,
  type MusicSearchGroup,
} from "../../api/music";
import { ListEnd, PageStatus, SeeAll } from "../../components/BrowseControls";
import { ArtistActions, Card } from "../../components/Cards";
import { ArtView, Button, Circle, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Heading, Rail } from "../../components/Layout";
import { TrackRow } from "../../components/Tracks";
import type { Playable } from "../../library";
import {
  current,
  openAlbum,
  openSection,
  openTitle,
  pushView,
  queueSourceForPage,
  rememberFocus,
  start,
  trackId,
} from "../../store";
import { playlistArea, playlists } from "../../api/playlists";
import { cardWidth, gap, ink, inset, mainWidth, radius, row, tileWidth, type } from "../../theme";
import { AlbumCard, ArtistTile } from "./Cards";
import { GenreLinks } from "./Genres";

const groups = ["songs", "albums", "music", "playlists"] as const;
const labels = { songs: "Songs", albums: "Albums", music: "Artists", playlists: "Playlists" };
const singular = { songs: "Song", albums: "Album", music: "Artist", playlists: "Playlist" };
const previewSize = 6;
const searchDelay = 160;
const recentLimit = 8;

function useRecentMusicSearches() {
  const key = "heya.music.recentSearches" +
    (untracked(fixtures) ? "" : ":" + JSON.stringify([untracked(server), untracked(username)]));
  const recent = signal<string[]>([]);
  let changed = false;
  let alive = true;
  cleanup(() => {
    alive = false;
  });
  void Storage.getItem(key).catch(() => null).then((raw) => {
    if (!raw || changed || !alive) return;
    try {
      const entries: unknown = JSON.parse(raw);
      if (Array.isArray(entries)) {
        recent.set(
          entries.filter((value): value is string => typeof value === "string" && !!value.trim())
            .slice(0, recentLimit),
        );
      }
    } catch { /* An unreadable history starts empty. */ }
  });
  const save = (next: string[]) => {
    changed = true;
    recent.set(next);
    void Storage.setItem(key, JSON.stringify(next)).catch(() => {});
  };
  return {
    recent,
    remember(term: string) {
      const history = untracked(recent);
      if (history[0] === term) return;
      save(
        [term, ...history.filter((query) => query.toLowerCase() !== term.toLowerCase())].slice(
          0,
          recentLimit,
        ),
      );
    },
    clear: () => save([]),
  };
}

const searchKey = (text: string) =>
  text.normalize("NFKD").toLowerCase()
    .replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const searchName = (hit: MusicHit): string => {
  switch (hit.kind) {
    case "songs":
      return hit.song.title;
    case "albums":
      return hit.album.title;
    case "music":
      return hit.artist.title;
    case "playlists":
      return hit.playlist.name;
  }
};
const rank = (hit: MusicHit, term: string) => {
  const name = searchKey(searchName(hit));
  return name === term ? 0 : name.startsWith(term) ? 1 : name.includes(term) ? 2 : 3;
};

function sampleHits(
  group: MusicSearchGroup,
  term: string,
  lists: readonly MusicPlaylistHit[],
): MusicHit[] {
  const folded = searchKey(term);
  if (!folded) return [];
  const words = folded.split(/\s+/);
  const matches = (...parts: string[]) => {
    const text = searchKey(parts.join(" "));
    return words.every((word) => text.includes(word));
  };
  let hits: MusicHit[];
  switch (group) {
    case "songs":
      hits = songs().filter((song) =>
        matches(song.title, song.artist?.title ?? "", song.album?.title ?? "")
      )
        .map((song) => ({ kind: "songs", id: song.id, song }));
      break;
    case "albums":
      hits = albums().filter(({ artist, album }) => matches(artist.title, album.title))
        .map(({ artist, album }) => ({ kind: "albums", id: album.id, artist, album }));
      break;
    case "music":
      hits = artists().filter((artist) =>
        matches(artist.title) || artist.albums.some((a) => matches(a.title, artist.title))
      )
        .map((artist) => ({ kind: "music", id: artist.id, artist }));
      break;
    case "playlists":
      hits = lists.filter((list) => matches(list.name))
        .map((playlist) => ({ kind: "playlists", id: playlist.id, playlist }));
  }
  return hits.sort((a, b) =>
    rank(a, folded) - rank(b, folded) || searchName(a).localeCompare(searchName(b))
  );
}

function openHit(hit: MusicHit, play: (song: Playable) => void) {
  switch (hit.kind) {
    case "songs":
      play(hit.song);
      break;
    case "albums":
      openAlbum(hit.artist, hit.album);
      break;
    case "music":
      openTitle(hit.artist);
      break;
    case "playlists":
      openSection("Music", playlistArea(hit.playlist.id));
      break;
  }
}

function TopResult(p: { hit: MusicHit; play: (song: Playable) => void }) {
  const art = () => {
    const hit = p.hit;
    switch (hit.kind) {
      case "songs":
        return hit.song.image;
      case "albums":
        return hit.album.cover;
      case "music":
        return hit.artist.portrait;
      case "playlists":
        return hit.playlist.cover;
    }
  };
  const credit = () => {
    const hit = p.hit;
    return hit.kind === "songs"
      ? hit.song.artist?.title
      : hit.kind === "albums"
      ? hit.artist.title
      : undefined;
  };
  const press = () => {
    rememberFocus("music-top-result");
    openHit(p.hit, p.play);
  };
  const card = (
    <Tap
      id="music-top-result"
      label={(p.hit.kind === "songs" ? "Play " : "Open ") + searchName(p.hit)}
      press={press}
      hover={{ backgroundColor: ink.hover }}
      style={{
        minHeight: 206,
        padding: 18,
        gap: 14,
        backgroundColor: ink.surface,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <View style={[row, { justifyContent: "space-between" }]}>
        <View style={{ width: 98, height: 98 }}>
          <ArtView
            src={art()}
            radius={p.hit.kind === "music" ? radius.round : radius.art}
            fallbackIcon={p.hit.kind === "playlists" ? "queue" : "music"}
          />
        </View>
        <Icon name={p.hit.kind === "songs" ? "play" : "right"} color={ink.accent} size={21} />
      </View>
      <View style={{ gap: 5 }}>
        <Text style={[type.section, { color: ink.text, numberOfLines: 2 }]}>
          {searchName(p.hit)}
        </Text>
        <Text style={[type.meta, { color: ink.secondary, numberOfLines: 1 }]}>
          {singular[p.hit.kind]}
          {credit() ? " · " + credit() : ""}
        </Text>
      </View>
    </Tap>
  );
  // An artist keeps its menu here; a top song, album or playlist has its own just below.
  const artist = artistHit(p.hit);
  return artist ? <ArtistActions artist={artist} trigger={card} /> : card;
}

function Result(p: { hit: MusicHit; index: number; play: (song: Playable) => void }) {
  const hit = () => p.hit;
  return hit().kind === "songs"
    ? (
      <TrackRow
        item={songHit(hit())!}
        number={p.index + 1}
        showArt
        press={() => p.play(songHit(hit())!)}
      />
    )
    : hit().kind === "music"
    ? <ArtistTile artist={artistHit(hit())!} />
    : hit().kind === "albums"
    ? <AlbumCard artist={albumHit(hit())!.artist} album={albumHit(hit())!.album} credits />
    : (
      <Card
        id={"music-playlist-result-" + hit().id}
        title={searchName(hit())}
        subtitle={playlistHit(hit())!.smart ? "Smart playlist" : playlistHit(hit())!.count +
          (playlistHit(hit())!.count === 1 ? " song" : " songs")}
        src={playlistHit(hit())!.cover}
        shape="square"
        icon="queue"
        music={{
          id: hit().id,
          size: playlistHit(hit())!.smart ? undefined : playlistHit(hit())!.count,
          query: playlistHit(hit())!.smart ? { view: "smart", list: hit().id } : undefined,
          // The samples read their tracks locally, in playlist order; a server reads them by ID.
          sample: () => {
            const byId = new Map(songs().map((song) => [trackId(song), song]));
            return (playlists().find((item) => item.id === hit().id)?.tracks ?? [])
              .flatMap((id) => byId.get(id) ?? []);
          },
        }}
        press={() => openHit(hit(), p.play)}
      />
    );
}
const songHit = (hit: MusicHit) => hit.kind === "songs" ? hit.song : undefined;
const artistHit = (hit: MusicHit) => hit.kind === "music" ? hit.artist : undefined;
const albumHit = (hit: MusicHit) => hit.kind === "albums" ? hit : undefined;
const playlistHit = (hit: MusicHit) => hit.kind === "playlists" ? hit.playlist : undefined;

export function MusicSearch(p: { samplePlaylists: () => readonly MusicPlaylistHit[] }) {
  const page = untracked(current);
  const section = groups.find((group) => group === page.filter);
  const query = signal(page.query);
  const term = computed(() => query().trim());
  const tooLong = computed(() => new TextEncoder().encode(term()).length > 256);
  const settled = signal(untracked(term));
  const history = useRecentMusicSearches();
  let input: InputRef | undefined;
  let scroll: ScrollRef | undefined;
  let list: ListRef | undefined;
  effect(() => {
    const q = term();
    if (!q || tooLong()) return;
    const timer = setTimeout(() => settled.set(q), searchDelay);
    return () => clearTimeout(timer);
  });
  const results = useBrowseList<MusicHit>({
    query: () =>
      term() && !tooLong()
        ? {
          view: "search",
          group: section ?? "music_all",
          q: term(),
          sort: "title",
          limit: section ? 60 : previewSize,
          library_id: page.browse?.library_id,
        }
        : undefined,
    pick: (model) => (section ? [section] : groups).flatMap((group) => musicHits(model, group)),
    key: (hit) => hit.kind + "/" + hit.id,
    place: page,
    resetOnClear: true,
  });
  const ready = computed(() => fixtures() ? settled() === term() : !!results.first());
  const rows = computed(() =>
    fixtures()
      ? settled() === term() && !!term() && !tooLong()
        ? (section ? [section] : groups).flatMap((group) =>
          sampleHits(group, settled(), p.samplePlaylists())
        )
        : []
      : results.rows().slice()
  );
  const songsInResults = computed(() => rows().flatMap((hit) => songHit(hit) ?? []));
  const top = computed(() => {
    if (!rows().length) return undefined;
    const folded = searchKey(term());
    return rows().reduce((best, hit) => rank(hit, folded) < rank(best, folded) ? hit : best);
  });
  const topId = computed(() => top() ? top()!.kind + "/" + top()!.id : "");
  const shelf = (group: MusicSearchGroup) =>
    rows().filter((hit) => hit.kind === group).slice(0, previewSize);
  const amount = (group: MusicSearchGroup) =>
    fixtures()
      ? rows().filter((hit) => hit.kind === group).length
      : group === "playlists"
      ? results.first()?.page?.search?.playlists?.total ?? 0
      : results.first()?.page?.search?.sections.find((item) => item.id === group)?.total ?? 0;
  const play = (song: Playable) => {
    const queue = songsInResults();
    const index = queue.findIndex((item) => item.id === song.id);
    if (index >= 0) {
      start(queue, index, true, { source: queueSourceForPage(`Search for “${term()}”`) });
    }
  };
  effect(() => {
    const q = term();
    if (!q || !ready() || tooLong() || !searchKey(q)) return;
    const timer = setTimeout(() => history.remember(q), 320);
    return () => clearTimeout(timer);
  });

  function edit(value: string) {
    page.query = value;
    page.offsets.musicSearch = 0;
    query.set(value);
    scroll?.scrollTo({ y: 0, animated: false });
    list?.scrollToOffset({ offset: 0, animated: false });
  }
  function see(group: MusicSearchGroup) {
    history.remember(term());
    rememberFocus("music-search-more-" + group);
    pushView(page, { filter: group, query: query() }, "music-query", true);
  }
  function clear() {
    if (section) pushView(page, { filter: "", query: "" }, "music-query", true);
    else {
      edit("");
      input?.focus();
    }
  }
  const showResults = computed(() => !!term() && !tooLong());
  const hasResults = computed(() => rows().length > 0);
  const columns = () => section === "songs" ? 1 : Math.max(2, Math.floor(mainWidth() / 170));
  const columnsWidth = () => tileWidth(mainWidth() - inset() * 2, columns());
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 14, gap: 16 }}>
        <View style={[row, { gap: 14, flexWrap: "wrap" }]}>
          <Text role="header" style={[type.page, { flex: 1 }]}>
            {section ? labels[section] : "Search"}
          </Text>
          {section
            ? (
              <Button
                small
                quiet
                label="All results"
                press={() => pushView(page, { filter: "", query: query() }, "music-query", true)}
              />
            )
            : null}
        </View>
        <View
          style={[row, {
            gap: 12,
            paddingHorizontal: 14,
            minHeight: 52,
            borderRadius: radius.button,
            backgroundColor: ink.surface,
            borderWidth: 1,
            borderColor: ink.rule,
          }]}
          focusWithinStyle={{ outlineColor: ink.primary, outlineWidth: 2, outlineStyle: "solid" }}
        >
          <Icon name="search" size={19} color={ink.accent} />
          <Input
            ref={(ref) => {
              input = ref;
            }}
            testID="music-query"
            accessibilityLabel="Search music"
            autoFocus={!page.focus || page.focus === "music-query"}
            value={query()}
            placeholder="Songs, albums, artists, playlists"
            onChange={(e) => edit(e.value)}
            submitBehavior="submit"
            onSubmit={() => {
              if (!showResults()) return;
              history.remember(term());
              if (top()) openHit(top()!, play);
            }}
            style={{
              flex: 1,
              minWidth: 0,
              height: 48,
              fontSize: 17,
              color: ink.text,
              caretColor: ink.accent,
              placeholderColor: ink.muted,
            }}
          />
          {query() ? <Circle icon="close" label="Clear music search" press={clear} /> : null}
        </View>
      </View>
      {tooLong()
        ? <Text style={[type.body, { padding: inset() }]}>Shorten your search.</Text>
        : showResults() && !ready()
        ? <PageStatus state={results} />
        : showResults() && !hasResults()
        ? (
          <Text testID="music-no-results" style={[type.body, { padding: inset() }]}>
            No results for “{term()}”.
          </Text>
        )
        : showResults() && section
        ? (
          <List
            testID="music-search-list"
            ref={(ref) => {
              list = ref;
            }}
            each={rows()}
            keyExtractor={(hit) => hit.id}
            numColumns={columns()}
            estimatedItemSize={section === "songs" ? 66 : columnsWidth() + 40}
            contentOffset={{ y: page.offsets.musicSearch ?? 0 }}
            onScroll={(e) => {
              page.offsets.musicSearch = e.offset.y;
            }}
            style={{ flex: 1, minHeight: 0 }}
            contentStyle={{
              paddingHorizontal: inset(),
              paddingBottom: 40,
              rowGap: section === "songs" ? 0 : 20,
              columnGap: gap(),
            }}
            onLoadMore={results.loadMore}
            footer={<ListEnd state={results} />}
          >
            {(hit, index) => <Result hit={hit()} index={index()} play={play} />}
          </List>
        )
        : (
          <Scroll
            ref={(ref) => {
              scroll = ref;
            }}
            testID="music-search-results"
            style={{ flex: 1, minHeight: 0 }}
            contentOffset={{ y: page.offsets.musicSearch ?? 0 }}
            onScroll={(e) => {
              page.offsets.musicSearch = e.offset.y;
            }}
            contentStyle={{ paddingHorizontal: inset(), paddingTop: 4, paddingBottom: 46, gap: 24 }}
            keyboardShouldPersistTaps="handled"
          >
            {showResults()
              ? (
                <>
                  <View style={{ flexDirection: mainWidth() >= 780 ? "row" : "column", gap: 22 }}>
                    {topId()
                      ? (
                        <View
                          style={{ flex: mainWidth() >= 780 ? 1 : undefined, minWidth: 0, gap: 8 }}
                        >
                          <View style={[row, { minHeight: 44 }]}>
                            <Heading title="Top result" mono={false} />
                          </View>
                          <TopResult hit={top()!} play={play} />
                        </View>
                      )
                      : null}
                    {amount("songs")
                      ? (
                        <View
                          style={{
                            flex: mainWidth() >= 780 ? 1.65 : undefined,
                            minWidth: 0,
                            gap: 8,
                          }}
                        >
                          <View style={[row, { justifyContent: "space-between" }]}>
                            <Heading title="Songs" mono={false} />
                            <SeeAll
                              id="music-search-more-songs"
                              label="Songs"
                              press={() => see("songs")}
                            />
                          </View>
                          <Each of={shelf("songs").slice(0, 3)} key={(hit) => hit.id}>
                            {(hit, index) => <Result hit={hit()} index={index()} play={play} />}
                          </Each>
                        </View>
                      )
                      : null}
                  </View>
                  <Each
                    of={groups.slice(1).filter((group) => amount(group) > 0)}
                    key={(group) => group}
                  >
                    {(group) => (
                      <Rail
                        id={"music-search-" + group()}
                        title={labels[group()]}
                        mono={false}
                        flush
                        items={shelf(group())}
                        keyOf={(hit) => hit.id}
                        itemWidth={cardWidth(mainWidth(), true)}
                        extra={
                          <SeeAll
                            id={"music-search-more-" + group()}
                            label={labels[group()]}
                            press={() => see(group())}
                          />
                        }
                        cell={(hit) => <Result hit={hit} index={0} play={play} />}
                      />
                    )}
                  </Each>
                </>
              )
              : (
                <>
                  {history.recent().length > 0
                    ? (
                      <View style={{ gap: 10 }}>
                        <View
                          style={[row, {
                            justifyContent: "space-between",
                            gap: 8,
                            flexWrap: "wrap",
                          }]}
                        >
                          <Heading title="Recent searches" mono={false} />
                          <Button small quiet label="Clear recent searches" press={history.clear} />
                        </View>
                        <View style={[row, { flexWrap: "wrap", gap: 8 }]}>
                          <Each of={history.recent()} key={(recent) => recent}>
                            {(recent) => (
                              <Tap
                                id={"music-recent-" + recent()}
                                label={"Search " + recent()}
                                press={() => edit(recent())}
                                hover={{ backgroundColor: ink.hover }}
                                style={[row, {
                                  minHeight: 44,
                                  paddingHorizontal: 14,
                                  gap: 8,
                                  borderRadius: radius.round,
                                  backgroundColor: ink.raised,
                                }]}
                              >
                                <Icon name="search" size={14} color={ink.muted} />
                                <Text style={[type.label, { color: ink.text }]}>{recent()}</Text>
                              </Tap>
                            )}
                          </Each>
                        </View>
                      </View>
                    )
                    : null}
                  <GenreLinks />
                </>
              )}
          </Scroll>
        )}
    </View>
  );
}
