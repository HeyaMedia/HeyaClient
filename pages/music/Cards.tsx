// The cards of an album and an artist, and a rail of releases.
import { Text, View } from "nsh";
import {
  Action,
  Actions,
  addNext,
  addSongs,
  addToQueue,
  ArtistActions,
  Divider,
  lift,
  motion,
  onPage,
  PlaylistActions,
  tell,
} from "../../components/Cards";
import { ArtView, Tap } from "../../components/Controls";
import { Rail } from "../../components/Layout";
import { playFrom, seedRadio } from "../../components/PlayFrom";
import { type Playable, shortDate } from "../../library";
import { type Album, type Artist } from "../../model";
import {
  current,
  isLovedAlbum,
  openAlbum,
  openSection,
  openTitle,
  type QueueSource,
  queueSourceForPage,
  start,
  toggleLovedAlbum,
  trackId,
} from "../../store";
import { cardWidth, compact, fill, ink, radius, row, type } from "../../theme";
import { count as digits } from "../admin/format";
import { MusicRow } from "./Row";
import { artistQueue, artistSongs, releasesOf, serverShuffle, shuffle, tracksIn } from "./play";

export const count = (n: number, noun: string) => digits(n) + " " + noun + (n === 1 ? "" : "s");

// Music cards keep the title on the art, as the old client did, with the
// release type flagged in the corner when it is not an album. A secondary
// click opens the album's actions; its page has a control for each.
export function AlbumCard(
  p: {
    artist: Artist;
    album: Album;
    credits?: boolean;
    /** As one line of a list. */
    line?: boolean;
  },
) {
  const playbackSource = (): QueueSource => {
    const page = current();
    if (page.route.page === "section" && page.route.name === "Search") {
      return queueSourceForPage(page.query ? `Search for “${page.query}”` : "Search");
    }
    const { artist, album } = p;
    return { name: album.title, open: () => openAlbum(artist, album) };
  };
  const songs = (then: (items: Playable[]) => void) =>
    void playFrom("album-" + p.album.id, () => artistSongs(p.album.id), then);
  const added = () => p.album.server?.added_at?.slice(0, 10);
  const card = p.line
    ? (
      <MusicRow
        id={"album-" + p.album.id}
        label={p.album.title + ", " + p.artist.title}
        title={p.album.title}
        about={compact()
          ? [p.artist.title, p.album.year].filter(Boolean).join("  ·  ")
          : p.artist.title}
        facts={[
          { id: "type", text: p.album.type === "Album" ? "" : p.album.type, width: 52 },
          { id: "songs", text: count(tracksIn(p.album), "song"), width: 76 },
          { id: "year", text: String(p.album.year || ""), width: 44 },
          { id: "added", text: added() ? shortDate(added()!) : "", width: 104 },
        ]}
        art={p.album.cover}
        icon="music"
        press={() => openAlbum(p.artist, p.album)}
      />
    )
    : (
      <Tap
        id={"album-" + p.album.id}
        label={p.album.title + ", " + p.artist.title}
        press={() => openAlbum(p.artist, p.album)}
        hover={lift()}
        style={[motion, {
          width: "100%",
          aspectRatio: 1,
          borderRadius: radius.art,
          overflow: "hidden",
        }]}
      >
        <ArtView src={p.album.cover} fallbackIcon="music" />
        <View
          style={[fill, {
            backgroundImage: ink.bottom,
            justifyContent: "space-between",
            padding: 11,
          }]}
        >
          {p.album.type !== "Album"
            ? (
              <Text
                style={[
                  type.mono,
                  {
                    alignSelf: "flex-start",
                    color: ink.onArt,
                    fontSize: 9.5,
                    paddingHorizontal: 7,
                    paddingVertical: 3,
                    borderRadius: 4,
                    backgroundColor: ink.badge,
                  },
                ]}
              >
                {p.album.type.toUpperCase()}
              </Text>
            )
            : <View />}
          <View style={{ gap: 3 }}>
            <Text style={[type.title, { color: ink.onArt, numberOfLines: 2 }]}>
              {p.album.title}
            </Text>
            {/* A long name gives way, so the year stays whole. */}
            <View style={row}>
              <Text
                style={[type.meta, {
                  flexShrink: 1,
                  fontSize: 12,
                  color: ink.onArtSoft,
                  numberOfLines: 1,
                }]}
              >
                {p.credits
                  ? p.artist.title
                  : [p.album.year, count(tracksIn(p.album), "song")].filter(Boolean).join("  ·  ")}
              </Text>
              {p.credits && p.album.year
                ? (
                  <Text style={[type.meta, { fontSize: 12, color: ink.onArtSoft }]}>
                    {"  ·  " + p.album.year}
                  </Text>
                )
                : null}
            </View>
          </View>
        </View>
      </Tap>
    );
  return (
    <Actions trigger={card}>
      <Action
        icon="play"
        label="Play"
        run={() => {
          const source = playbackSource();
          songs((items) => start(items, 0, true, { album: p.album.id, source }));
        }}
      />
      <Action
        icon="shuffle"
        label="Shuffle"
        run={() => {
          const source = playbackSource();
          songs((items) => shuffle(items, source));
        }}
      />
      <Action icon="radio" label="Album radio" run={() => seedRadio(p.album.id)} />
      <Action icon="playNext" label="Play next" run={() => songs(addNext)} />
      <Action icon="queue" label="Add to queue" run={() => songs(addToQueue)} />
      <PlaylistActions add={(list) => songs((items) => void addSongs(list, items.map(trackId)))} />
      <Action
        icon={isLovedAlbum(p.album.id) ? "heartFilled" : "heart"}
        label={isLovedAlbum(p.album.id) ? "Remove from loved albums" : "Love album"}
        run={() => void toggleLovedAlbum(p.album.id).then((failed) => tell(failed))}
      />
      <Divider />
      <Action icon="music" label="Open" run={() => openAlbum(p.artist, p.album)} />
      {!onPage(p.artist.id)
        ? <Action icon="user" label="Go to artist" run={() => openTitle(p.artist)} />
        : null}
    </Actions>
  );
}

