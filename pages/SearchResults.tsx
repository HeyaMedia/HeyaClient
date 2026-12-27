import { cleanup, computed, type JSX, signal, Text, untracked, View } from "nsh";
import { Menu } from "nsh/base";
import { capitals, number, plural, t } from "../i18n";
import type { DashboardBrowse, PageModel, SearchSection } from "../api/catalog";
import { TitleCard } from "../components/Cards";
import { artPalette } from "../api/palettes";
import { useBackdrop } from "../components/Backdrop";
import { ArtView, Button, menuRing, Tap } from "../components/Controls";
import { playFrom, seedRadio } from "../components/PlayFrom";
import { PersonChip } from "../components/Details";
import { Icon, type SymbolName } from "../components/Icon";
import { MenuRow, menuSurface } from "../components/Menu";
import { cover, landscape, type Playable, songArtist, time } from "../library";
import type { Art } from "../model";
import {
  canPlay,
  nextItem,
  openAlbum,
  openAudiobook,
  openEpisode,
  openLibrary,
  openPerson,
  openTitle,
  playVideo,
  queueSourceForPage,
  start,
} from "../store";
import {
  compact,
  curve,
  fill,
  ink,
  popupGlass,
  radius,
  raised,
  rounding,
  row,
  slab,
  type,
} from "../theme";
import { AlbumCard } from "./music/Cards";
import { artistQueue, artistSongs } from "./music/play";
import { AudiobookCard } from "./podcasts/Cards";
import { kinds } from "./search/recent";

type ShelfRow<K extends "titlesOn" | "albumsOn" | "tracksOn" | "episodesOn"> = ReturnType<
  PageModel[K]
>[number];
type PersonHit = NonNullable<NonNullable<PageModel["page"]>["people"]>[number];
/** What tells people of one name apart: the title they are known for, and how many there are. */
const roles = (who: PersonHit) => {
  if (who.known && who.titles === 1) return who.known;
  const titles = plural(who.titles, "{n} title", "{n} titles");
  return who.known ? who.known + "  ·  " + titles : titles;
};
export type SearchHit =
  | { kind: "title"; id: string; item: ShelfRow<"titlesOn"> }
  | { kind: "album"; id: string; item: ShelfRow<"albumsOn"> }
  | { kind: "track"; id: string; item: ShelfRow<"tracksOn"> }
  | { kind: "episode"; id: string; item: ShelfRow<"episodesOn"> }
  | { kind: "person"; id: string; item: PersonHit }
  | { kind: "collection"; id: string; item: DashboardBrowse["collections"][number]; art?: Art }
  | Extract<ReturnType<PageModel["homeItemsOn"]>[number], { kind: "audiobook" }>;

export function searchHits(model: PageModel, section: SearchSection): SearchHit[] {
  if (section.layout === "people") {
    return (model.page?.people ?? []).map((item) => ({ kind: "person", id: item.id, item }));
  }
  const shelf = section.shelf;
  if (!shelf) return [];
  switch (section.layout) {
    case "collections": {
      const art = new Map(model.titlesOn(shelf).map((title) => [title.id, cover(title)]));
      return (model.page?.search?.collections ?? []).map((item) => ({
        kind: "collection",
        id: item.more.group + "/" + item.id,
        item,
        art: art.get(item.cover_item_id),
      }));
    }
    case "artists":
    case "posters":
      return model.titlesOn(shelf).map((item) => ({ kind: "title", id: item.id, item }));
    case "albums":
      return model.albumsOn(shelf).map((item) => ({ kind: "album", id: item.album.id, item }));
    case "audiobooks":
      return model.homeItemsOn(shelf).filter((item) => item.kind === "audiobook");
    case "episodes":
      return model.episodesOn(shelf).map((item) => ({
        kind: "episode",
        id: item.episode.id,
        item,
      }));
    case "tracks":
      return model.tracksOn(shelf).map((item) => ({ kind: "track", id: item.id, item }));
  }
}

/** The result that fits the search best, when the server is sure of one. */
export function topHit(model: PageModel): SearchHit | undefined {
  const search = model.page?.search;
  const top = search?.top;
  const section = search?.sections.find((s) => s.id === top?.group);
  if (!top || !section) return undefined;
  const find = (from: SearchSection) =>
    searchHits(model, from).find((hit) => hit.id === top.id || hit.id.endsWith("/" + top.id));
  return find(section) ?? (section.shelf ? find({ ...section, shelf: "top" }) : undefined);
}

/** The groups of a search, the one with the best hit first. */
export const byBestHit = (sections: SearchSection[]) =>
  [...sections].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

