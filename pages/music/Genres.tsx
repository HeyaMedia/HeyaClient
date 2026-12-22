import { computed, effect, signal, Text, untracked, View } from "nsh";
import { useBrowseList } from "../../api/browseList";
import { albums, artists } from "../../api/catalog";
import { describe, fixtures, sessionVersion } from "../../api/client";
import type { FacetValue } from "../../api/libraryQuery";
import { musicGenres } from "../../api/music";
import { SeeAll } from "../../components/BrowseControls";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Heading, Page, Rail } from "../../components/Layout";
import { current, openSection } from "../../store";
import { cardWidth, ink, inset, mainWidth, radius, row, type } from "../../theme";
import { AlbumCard, ArtistTile } from "../Music";
import { musicShelf, type MusicShelfGroup } from "./Shelves";

const preview = 12;
const genreArea = (genre: string) => "genre/" + encodeURIComponent(genre);

export function GenreLinks(p: { chips?: boolean }) {
  const page = untracked(current);
  const loaded = signal<{ version: number; genres?: FacetValue[]; problem?: string }>();
  const retry = signal(0);
  effect(() => {
    const version = sessionVersion();
    retry();
    let live = true;
    void musicGenres(page.browse?.library_id ?? undefined).then((genres) => {
      if (live) loaded.set({ version, genres });
    }, (error) => {
      if (live) loaded.set({ version, problem: describe(error) });
    });
    return () => {
      live = false;
    };
  });
  const result = () => loaded()?.version === sessionVersion() ? loaded() : undefined;
  const problem = computed(() => result()?.problem);
  const ready = computed(() => !!result()?.genres);
  const shown = computed(() => (result()?.genres ?? []).slice(0, p.chips ? 8 : undefined));
  return (
    <View style={{ gap: 12 }}>
      {p.chips
        ? (
          <View style={[row, { justifyContent: "space-between" }]}>
            <Heading title="Genres" mono={false} />
            <SeeAll
              id="music-all-genres"
              label="Genres"
              press={() => openSection("Music", "Genres")}
            />
          </View>
        )
        : null}
      {problem()
        ? (
          <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
            <Text style={type.body}>{problem()}</Text>
            <Button
              small
              label="Try again"
              press={() => {
                loaded.set(undefined);
                retry.update((value) => value + 1);
              }}
            />
          </View>
        )
        : !ready()
        ? <Text style={type.body}>Loading genres…</Text>
        : !shown().length
        ? <Text style={type.body}>No genres in your music library.</Text>
        : (
          <View style={[row, { flexWrap: "wrap", gap: 10 }]}>
            <Each of={shown()} key={(genre) => genre.id}>
              {(genre) => (
                <Tap
                  id={"music-genre-" + genre().id}
                  label={genre().label}
                  press={() => openSection("Music", genreArea(genre().id))}
                  hover={{ backgroundColor: ink.hover }}
                  style={[row, {
                    minHeight: p.chips ? 44 : 58,
                    paddingHorizontal: p.chips ? 16 : 20,
                    gap: 10,
                    backgroundColor: ink.raised,
                    borderWidth: 1,
                    borderColor: ink.rule,
                    borderRadius: p.chips ? radius.round : radius.card,
                  }]}
                >
                  <Icon name="music" size={15} color={ink.accent} />
                  <Text style={[type.label, { color: ink.text, flexShrink: 1 }]}>
                    {genre().label}
                  </Text>
                </Tap>
              )}
            </Each>
          </View>
        )}
    </View>
  );
}

export function Genres() {
  return (
    <Page id="music-genres" restoreAfterLayout>
      <View style={{ gap: 20 }}>
        <Text role="header" style={type.page}>Genres</Text>
        <GenreLinks />
      </View>
    </Page>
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
                {albumTotal()} {albumTotal() === 1 ? "album" : "albums"}
              </Text>
              <Text style={type.meta}>
                {artistTotal()} {artistTotal() === 1 ? "artist" : "artists"}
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
                <Button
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