export function ReleaseRail(p: {
  /** Tells rails on one page apart, since each keeps its own scroll place. */
  id?: string;
  name: string;
  items: { artist: Artist; album: Album }[];
  available: number;
  credits?: boolean;
  note?: string;
  more?: () => void;
}) {
  return (
    <Rail
      foldable
      mono
      note={p.note}
      id={p.id ?? "releases"}
      title={p.name}
      more={p.more ?? (p.credits ? () => openSection("Music", "Albums") : undefined)}
      items={p.items}
      itemWidth={cardWidth(p.available, true)}
      keyOf={(t) => t.album.id}
      cell={(t) => <AlbumCard album={t.album} artist={t.artist} credits={p.credits} />}
    />
  );
}

// An artist with its actions on a secondary click; its page has a control
// for each.
export function ArtistTile(
  p: {
    artist: Artist;
    played?: boolean;
    /** As one line of a list. */
    line?: boolean;
  },
) {
  const key = "artist-" + p.artist.id;
  const songs = (then: (items: Playable[]) => void) =>
    void playFrom(key, () => artistQueue(p.artist.id), then);
  const about = () =>
    p.played
      ? count(p.artist.server?.play_count ?? 0, "play")
      : releasesOf(p.artist)
      ? count(releasesOf(p.artist), "release")
      : "Guest on songs";
  const tile = p.line
    ? (
      <MusicRow
        id={key}
        label={p.artist.title}
        title={p.artist.title}
        about={about()}
        facts={[{ id: "genres", text: p.artist.genres.slice(0, 2).join(", "), width: 240 }]}
        art={p.artist.portrait}
        icon="user"
        press={() => openTitle(p.artist)}
      />
    )
    : (
      <Tap
        label={p.artist.title}
        id={"artist-" + p.artist.id}
        press={() => openTitle(p.artist)}
        style={[motion, {
          width: "100%",
          aspectRatio: 1,
          overflow: "hidden",
          borderRadius: radius.art,
        }]}
        hover={lift()}
      >
        <ArtView src={p.artist.portrait} fallbackIcon="user" />
        <View
          style={[fill, {
            backgroundImage: ink.bottom,
            justifyContent: "flex-end",
            padding: 12,
            gap: 3,
          }]}
        >
          <Text style={[type.title, { numberOfLines: 1 }]}>{p.artist.title}</Text>
          <Text style={[type.meta, { fontSize: 12, color: ink.onArtSoft, numberOfLines: 1 }]}>
            {about()}
          </Text>
        </View>
      </Tap>
    );
  return (
    <ArtistActions artist={p.artist} trigger={tile} songs={songs}>
      <Action
        icon="shuffle"
        label="Shuffle"
        run={() => {
          const artist = p.artist;
          const source = { name: artist.title, open: () => openTitle(artist) };
          void playFrom(key, () => serverShuffle(artist.id), source);
        }}
      />
    </ArtistActions>
  );
}
