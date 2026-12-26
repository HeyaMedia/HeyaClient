import { plural, t } from "../i18n";
import type { Schema } from "../api/client";
import { resolveTracks } from "../api/people";
import type { Playable } from "../library";
import { trackId } from "../store";
import type { PlayCell } from "./PlayBar";

export type AlbumEdition = Schema["AlbumEdition"];

/** "FLAC 24/96", or "MP3 44.1 kHz" where the depth says nothing. */
export function editionQuality(q: AlbumEdition["quality"]) {
  const codec = (q.codec ?? "").split(" / ")
    .map((c) => c.startsWith("pcm_") ? "PCM" : c.toUpperCase()).join(" / ");
  const rate = q.sample_rate ? String(q.sample_rate / 1000) : "";
  return [
    codec,
    q.lossless && q.bit_depth && rate ? q.bit_depth + "/" + rate : rate ? rate + " kHz" : "",
  ].filter(Boolean).join(" ");
}

export const editionKey = (e: AlbumEdition) => e.release_id ?? e.album_id;

/** The songs of an edition, each with the edition's own file. `known` saves reading them again. */
export async function editionTracks(edition: AlbumEdition, known: Playable[]) {
  const have = new Map(known.map((item) => [trackId(item), item]));
  const missing = edition.tracks.map((entry) => entry.track_id).filter((id) => !have.has(id));
  for (const item of missing.length ? await resolveTracks(missing) : []) {
    have.set(trackId(item), item);
  }
  return edition.tracks.flatMap((entry) => {
    const item = have.get(entry.track_id);
    return item ? [{ ...item, editionFile: entry.file_id }] : [];
  });
}

const count = (n: number) => plural(n, "{n} track", "{n} tracks");
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** What tells an edition apart from the others of its album: "Deluxe", "CD" or its length. */
export function editionName(e: AlbumEdition, album: string) {
  const title = plain(e.title);
  const same = title === plain(album);
  // "Album (Deluxe Edition)" says "Deluxe Edition"; another title says all of it.
  const added = !same && title.startsWith(plain(album) + " ")
    ? e.title.slice(album.length).replace(/^[\s:([\-–—]+|[\s)\]]+$/g, "")
    : same
    ? ""
    : e.title;
  const media = e.media === "Digital Media" ? t("Digital") : e.media ?? "";
  return [added || media, count(e.track_count)].filter(Boolean).join(", ");
}

/** The choice of an edition in the bar below an album's header. Nothing for a single one. */
export function editionCell(p: {
  album: string;
  editions: AlbumEdition[];
  /** The key of the edition that shows. */
  shown: string;
  /** The songs of the whole album, when that is not one edition. */
  whole: number;
  /** Without an edition: the whole album. */
  choose: (edition?: AlbumEdition) => void;
}): PlayCell | undefined {
  if (p.editions.length < 2) return undefined;
  const now = p.editions.find((e) => editionKey(e) === p.shown);
  const usual = t("Plays by default");
  return {
    id: "album-editions",
    label: t("Edition"),
    value: now ? editionName(now, p.album) : t("All editions"),
    note: now ? editionQuality(now.quality) : count(p.whole),
    items: [
      ...(p.whole
        ? [{
          id: "all",
          label: t("All editions"),
          note: [count(p.whole), usual].join("  ·  "),
          checked: !now,
        }]
        : []),
      ...p.editions.map((e) => ({
        id: editionKey(e),
        label: editionName(e, p.album),
        note: [e.year, e.label, editionQuality(e.quality), e.preferred && !p.whole ? usual : ""]
          .filter(Boolean).join("  ·  "),
        checked: e === now,
      })),
    ],
    choose: (id) => p.choose(p.editions.find((e) => editionKey(e) === id)),
  };
}
