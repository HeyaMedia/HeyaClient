import { cleanup, computed, signal, Text, untracked, View } from "nsh";
import { useBrowseList } from "../../api/browseList";
import { albums, artists } from "../../api/catalog";
import { fixtures } from "../../api/client";
import { type MusicGenre, musicGenres } from "../../api/music";
import { usePages } from "../../api/people";
import { SeeAll } from "../../components/BrowseControls";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Heading, Page, Rail } from "../../components/Layout";
import { current, openSection } from "../../store";
import { cardWidth, ink, inset, mainWidth, radius, row, type } from "../../theme";
import { Notice } from "../admin/parts";
import { SearchField } from "../Discover";
import { AlbumCard, ArtistTile } from "../Music";
import { musicShelf, type MusicShelfGroup } from "./Shelves";
import { Retry } from "../../components/Retry";

const preview = 12;
const genreArea = (genre: string) => "genre/" + encodeURIComponent(genre);

/** The search text of each visit, for the way back. */
const searches = new WeakMap<object, string>();

function GenreChip(p: { genre: MusicGenre; large?: boolean }) {
  const { genre } = p;
  const amount = genre.count.toLocaleString("en-US") + " " + genre.of +
    (genre.count === 1 ? "" : "s");
  return (
    <Tap
      id={"music-genre-" + genre.id}
      label={genre.label + ", " + amount}
      press={() => openSection("Music", genreArea(genre.id))}
      hover={{ backgroundColor: ink.hover }}
      style={[row, {
        maxWidth: "100%",
        minHeight: p.large ? 58 : 44,
        paddingHorizontal: p.large ? 20 : 16,
        gap: 10,
        backgroundColor: ink.raised,
        borderWidth: 1,
        borderColor: ink.rule,
        borderRadius: p.large ? radius.card : radius.round,
      }]}
    >
      <Icon name="music" size={15} color={ink.accent} />
      <Text style={[type.label, { color: ink.text, flexShrink: 1, numberOfLines: 1 }]}>
        {genre.label}
      </Text>
      {p.large ? <Text style={[type.meta, { fontSize: 12 }]}>{amount}</Text> : null}
    </Tap>
  );
}

/** The genres step by step. The tags of a large library hold thousands. */
function useGenres(q: () => string, limit?: number) {
  const library = untracked(current).browse?.library_id ?? undefined;
  let seen = new Set<string>();
  return usePages<MusicGenre, Awaited<ReturnType<typeof musicGenres>>>({
    ask: () => "genres\n" + q(),
    read: (offset) => musicGenres(library, untracked(q), offset, limit),
    rows: (answer, fresh) => {
      if (fresh) seen = new Set();
      const found = answer.values.filter((value) => !seen.has(value.id));
      for (const { id } of found) seen.add(id);
      return found;
    },
  });
}

/** The first genres, and the way to all of them. `mono` under a page's rails, as their headings. */
export function GenreLinks(p: { mono?: boolean }) {
  const list = useGenres(() => "", 8);
  const shown = computed(() => list.rows().slice(0, 8));
  return (
    <View style={{ gap: 12 }}>
      <View style={[row, { justifyContent: "space-between" }]}>
        <Heading title="Genres" mono={!!p.mono} />
        <SeeAll
          id="music-all-genres"
          label="Genres"
          press={() => openSection("Music", "Genres")}
        />
      </View>
      <View style={[row, { flexWrap: "wrap", gap: 10 }]}>
        <Each of={shown()} key={(genre) => genre.id}>
          {(genre) => <GenreChip genre={genre()} />}
        </Each>
      </View>
      <GenreState list={list} />
    </View>
  );
}

export function Genres() {
  const page = untracked(current);
  const text = signal(searches.get(page) ?? "");
  const asked = signal(untracked(text).trim());
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timer));
  const search = () => {
    clearTimeout(timer);
    asked.set(untracked(text).trim());
  };
  const list = useGenres(asked);
  return (
    <Page id="music-genres" restoreAfterLayout>
      <View style={{ gap: 20 }}>
        <Text role="header" style={type.page}>Genres</Text>
        <View style={row}>
          <SearchField
            id="genre-search"
            label="Search genres"
            value={text()}
            change={(value) => {
              searches.set(page, value);
              text.set(value);
              clearTimeout(timer);
              timer = setTimeout(search, 250);
            }}
            submit={search}
          />
        </View>
        <View style={[row, { flexWrap: "wrap", gap: 10 }]}>
          <Each of={list.rows()} key={(genre) => genre.id}>
            {(genre) => <GenreChip large genre={genre()} />}
          </Each>
        </View>
        <GenreState whole list={list} asked={asked()} />
      </View>
    </Page>
  );
}