/** What a hit is, its name, a line about it and its picture. */
export function facts(
  hit: SearchHit,
): { kind: string; title: string; note?: string | number; art?: Art } {
  switch (hit.kind) {
    case "title": {
      const entry = hit.item;
      return {
        kind: kinds[entry.kind],
        title: entry.title,
        note: entry.kind === "book"
          ? entry.author
          : "year" in entry
          ? Number(entry.year) || undefined
          : undefined,
        art: cover(entry),
      };
    }
    case "album":
      return {
        kind: t("Album"),
        title: hit.item.album.title,
        note: [hit.item.artist.title, hit.item.album.year].filter(Boolean).join("  ·  "),
        art: hit.item.album.cover,
      };
    case "audiobook":
      return {
        kind: t("Audiobook"),
        title: hit.book.title,
        note: hit.book.author,
        art: hit.book.cover,
      };
    case "person":
      return {
        kind: t("Person"),
        title: hit.item.name,
        note: roles(hit.item),
        art: hit.item.photo ?? undefined,
      };
    case "collection":
      return {
        kind: t("Collection"),
        title: hit.item.name,
        note: plural(hit.item.count, "{n} title", "{n} titles"),
        art: hit.art,
      };
    case "episode":
      return {
        kind: t("Episode"),
        title: hit.item.episode.title,
        note: hit.item.series.title + "  ·  S" + hit.item.season.number + " E" +
          hit.item.episode.number,
        art: hit.item.episode.still ?? landscape(hit.item.series),
      };
    case "track":
      return {
        kind: t("Song"),
        title: hit.item.title,
        note: [songArtist(hit.item), hit.item.album?.title].filter(Boolean).join("  ·  "),
        art: hit.item.album?.cover,
      };
  }
}

/** Stands where the picture goes until it is there, or when there is none. */
const symbols: Partial<Record<SearchHit["kind"], SymbolName>> = {
  album: "music",
  track: "music",
  audiobook: "headphones",
  person: "user",
  collection: "folder",
  episode: "tv",
};

/** The best result, larger than the others and above them, in the color of its
 * picture. Return opens it. An artist's popular songs stand beside it. */
