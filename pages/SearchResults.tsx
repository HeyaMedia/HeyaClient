import { type JSX, Text, View } from "nsh";
import { Menu } from "nsh/base";
import type { DashboardBrowse, PageModel, SearchSection } from "../api/catalog";
import { TitleCard } from "../components/Cards";
import { ArtView, Tap } from "../components/Controls";
import { PersonChip } from "../components/Details";
import { Icon, type SymbolName } from "../components/Icon";
import { MenuRow, menuSurface } from "../components/Menu";
import { cover, landscape } from "../library";
import type { Art } from "../model";
import {
  openAlbum,
  openAudiobook,
  openEpisode,
  openLibrary,
  openPerson,
  openTitle,
} from "../store";
import { center, compact, fill, ink, popupGlass, radius, ring, row, type } from "../theme";
import { AlbumCard } from "./Music";
import { AudiobookCard } from "./Podcasts";

type ShelfRow<K extends "titlesOn" | "albumsOn" | "tracksOn" | "episodesOn"> = ReturnType<
  PageModel[K]
>[number];
type PersonHit = NonNullable<NonNullable<PageModel["page"]>["people"]>[number];
/** What tells people of one name apart: the title they are known for, and how many there are. */
const roles = (who: PersonHit) => {
  if (who.known && who.titles === 1) return who.known;
  const titles = who.titles + (who.titles === 1 ? " title" : " titles");
  return who.known ? who.known + "  ·  " + titles : titles;
};
type SearchHit =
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

const kinds = {
  movie: "Movie",
  tv: "Series",
  anime: "Anime",
  artist: "Artist",
  book: "Book",
  podcast: "Podcast",
};

function facts(hit: SearchHit): { kind: string; title: string; note?: string | number; art?: Art } {
  switch (hit.kind) {
    case "title": {
      const t = hit.item;
      return {
        kind: kinds[t.kind],
        title: t.title,
        note: t.kind === "book" ? t.author : "year" in t ? Number(t.year) || undefined : undefined,
        art: cover(t),
      };
    }
    case "album":
      return {
        kind: "Album",
        title: hit.item.album.title,
        note: [hit.item.artist.title, hit.item.album.year].filter(Boolean).join("  ·  "),
        art: hit.item.album.cover,
      };
    case "audiobook":
      return {
        kind: "Audiobook",
        title: hit.book.title,
        note: hit.book.author,
        art: hit.book.cover,
      };
    case "person":
      return {
        kind: "Person",
        title: hit.item.name,
        note: roles(hit.item),
        art: hit.item.photo ?? undefined,
      };
    case "collection":
      return {
        kind: "Collection",
        title: hit.item.name,
        note: hit.item.count + (hit.item.count === 1 ? " title" : " titles"),
        art: hit.art,
      };
    case "episode":
      return {
        kind: "Episode",
        title: hit.item.episode.title,
        note: hit.item.series.title + "  ·  S" + hit.item.season.number + " E" +
          hit.item.episode.number,
        art: hit.item.episode.still ?? landscape(hit.item.series),
      };
    case "track":
      return {
        kind: "Song",
        title: hit.item.title,
        note: [hit.item.artist?.title, hit.item.album?.title].filter(Boolean).join("  ·  "),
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

/** The best result, larger than the others and above them. Return opens it. */
export function TopResult(p: { hit: SearchHit }) {
  const it = () => facts(p.hit);
  const tall = () =>
    p.hit.kind === "collection" || (p.hit.kind === "title" && p.hit.item.kind !== "artist" &&
      p.hit.item.kind !== "podcast");
  const round = () =>
    p.hit.kind === "person" || (p.hit.kind === "title" && p.hit.item.kind === "artist");
  return (
    <View style={{ gap: 12 }}>
      <Text
        role="header"
        style={[type.mono, { fontSize: 12.5, letterSpacing: 2.4, color: ink.text }]}
      >
        TOP RESULT
      </Text>
      <Tap
        id="top-result"
        label={it().title + ", " + [it().kind, it().note].filter(Boolean).join(", ")}
        press={() => openSearchHit(p.hit)}
        style={[row, {
          gap: 20,
          padding: 14,
          paddingRight: 28,
          alignSelf: "flex-start",
          maxWidth: "100%",
          minWidth: compact() ? "100%" : 440,
          borderRadius: radius.card,
          backgroundColor: ink.surface,
        }]}
        hover={{ backgroundColor: ink.raised }}
      >
        <View
          style={{
            height: 132,
            aspectRatio: tall() ? 2 / 3 : p.hit.kind === "episode" ? 16 / 9 : 1,
          }}
        >
          <View
            style={[fill, center, {
              borderRadius: round() ? 66 : radius.art,
              backgroundColor: ink.raised,
            }]}
          >
            <Icon name={symbols[p.hit.kind] ?? "movie"} size={30} color={ink.muted} />
          </View>
          <ArtView src={it().art} radius={round() ? 66 : radius.art} />
        </View>
        <View style={{ gap: 6, flexShrink: 1, minWidth: 0 }}>
          <Text style={[type.mono, { color: ink.accent }]}>{it().kind.toUpperCase()}</Text>
          <Text style={[type.page, { fontSize: 26, lineHeight: 31, numberOfLines: 2 }]}>
            {it().title}
          </Text>
          {it().note
            ? <Text style={[type.meta, { fontSize: 14, numberOfLines: 2 }]}>{it().note}</Text>
            : null}
        </View>
      </Tap>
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
  const name = () => "Sort by " + label();
  return (
    <Menu
      accessibilityLabel={name()}
      align="end"
      focusVisibleStyle={ring()}
      style={{ borderRadius: radius.button }}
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
            borderRadius: radius.button,
            backgroundColor: ink.glass,
          }]}
        >
          <Icon name="sort" size={15} color={ink.secondary} />
          <Text style={[type.mono, { color: ink.text }]}>{label().toUpperCase()}</Text>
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

export function SearchHeading(p: { title: string; total: number; children?: JSX.Element }) {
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
        {p.title.toUpperCase()}
      </Text>
      <Text style={[type.mono, { color: ink.accent, fontSize: 12.5 }]}>
        {p.total.toLocaleString()}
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
            note={p.hit.item.count + (p.hit.item.count === 1 ? " title" : " titles")}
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
            note={p.hit.item.artist!.title + "  ·  " + p.hit.item.album!.title}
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
      <View style={{ width: 42, height: 42, borderRadius: 21, overflow: "hidden" }}>
        <ArtView src={p.art} radius={21} />
      </View>
      <View style={{ gap: 2, maxWidth: 260 }}>
        <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{p.title}</Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{p.note}</Text>
      </View>
    </Tap>
  );
}