function GenreState(p: { list: ReturnType<typeof useGenres>; asked?: string; whole?: boolean }) {
  const empty = computed(() => !p.list.rows().length);
  return (
    <>
      {p.list.problem()
        ? (
          <Notice
            text={p.list.problem()}
            action={<Retry small label="Try again" press={p.list.load} />}
          />
        )
        : p.list.loading() || !p.list.first()
        ? <Text style={type.meta}>Loading genres…</Text>
        : empty()
        ? (
          <Text style={type.body}>
            {p.asked ? "Nothing matches “" + p.asked + "”." : "No genres in your music library."}
          </Text>
        )
        : p.whole && p.list.more()
        ? (
          <View style={row}>
            <Button small id="genres-more" label="Show more" press={p.list.load} />
          </View>
        )
        : null}
    </>
  );
}

export function Genre(p: { genre: string }) {
  const page = untracked(current);
  const shelf = (group: MusicShelfGroup) =>
    useBrowseList({
      query: () => ({
        view: "library",
        group,
        library_id: page.browse?.library_id,
        genre: p.genre,
        sort: group === "albums" ? "year" : "title",
        limit: preview,
      }),
      pick: (model) => musicShelf(model, group),
      key: (item) => item.album?.id ?? item.artist.id,
    });
  const releases = shelf("albums");
  const performers = shelf("music");
  const sampleAlbums = computed(() =>
    albums().filter(({ artist }) => artist.genres.includes(p.genre))
  );
  const sampleArtists = computed(() =>
    artists().filter((artist) => artist.genres.includes(p.genre))
  );
  const albumTotal = () => fixtures() ? sampleAlbums().length : releases.first()?.total;
  const artistTotal = () => fixtures() ? sampleArtists().length : performers.first()?.total;
  const inspect = (group: MusicShelfGroup | "songs") => () =>
    openSection("Music", genreArea(p.genre) + "/" + group);
  const width = () => cardWidth(mainWidth(), true);
  const pending = computed(() => !fixtures() && (releases.loading() || performers.loading()));
  const problem = computed(() => releases.problem() || performers.problem());
  return (
    <Page flush id="music-genre" restoreAfterLayout>
      <View
        style={[row, {
          paddingHorizontal: inset(),
          paddingTop: 26,
          gap: 16,
          alignItems: "flex-end",
        }]}
      >
        <View style={{ flex: 1, gap: 10, alignItems: "flex-start" }}>
          <Text role="header" style={type.page}>{p.genre}</Text>
          <Button small label="Browse songs" press={inspect("songs")} />
        </View>
        {albumTotal() != null && artistTotal() != null
          ? (
            <View style={{ gap: 4, alignItems: "flex-end" }}>
              <Text style={type.meta}>
                {albumTotal()!.toLocaleString("en-US")} {albumTotal() === 1 ? "album" : "albums"}
              </Text>
              <Text style={type.meta}>
                {artistTotal()!.toLocaleString("en-US")}{" "}
                {artistTotal() === 1 ? "artist" : "artists"}
              </Text>
            </View>
          )
          : null}
      </View>
      {albumTotal()
        ? (
          <Rail
            id="genre-albums"
            title="Albums"
            items={fixtures() ? sampleAlbums().slice(0, preview) : releases.rows().slice()}
            keyOf={(item) => item.album!.id}
            itemWidth={width()}
            extra={<SeeAll id="genre-all-albums" label="Albums" press={inspect("albums")} />}
            cell={(item) => <AlbumCard artist={item.artist} album={item.album!} credits />}
          />
        )
        : null}
      {artistTotal()
        ? (
          <Rail
            id="genre-artists"
            title="Artists"
            items={fixtures()
              ? sampleArtists().slice(0, preview)
              : performers.rows().slice().map((item) => item.artist)}
            keyOf={(artist) => artist.id}
            itemWidth={width()}
            extra={<SeeAll id="genre-all-artists" label="Artists" press={inspect("music")} />}
            cell={(artist) => <ArtistTile artist={artist} />}
          />
        )
        : null}
      {pending() || problem() || (albumTotal() === 0 && artistTotal() === 0)
        ? (
          <View style={{ padding: inset(), gap: 12, alignItems: "flex-start" }}>
            <Text style={type.body}>
              {problem() || (pending() ? "Loading music…" : "No music in this genre.")}
            </Text>
            {problem()
              ? (
                <Retry
                  small
                  label="Try again"
                  press={() => {
                    releases.retry();
                    performers.retry();
                  }}
                />
              )
              : null}
          </View>
        )
        : null}
    </Page>
  );
}
