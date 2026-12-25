// The cards of an album and an artist, and a rail of releases.
import { Text, View } from "nsh";
import { fixtures } from "../../api/client";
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
import { albumQueue, type Playable } from "../../library";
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
import { cardWidth, fill, ink, radius, row, type } from "../../theme";
import { count as digits } from "../admin/format";
import {
  artistQueue,
  artistSongs,
  artistTracks,
  releasesOf,
  serverShuffle,
  shuffle,
  tracksIn,
} from "./play";

export const count = (n: number, noun: string) => digits(n) + " " + noun + (n === 1 ? "" : "s");

// A card's menu acts on all of its songs: the sample's at once, or the
// server's once loaded, since a server card holds only a preview.
function withSongs(
  key: string,
  sample: () => Playable[],
  server: () => Promise<Playable[]>,
  then: (items: Playable[]) => void,
) {
  if (fixtures()) then(sample());
  else void playFrom(key, server, then);
}

// Music cards keep the title on the art, as the old client did, with the
// release type flagged in the corner when it is not an album. A secondary
// click opens the album's actions; its page has a control for each.
export function AlbumCard(p: { artist: Artist; album: Album; credits?: boolean }) {
  const playbackSource = (): QueueSource => {
    const page = current();
    if (page.route.page === "section" && page.route.name === "Search") {
      return queueSourceForPage(page.query ? `Search for “${page.query}”` : "Search");
    }
    const { artist, album } = p;
    return { name: album.title, open: () => openAlbum(artist, album) };
  };
  const songs = (then: (items: Playable[]) => void) =>
    withSongs(
      "album-" + p.album.id,
      () => albumQueue(p.artist, p.album),
      () => artistSongs(p.album.id),
      then,
    );
  const card = (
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
          <Text style={[type.title, { color: ink.onArt, numberOfLines: 2 }]}>{p.album.title}</Text>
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
      {!fixtures()
        ? <Action icon="radio" label="Album radio" run={() => seedRadio(p.album.id)} />
        : null}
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
export function ArtistTile(p: { artist: Artist; played?: boolean }) {
  const key = "artist-" + p.artist.id;
  const songs = (then: (items: Playable[]) => void) =>
    withSongs(key, () => artistTracks(p.artist), () => artistQueue(p.artist.id), then);
  const tile = (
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
          {fixtures()
            ? count(p.artist.albums.length, "release") + " · " +
              count(artistTracks(p.artist).length, "song")
            : p.played
            ? count(p.artist.server?.play_count ?? 0, "play")
            : releasesOf(p.artist)
            ? count(releasesOf(p.artist), "release")
            : "Guest on songs"}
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
          if (fixtures()) shuffle(artistTracks(artist), source);
          else void playFrom(key, () => serverShuffle(artist.id), source);
        }}
      />
    </ArtistActions>
  );
}
