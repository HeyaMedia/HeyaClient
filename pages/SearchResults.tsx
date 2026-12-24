import { type JSX, Text, View } from "nsh";
import { Menu, MenuItem } from "nsh/base";
import type { DashboardBrowse, PageModel, SearchSection } from "../api/catalog";
import { TitleCard } from "../components/Cards";
import { ArtView, Tap } from "../components/Controls";
import { PersonChip } from "../components/Details";
import { Icon } from "../components/Icon";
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
import { ink, radius, ring, row, type } from "../theme";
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
      popupStyle={{
        padding: 5,
        minWidth: 182,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.raised,
      }}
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
          <MenuItem
            testID={"sort-" + option().id}
            role="menuitemradio"
            accessibilityLabel={option().label}
            checked={p.selected === option().id}
            onSelect={() => p.choose(option().id)}
            style={[row, {
              gap: 8,
              minHeight: 44,
              paddingHorizontal: 10,
              borderRadius: radius.button,
            }]}
            hoverStyle={{ backgroundColor: ink.hover }}
            focusStyle={{ backgroundColor: ink.hover }}
          >
            <Text style={[type.label, { flex: 1 }]}>{option().label}</Text>
            {p.selected === option().id ? <Icon name="check" size={13} color={ink.accent} /> : null}
          </MenuItem>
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