export function TopResult(p: { hit: SearchHit }) {
  const it = () => facts(p.hit);
  const title = () => (p.hit.kind === "title" ? p.hit.item : undefined);
  const artist = computed(() => {
    const entry = title();
    return entry?.kind === "artist" ? entry : undefined;
  });
  const screen = computed(() => {
    const entry = title();
    return entry && (entry.kind === "movie" || entry.kind === "tv" || entry.kind === "anime")
      ? entry
      : undefined;
  });
  const tall = () =>
    p.hit.kind === "collection" || (p.hit.kind === "title" && p.hit.item.kind !== "artist" &&
      p.hit.item.kind !== "podcast");
  const round = () => p.hit.kind === "person" || !!artist();
  useBackdrop(() => {
    const entry = screen();
    return (entry && landscape(entry)) || it().art;
  });
  const color = signal<string | undefined>(undefined);
  const songs = signal<Playable[]>([]);
  let mounted = true;
  cleanup(() => {
    mounted = false;
  });
  untracked(() => {
    void artPalette(it().art).then((colors) => mounted && color.set(colors[0]));
    const who = artist();
    if (who?.server) {
      void artistQueue(who.id, 4).then((found) => mounted && songs.set(found), () => {});
    }
  });
  const beside = computed(() => songs().length > 0);
  const playable = computed(() => {
    const entry = screen();
    return !!entry && canPlay(entry, nextItem(entry));
  });
  const album = () => (p.hit.kind === "album" ? p.hit.item : undefined);
  const source = () => queueSourceForPage(it().title);
  const play = () => {
    const who = artist(), shown = screen(), record = album();
    if (shown) return playVideo(shown);
    if (who) return void playFrom(() => artistQueue(who.id), source());
    if (record) void playFrom(() => artistSongs(record.album.id), source());
  };
  const plays = computed(() => playable() || !!artist()?.server || !!album()?.album.server);
  const card = () => (
    <View
      style={{
        flex: beside() && !compact() ? 1.1 : undefined,
        width: compact() ? "100%" : undefined,
        minWidth: compact() ? undefined : 440,
        maxWidth: "100%",
        minHeight: 196,
        ...rounding.card,
        overflow: "hidden",
        backgroundColor: ink.surface,
        ...slab(),
      }}
    >
      {color()
        ? (
          <View
            style={[fill, {
              backgroundImage: `linear-gradient(120deg, ${color()}8c 0%, ${color()}1f 100%)`,
            }]}
          />
        )
        : null}
      <Tap
        id="top-result"
        label={it().title + ", " + [it().kind, it().note].filter(Boolean).join(", ")}
        press={() => openSearchHit(p.hit)}
        style={[row, {
          gap: compact() ? 16 : 22,
          padding: 18,
          minHeight: 196,
          alignItems: "center",
          ...rounding.card,
        }]}
        hover={{ backgroundColor: "#ffffff0f" }}
      >
        <View
          style={{
            height: compact() ? 120 : 160,
            aspectRatio: tall() ? 2 / 3 : p.hit.kind === "episode" ? 16 / 9 : 1,
          }}
        >
          <ArtView
            src={it().art}
            radius={round() ? 80 : radius.art}
            fallbackIcon={artist() ? "user" : symbols[p.hit.kind] ?? "movie"}
          />
        </View>
        <View
          style={{
            gap: 6,
            flex: 1,
            minWidth: 0,
            // Room for the buttons, which lie over the card.
            paddingBottom: plays() ? 52 : 0,
          }}
        >
          <Text style={[type.mono, { color: ink.text, opacity: 0.8 }]}>
            {capitals(it().kind)}
          </Text>
          <Text
            style={[type.page, {
              fontSize: compact() ? 24 : 30,
              lineHeight: compact() ? 28 : 35,
              numberOfLines: 2,
            }]}
          >
            {it().title}
          </Text>
          {it().note
            ? (
              <Text style={[type.meta, { fontSize: 14, color: ink.secondary, numberOfLines: 1 }]}>
                {it().note}
              </Text>
            )
            : null}
        </View>
      </Tap>
      {plays()
        ? (
          <View
            style={[row, {
              position: "absolute",
              left: 18 + (compact() ? 16 : 22) +
                (compact() ? 120 : 160) * (tall() ? 2 / 3 : 1),
              bottom: 20,
              gap: 8,
            }]}
          >
            <Button
              id="top-play"
              primary
              small
              icon="play"
              label={t("Play")}
              about={it().title}
              press={play}
            />
            {artist()
              ? (
                <Button
                  id="top-radio"
                  small
                  icon="radio"
                  label={t("Radio")}
                  about={it().title}
                  press={() =>
                    seedRadio(
                      p.hit.id,
                      queueSourceForPage(t("{title} radio", { title: it().title })),
                    )}
                />
              )
              : null}
          </View>
        )
        : null}
    </View>
  );
  return (
    <View
      style={{
        flexDirection: compact() ? "column" : "row",
        gap: compact() ? 14 : 28,
        alignItems: compact() ? "stretch" : "flex-start",
      }}
    >
      {card()}
      {beside()
        ? (
          <View testID="top-songs" style={compact() ? {} : { flex: 1, minWidth: 0 }}>
            <Each of={songs()} key={(song) => song.id}>
              {(song, i) => (
                <Tap
                  id={"top-song-" + song().id}
                  label={t("Play {title}", { title: song().title })}
                  press={() => start(songs(), i(), true, { source: source() })}
                  style={[row, {
                    gap: 12,
                    height: 49,
                    paddingHorizontal: 8,
                    ...rounding.button,
                  }]}
                  hover={{ backgroundColor: ink.surface }}
                >
                  <View style={{ width: 38, height: 38 }}>
                    <ArtView src={song().image} radius={5} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>
                      {song().title}
                    </Text>
                    <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                      {song().album?.title ?? ""}
                    </Text>
                  </View>
                  <Text style={type.time}>{time(song().duration)}</Text>
                </Tap>
              )}
            </Each>
          </View>
        )
        : null}
    </View>
  );
}

export const searchCards = (layout: SearchSection["layout"]) =>
  layout === "posters" || layout === "artists" || layout === "albums" || layout === "audiobooks";

export function openSearchHit(hit: SearchHit) {
  switch (hit.kind) {
    case "collection":
      return openLibrary({
        ...hit.item.more,
        library_id: hit.item.more.library_id ?? undefined,
        collection_label: hit.item.name,
      });
    case "title":
      return openTitle(hit.item);
    case "album":
      return openAlbum(hit.item.artist, hit.item.album);
    case "audiobook":
      return openAudiobook(hit.book);
    case "person":
      return openPerson(hit.id);
    case "episode":
      return openEpisode(hit.item.series, hit.item.episode);
    case "track":
      return openAlbum(hit.item.artist!, hit.item.album!);
  }
}

