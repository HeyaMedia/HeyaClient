// The cards of an album and an artist, and a rail of releases.
import { Text, View } from "nsh";
import { capitals, plural, t } from "../../i18n";
import { fromServer } from "../../i18n/server";
import {
  Action,
  Actions,
  addNext,
  addSongs,
  addToQueue,
  ArtistActions,
  Divider,
  liftBox,
  motion,
  onPage,
  PlaylistActions,
  tell,
} from "../../components/Cards";
import { ShareActions } from "../../components/Share";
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
import { cardWidth, compact, fill, ink, rounding, row, type } from "../../theme";
import { MusicRow } from "./Row";
import { artistQueue, artistSongs, releasesOf, serverShuffle, shuffle, tracksIn } from "./play";

// Music cards keep the title on the art, as the old client did, with the
// release type flagged in the corner when it is not an album. A secondary
// click opens the album's actions; its page has a control for each.
export function AlbumCard(
  p: {
    artist: Artist;
    album: Album;
    credits?: boolean;
    /** In the corner, such as "Vol. 12", in place of the kind of release. */
    badge?: string;
    /** As one line of a list. */
    line?: boolean;
  },
) {
  const playbackSource = (): QueueSource => {
    const page = current();
    if (page.route.page === "section" && page.route.name === "Search") {
      return queueSourceForPage(
        page.query ? t("Search for “{query}”", { query: page.query }) : t("Search"),
      );
    }
    const { artist, album } = p;
    return { name: album.title, open: () => openAlbum(artist, album) };
  };
  const songs = (then: (items: Playable[]) => void) =>
    void playFrom(() => artistSongs(p.album.id), then);
  const added = () => p.album.server?.added_at?.slice(0, 10);
  const card = p.line
    ? (
      <MusicRow
        id={"album-" + p.album.id}
        label={p.album.title + ", " + p.artist.title}
        title={p.album.title}
        about={[
          p.album.server?.known_as,
          p.artist.title,
          compact() ? p.album.year : 0,
        ].filter(Boolean).join("  ·  ")}
        facts={[
          { id: "type", text: p.album.type === "Album" ? "" : fromServer(p.album.type), width: 52 },
          { id: "songs", text: plural(tracksIn(p.album), "{n} song", "{n} songs"), width: 76 },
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
        hover={liftBox()}
        style={[motion, {
          width: "100%",
          boxShadow: ink.coverShadow,
          aspectRatio: 1,
          ...rounding.art,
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
          {p.badge || p.album.type !== "Album"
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
                {capitals(p.badge ?? fromServer(p.album.type))}
              </Text>
            )
            : <View />}
          <View style={{ gap: 3 }}>
            <Text style={[type.title, { color: ink.onArt, numberOfLines: 2 }]}>
              {p.album.title}
            </Text>
            {p.album.server?.known_as
              ? (
                <Text style={[type.meta, { fontSize: 12, color: ink.onArt, numberOfLines: 1 }]}>
                  {p.album.server.known_as}
                </Text>
              )
              : null}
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
                  : [p.album.year, plural(tracksIn(p.album), "{n} song", "{n} songs")].filter(
                    Boolean,
                  ).join("  ·  ")}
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
        label={t("Play")}
        run={() => {
          const source = playbackSource();
          songs((items) => start(items, 0, true, { album: p.album.id, source }));
        }}
      />
      <Action
        icon="shuffle"
        label={t("Shuffle")}
        run={() => {
          const source = playbackSource();
          songs((items) => shuffle(items, source));
        }}
      />
      <Action
        icon="radio"
        label={t("Album radio")}
        run={() =>
          seedRadio(p.album.id, {
            ...playbackSource(),
            name: t("{title} radio", { title: p.album.title }),
          })}
      />
      <Action icon="playNext" label={t("Play next")} run={() => songs(addNext)} />
      <Action icon="queue" label={t("Add to queue")} run={() => songs(addToQueue)} />
      <PlaylistActions add={(list) => songs((items) => void addSongs(list, items.map(trackId)))} />
      <Action
        icon={isLovedAlbum(p.album.id) ? "heartFilled" : "heart"}
        label={isLovedAlbum(p.album.id) ? t("Remove from loved albums") : t("Love album")}
        run={() => void toggleLovedAlbum(p.album.id).then((failed) => tell(failed))}
      />
      <Divider />
      <Action icon="music" label={t("Open")} run={() => openAlbum(p.artist, p.album)} />
      <ShareActions quiet id={p.album.id} />
      {!onPage(p.artist.id)
        ? <Action icon="user" label={t("Go to artist")} run={() => openTitle(p.artist)} />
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
      mono
      note={p.note}
      id={p.id ?? "releases"}
      title={p.name}
      more={p.more ?? (p.credits ? () => openSection("Music", "Albums") : undefined)}
      items={p.items}
      itemWidth={cardWidth(p.available, true)}
      keyOf={(item) => item.album.id}
      cell={(item) => <AlbumCard album={item.album} artist={item.artist} credits={p.credits} />}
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
    void playFrom(() => artistQueue(p.artist.id), then);
  const about = () =>
    p.played
      ? plural(p.artist.server?.play_count ?? 0, "{n} play", "{n} plays")
      : releasesOf(p.artist)
      ? plural(releasesOf(p.artist), "{n} release", "{n} releases")
      : t("Guest on songs");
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
          boxShadow: ink.coverShadow,
          aspectRatio: 1,
          overflow: "hidden",
          ...rounding.art,
        }]}
        hover={liftBox()}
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
        label={t("Shuffle")}
        run={() => {
          const artist = p.artist;
          const source = { name: artist.title, open: () => openTitle(artist) };
          void playFrom(() => serverShuffle(artist.id), source);
        }}
      />
    </ArtistActions>
  );
}
