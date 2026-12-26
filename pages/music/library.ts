// What the Artists, Albums and Songs pages share: their filters, order and look,
// kept on this device like those of the Movies and TV pages.
import { computed, untracked } from "nsh";
import {
  type FilterField,
  type LibraryLook,
  type LibraryOptions,
  type LibraryQuery,
} from "../../api/libraryQuery";
import {
  browseOptions,
  defaultLook,
  defaultQuery,
  type SortField,
  startsDescending,
} from "../../api/libraryQuery";
import { useLibrarySettings } from "../../api/librarySettings";
import { server, username } from "../../api/client";
import type { Schema } from "../../api/client";
import { current } from "../../store";
import { compact, gap, tileWidth } from "../../theme";

export type MusicGroup = "music" | "albums" | "songs";

export const sortedBy = (sort: SortField): LibraryQuery => ({
  ...defaultQuery(),
  sort,
  descending: startsDescending(sort),
});

/** Orders that say nothing about music, or that the server reads every file for. */
const leftOut = new Set<SortField>(["release", "progress", "resolution", "bitrate"]);
/** Orders the server knows for these lists but does not name in its options. */
const named: Record<MusicGroup, SortField[]> = {
  music: [],
  albums: ["artist"],
  songs: ["artist", "album"],
};

/** `genre` is the genre whose page this is. `moved` runs when other rows come. */
export function useMusicLibrary(group: MusicGroup, genre: string | undefined, moved: () => void) {
  const page = untracked(current);
  const key = untracked(() =>
    JSON.stringify([
      server(),
      username(),
      page.browse?.library_id,
      "music:" + group + (genre ? ":genre" : ""),
    ])
  );
  const settings = useLibrarySettings(page, key, {
    query: sortedBy(group !== "albums" ? "title" : genre ? "year" : "added"),
    look: { ...defaultLook(), mode: group === "songs" ? "details" : "posters" },
  });
  return {
    query: settings.query,
    look: settings.look,
    setLook: (look: LibraryLook) => settings.setLook(look),
    setQuery(next: LibraryQuery) {
      if (JSON.stringify(next) === JSON.stringify(untracked(settings.query))) return;
      moved();
      settings.setQuery(next);
    },
  };
}

/** What the Filters dialog offers. Artists have no year. */
const musicFields: FilterField[] = ["genre", "decade", "audio_codec"];

/** What the server offers for a music list, in the words of that list. */
export function musicOptions(
  offered: () => Schema["LibraryOptions"] | null | undefined,
  group: MusicGroup,
  genre?: string,
) {
  return computed((): LibraryOptions | undefined => {
    const all = browseOptions(offered());
    if (!all) return undefined;
    const sorts = all.sorts.filter((sort) => !leftOut.has(sort));
    // Servers before 0.1.6 take one filter at a time and do not name this one.
    const together = offered()!.fields.includes("played");
    return {
      ...all,
      fields: all.fields.filter((field) => !genre || field !== "genre"),
      filterFields: together
        ? musicFields.filter((field) =>
          offered()!.fields.includes(field) && !(genre && field === "genre") &&
          !(group === "music" && field === "decade")
        )
        : [],
      music: { years: together && group !== "music" },
      sorts: sorts.length ? [sorts[0], ...named[group], ...sorts.slice(1)] : [],
      types: [],
    };
  });
}

export const isFiltered = (query: LibraryQuery | undefined) =>
  !!query && (query.quick !== "all" || !!query.field || !!query.filters);

/** Square covers in a grid. `size` goes from 0, the smallest, to 1. */
export function coverGrid(available: number, size: number) {
  const scale = size <= 0.5 ? 0.68 + size * 0.64 : 1 + (size - 0.5) * 1.32;
  const columns = compact()
    ? size < 0.25 ? 3 : size > 0.75 ? 1 : 2
    : Math.max(2, Math.round(available / (190 * scale)));
  return {
    columns,
    tile: Math.floor(tileWidth(available, columns)),
    // The list shares its width out exactly, and a cover is as tall as its cell is wide.
    height: Math.ceil((available - (columns - 1) * gap()) / columns),
  };
}
