// The playlists as every page shows them: loved songs, automatic lists and the listener's own.
import { computed } from "nsh";
import { songs as libraryTracks } from "../../api/catalog";
import { fixtures } from "../../api/client";
import { type Playlist, playlistArea, playlists } from "../../api/playlists";
import {
  autoArea,
  type AutoList,
  autoLists,
  autoPreview,
  sampleAuto,
  smartPreview,
} from "../../api/smart";
import { Card } from "../../components/Cards";
import { LiquidArt, type LiquidMark } from "../../components/PlaylistArt";
import { type Playable } from "../../library";
import { type Art } from "../../model";
import { isLoved, loved, lovedSection, openSection, trackId } from "../../store";
import { count } from "./Cards";

export const lovedSongs = () => libraryTracks().filter((t) => isLoved(trackId(t)));

const songById = computed(() => new Map(libraryTracks().map((s) => [s.id, s])));

export const playlistItems = (p: Playlist) => p.tracks.flatMap((id) => songById().get(id) ?? []);

// Sample playlists whose tracks are all outside this library stay hidden.
// An emptied playlist stays listed.
const ownPlaylists = () => playlists().filter((p) => !p.tracks.length || playlistItems(p).length);

// A playlist page opens by the playlist's ID, so a rename keeps it open.
// Loved songs keeps its name as its area.
export const playlistAt = (area: string) => playlists().find((p) => playlistArea(p.id) === area);

// A server playlist shows the covers of its songs: one, or four in a grid,
// taken from across the playlist so one album fills less of it.
export const trackCover = (id: string): Art => "/v1/items/" + id + "/artwork/cover?w=320";

export const coversOf = (ids: readonly string[]): Art[] => {
  const step = Math.max(1, Math.floor(ids.length / 4));
  return [0, 1, 2, 3].flatMap((n) => ids[n * step] ?? []).map(trackCover);
};

type ShelfPlaylist = {
  name: string;
  area: string;
  size?: number;
  cover?: Art;
  collage?: Art[];
  mark?: LiquidMark;
  auto?: AutoList;
  smart?: boolean;
  /** The listener's own picture, in place of the drawn art. */
  picture?: Art;
  pinned?: boolean;
  /** The ID of a playlist that takes songs. */
  own?: string;
};

const previewCovers = (seen?: { songs: Playable[] }) => [
  ...new Set((seen?.songs ?? []).flatMap((song) => song.image ?? [])),
];

// The built-in playlists are always there, also while they have no songs.
const autoCards = (): ShelfPlaylist[] =>
  autoLists.map((auto) => {
    const seen = autoPreview(auto.id);
    const covers = previewCovers(seen);
    return {
      name: auto.name,
      area: autoArea(auto),
      size: seen?.total,
      cover: covers[0],
      collage: covers,
      mark: auto.mark,
      auto,
    };
  });

const playlistCardSource = (p: ShelfPlaylist) => ({
  id: p.area === "Loved songs" ? "loved" : p.area.slice("playlist/".length),
  size: p.size,
  query: p.auto || p.smart
    ? { view: "smart" as const, list: p.auto?.id ?? p.area.slice("playlist/".length) }
    : undefined,
  sample: () => {
    if (p.auto) return sampleAuto(p.auto.id);
    if (p.area === "Loved songs") return lovedSongs();
    const playlist = playlistAt(p.area);
    return playlist ? playlistItems(playlist) : [];
  },
});

const smartCard = (p: Playlist): ShelfPlaylist => {
  const seen = smartPreview(p.id);
  const covers = previewCovers(seen);
  return {
    name: p.name,
    area: playlistArea(p.id),
    size: seen?.total,
    cover: covers[0],
    collage: covers,
    smart: true,
    picture: p.cover,
    pinned: p.pinned !== undefined,
  };
};

const serverCards = (): ShelfPlaylist[] =>
  playlists().map((p) =>
    p.rules ? smartCard(p) : ({
      name: p.name,
      area: playlistArea(p.id),
      size: p.count,
      cover: p.tracks[0] ? trackCover(p.tracks[0]) : undefined,
      collage: coversOf(p.tracks),
      picture: p.cover,
      pinned: p.pinned !== undefined,
      own: p.id,
    })
  );

export const shelfPlaylists = (): ShelfPlaylist[] =>
  fixtures()
    ? [
      {
        name: "Loved songs",
        area: "Loved songs",
        size: lovedSongs().length,
        cover: lovedSongs()[0]?.image,
        collage: lovedSongs().slice(0, 4).flatMap((song) => song.image ?? []),
        mark: "heart" as const,
      },
      ...autoCards(),
      ...ownPlaylists().map((p) => {
        const items = playlistItems(p);
        return {
          name: p.name,
          area: playlistArea(p.id),
          size: items.length,
          cover: items[0]?.image,
          collage: items.slice(0, 4).flatMap((i) => i.image ?? []),
        };
      }),
    ]
    : [
      ...serverCards().filter((p) => p.pinned),
      // Until Loved songs arrives, its card has no count, as on its page.
      {
        name: "Loved songs",
        area: "Loved songs",
        size: lovedSection.ready() ? loved().length : undefined,
        cover: undefined,
        collage: coversOf(loved()),
        mark: "heart" as const,
      },
      ...autoCards(),
      ...serverCards().filter((p) => !p.pinned),
    ];

/** The ID that shapes a playlist's art, the same on its card and its page. */
export const artId = (
  area: string,
) => (area === "Loved songs" ? "loved" : area.replace(/^playlist\//, ""));

export function PlaylistCard(p: { list: ShelfPlaylist }) {
  // Built-in playlists have their art before they have songs.
  const drawn = computed(() => !p.list.picture && (!!p.list.mark || !!p.list.size));
  return (
    <Card
      id={"playlist-" + p.list.name}
      shape="square"
      title={p.list.name}
      subtitle={p.list.size !== undefined
        ? count(p.list.size, "song")
        : lovedSection.problem()
        ? "Could not load"
        : "Loading…"}
      src={p.list.picture ?? p.list.cover}
      collage={p.list.picture ? undefined : p.list.collage}
      icon={p.list.area === "Loved songs" ? "heart" : "queue"}
      art={drawn()
        ? (over) => (
          <LiquidArt
            id={artId(p.list.area)}
            covers={p.list.collage ?? []}
            collage={p.list.collage ?? []}
            mark={p.list.mark}
            titled
            still={!over()}
          />
        )
        : undefined}
      music={playlistCardSource(p.list)}
      press={() => openSection("Music", p.list.area)}
    />
  );
}
