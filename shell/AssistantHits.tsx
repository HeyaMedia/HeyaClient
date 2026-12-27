// What the assistant found, as the usual rows: songs play, everything else opens its page.
import { computed, signal, Text, View } from "nsh";
import { said, t } from "../i18n";
import { hydrateAll, type PageModel } from "../api/catalog";
import { describe } from "../api/client";
import type { AssistantItem } from "../api/events";
import { type Playlist, playlists } from "../api/playlists";
import { ArtView, Tap } from "../components/Controls";
import { Icon, type SymbolName } from "../components/Icon";
import { TrackRow } from "../components/Tracks";
import type { Playable } from "../library";
import type { Art } from "../model";
import { facts, openSearchHit, type SearchHit } from "../pages/SearchResults";
import { openPlaylist, type QueueSource, start, trackId } from "../store";
import { center, fill, ink, rounding, row, type } from "../theme";

/** A row for something that has a page. `note` says why it is here. */
export function HitRow(p: {
  id: string;
  title: string;
  about: string;
  note?: string;
  art?: Art;
  /** Stands where the picture goes while there is none. */
  icon: SymbolName;
  /** A person. Without it and without `square`, the picture is a poster. */
  round?: boolean;
  square?: boolean;
  press?: () => void;
}) {
  const inside = () => (
    <>
      <View style={{ width: 44, height: p.round || p.square ? 44 : 60, flexShrink: 0 }}>
        {p.art ? <ArtView src={p.art} radius={p.round ? 22 : 6} /> : (
          <View
            style={[fill, center, {
              borderRadius: p.round ? 22 : 6,
              backgroundColor: ink.selected,
            }]}
          >
            <Icon name={p.icon} size={18} color={ink.muted} />
          </View>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{p.title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>{p.about}</Text>
        {p.note
          ? <Text style={[type.meta, { color: ink.muted, numberOfLines: 3 }]}>{p.note}</Text>
          : null}
      </View>
    </>
  );
  const shape = [row, { gap: 12, padding: 8, ...rounding.button }];
  return (
    <>
      {p.press
        ? (
          <Tap id={p.id} label={p.title} press={p.press} style={shape}>
            {inside()}
            <Icon name="right" size={16} color={ink.muted} />
          </Tap>
        )
        : <View testID={p.id} style={shape}>{inside()}</View>}
    </>
  );
}

const iconOf = (hit: SearchHit): SymbolName =>
  hit.kind === "album"
    ? "music"
    : hit.kind === "episode"
    ? "tv"
    : hit.kind === "title" && hit.item.kind === "artist"
    ? "user"
    : hit.kind === "title" && hit.item.kind !== "movie"
    ? "tv"
    : "movie";

const hitsOf = (model: PageModel): [string, SearchHit][] => [
  ...model.titlesOn("results").map((item): [string, SearchHit] => [
    item.id,
    { kind: "title", id: item.id, item },
  ]),
  ...model.albumsOn("results").map((item): [string, SearchHit] => [
    item.album.id,
    { kind: "album", id: item.album.id, item },
  ]),
  ...model.episodesOn("results").map((item): [string, SearchHit] => [
    item.episode.id,
    { kind: "episode", id: item.episode.id, item },
  ]),
];

/** The titles and songs behind these IDs, in their order. One that is gone is left out. */
export function found(ids: readonly string[]) {
  const songs = signal<Playable[]>([]);
  const hits = signal<ReadonlyMap<string, SearchHit>>(new Map());
  const state = signal<"loading" | "ready" | string>("loading");
  queueMicrotask(async () => {
    try {
      const models = ids.length ? await hydrateAll(ids) : [];
      const known = new Map(
        models.flatMap((model) => model.tracksOn("results")).map((song) => [trackId(song), song]),
      );
      songs.set(ids.flatMap((id) => known.get(id) ?? []));
      hits.set(new Map(models.flatMap(hitsOf)));
      state.set("ready");
    } catch (e) {
      state.set(describe(e));
    }
  });
  return { songs, hits, state };
}

export function openHit(hit: SearchHit, leave: (open: () => void) => void) {
  leave(() => openSearchHit(hit));
}

type Row = { id: string; at?: number; hit?: SearchHit; list?: Playlist };
/** The rows of one answer. `leave` closes the panel before a page opens. */
export function Found(
  p: { items: AssistantItem[]; source: QueueSource; leave: (open: () => void) => void },
) {
  const { songs, hits, state } = found(
    p.items.filter((item) => item.kind !== "playlist").map((item) => item.id),
  );
  const rows = computed(() =>
    p.items.flatMap((item): Row[] => {
      if (item.kind === "playlist") {
        const list = playlists().find((one) => one.id === item.id);
        return list ? [{ id: item.id, list }] : [];
      }
      const at = songs().findIndex((song) => trackId(song) === item.id);
      if (at >= 0) return [{ id: item.id, at }];
      const hit = hits().get(item.id);
      return hit ? [{ id: item.id, hit }] : [];
    })
  );
  return (
    <View style={{ gap: 2, marginHorizontal: -8 }}>
      {state() === "ready" || state() === "loading"
        ? null
        : <Text style={[type.meta, { paddingHorizontal: 8 }]}>{state()}</Text>}
      <Each of={rows()} key={(one) => one.id}>
        {(one) => {
          const it = one();
          if (it.at !== undefined) {
            const { at } = it;
            return (
              <TrackRow
                bare
                showArt
                number={at + 1}
                item={songs()[at]}
                press={() => start(songs(), at, true, { source: p.source })}
              />
            );
          }
          if (it.list) {
            const { name, id } = it.list;
            return (
              <HitRow
                id={"found-" + id}
                title={name}
                about={t("Playlist")}
                icon="libraryList"
                square
                press={() => p.leave(() => openPlaylist(id))}
              />
            );
          }
          const hit = it.hit!;
          const about = facts(hit);
          return (
            <HitRow
              id={"found-" + it.id}
              title={about.title}
              about={[said(about.kind), about.note].filter(Boolean).join("  ·  ")}
              art={about.art}
              icon={iconOf(hit)}
              square={hit.kind === "album"}
              round={hit.kind === "title" && hit.item.kind === "artist"}
              press={() => openHit(hit, p.leave)}
            />
          );
        }}
      </Each>
    </View>
  );
}