export function SearchSort(
  p: { options: { id: string; label: string }[]; selected: string; choose: (id: string) => void },
) {
  const label = () => p.options.find((option) => option.id === p.selected)!.label;
  const name = () => t("Sort by {label}", { label: label() });
  const focus = menuRing();
  return (
    <Menu
      accessibilityLabel={name()}
      align="end"
      onFocusIn={focus.focus}
      onFocusOut={focus.blur}
      style={{ ...rounding.button }}
      popupMacos={popupGlass()}
      popupStyle={menuSurface()}
      trigger={
        <View
          testID="sort"
          accessibilityLabel={name()}
          style={[row, {
            gap: 8,
            minHeight: 44,
            paddingHorizontal: 14,
            ...rounding.button,
            backgroundColor: ink.glass,
            ...raised(),
          }, focus.style()]}
        >
          <Icon name="sort" size={15} color={ink.secondary} />
          <Text style={[type.mono, { color: ink.text }]}>{capitals(label())}</Text>
        </View>
      }
    >
      <Each of={p.options} key={(option) => option.id}>
        {(option) => (
          <MenuRow
            id={"sort-" + option().id}
            single
            label={option().label}
            checked={p.selected === option().id}
            run={() => p.choose(option().id)}
          />
        )}
      </Each>
    </Menu>
  );
}

/** A count of results: "500+" where the server stopped counting. */
export const found = (r: { total: number; total_capped?: boolean }) =>
  number(r.total) + (r.total_capped ? "+" : "");

export function SearchHeading(p: { title: string; total: string; children?: JSX.Element }) {
  return (
    <View style={[row, { minHeight: 44, gap: 10 }]}>
      <Text
        role="header"
        style={[type.mono, {
          fontSize: 12.5,
          letterSpacing: 2.4,
          fontWeight: 650,
          color: ink.text,
        }]}
      >
        {capitals(p.title)}
      </Text>
      <Text style={[type.mono, { color: ink.accent, fontSize: 12.5 }]}>
        {p.total}
      </Text>
      <View style={{ flex: 1 }} />
      {p.children}
    </View>
  );
}

export function SearchResult(p: { hit: SearchHit }) {
  return (
    <>
      {p.hit.kind === "title"
        ? <TitleCard item={p.hit.item} prefix="result" badge />
        : p.hit.kind === "album"
        ? <AlbumCard artist={p.hit.item.artist} album={p.hit.item.album} credits />
        : p.hit.kind === "audiobook"
        ? <AudiobookCard book={p.hit.book} prefix="result" />
        : p.hit.kind === "collection"
        ? (
          <Hit
            id={"collection-hit-" + p.hit.id}
            title={p.hit.item.name}
            note={plural(p.hit.item.count, "{n} title", "{n} titles")}
            art={p.hit.art}
            press={() => openSearchHit(p.hit)}
          />
        )
        : p.hit.kind === "person"
        ? (
          <PersonChip
            id={p.hit.id}
            name={p.hit.item.name}
            photo={p.hit.item.photo ?? undefined}
            note={roles(p.hit.item)}
            press={() => openSearchHit(p.hit)}
          />
        )
        : p.hit.kind === "episode"
        ? (
          <Hit
            id={"episode-hit-" + p.hit.id}
            title={p.hit.item.episode.title}
            note={p.hit.item.series.title + "  ·  S" + p.hit.item.season.number + " E" +
              p.hit.item.episode.number}
            art={p.hit.item.episode.still ?? landscape(p.hit.item.series)}
            press={() => openSearchHit(p.hit)}
          />
        )
        : (
          <Hit
            id={"song-hit-" + p.hit.id}
            title={p.hit.item.title}
            note={songArtist(p.hit.item) + "  ·  " + p.hit.item.album!.title}
            art={p.hit.item.album!.cover}
            press={() => openSearchHit(p.hit)}
          />
        )}
    </>
  );
}

export function Hit(p: { id: string; title: string; note: string; art?: Art; press: () => void }) {
  return (
    <Tap
      depth="raised"
      id={p.id}
      label={p.title + ", " + p.note}
      press={p.press}
      style={[
        row,
        {
          gap: 10,
          paddingLeft: 5,
          paddingRight: 15,
          height: 52,
          borderRadius: radius.round,
          backgroundColor: ink.surface,
        },
      ]}
    >
      <View
        style={{
          width: 42,
          height: 42,
          borderRadius: 21,
          borderCurve: curve(),
          overflow: "hidden",
        }}
      >
        <ArtView src={p.art} radius={21} />
      </View>
      <View style={{ gap: 2, maxWidth: 260 }}>
        <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{p.title}</Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{p.note}</Text>
      </View>
    </Tap>
  );
}
