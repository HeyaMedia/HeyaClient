import type { AirDate, ArtistDetails, Credit, Details, Rating } from "../model";
import type { Schema } from "./client";
import type { SkipMarker } from "./types";

type ItemIdentity = "id" | "library_id" | "kind" | "title" | "children";

/** Library presentation fields. Tests can supply only the fields they exercise. */
export interface ServerItem extends
  Pick<Schema["Item"], ItemIdentity>,
  Partial<
    Omit<
      Schema["Item"],
      | ItemIdentity
      | "artwork"
      | "release_type"
      | "quality"
      | "pages"
      | "ratings"
      | "details"
      | "files"
      | "play_count"
      | "watch_state"
      | "total_count"
      | "watched_count"
      | "started_count"
      | "next"
    >
  > {
  artwork?: Partial<
    Record<"poster" | "cover" | "portrait" | "logo" | "backdrop" | "still", string>
  >;
  release_type?: "Album" | "EP" | "Single";
  /** The name of a song or album for people who do not read the script of its title. */
  known_as?: string | null;
  quality?: string;
  pages?: number;
  ratings?: Rating[];
  details?:
    & Details
    & Pick<ArtistDetails, "area" | "category">
    & { collection?: { id: string; label: string } | string };
  files?: MediaSource[];
  play_count?: number;
  /** The account's progress as the server decides it. Render these; never derive them. */
  watch_state?: "unwatched" | "in_progress" | "watched" | null;
  /** A series or season's available, finished and started episodes. */
  total_count?: number;
  watched_count?: number;
  started_count?: number;
  /** What Play starts for a series or season, even outside the loaded page. */
  next?: NextEpisode | null;
}

/** The server's pick for a series or season. `position` is the resume point. */
export interface NextEpisode {
  id: string;
  kind: string;
  title: string;
  season?: number | null;
  number?: number | null;
  position: number;
  unit: string;
  duration_ms?: number | null;
  file_id?: string | null;
  start_ms?: number | null;
  /** The server found a usable file for it. */
  playable?: boolean | null;
}

export type ChapterRecord = Schema["Chapter"] & {
  duration_ms: number | null;
  progress_fraction: number | null;
};

export function chapterRecord(chapter: Schema["Chapter"]): ChapterRecord {
  return {
    ...chapter,
    duration_ms: chapter.duration_ms ?? null,
    progress_fraction: chapter.progress_fraction ?? null,
  };
}

export interface MediaSource extends Omit<Schema["Source"], "probe"> {
  probe?: {
    format?: { duration?: string; bit_rate?: string };
    music?: {
      has_lyrics?: boolean;
      formats: string[];
      tags: Record<string, string[]>;
      truncated: boolean;
    };
    streams?: {
      index?: number;
      codec_type: string;
      codec_name: string;
      width?: number;
      height?: number;
      channels?: number;
      channel_layout?: string;
      sample_rate?: string;
      sample_fmt?: string;
      bits_per_sample?: number;
      bits_per_raw_sample?: string;
      bit_rate?: string;
      tags?: { language?: string; title?: string };
      disposition?: { attached_pic?: number };
    }[];
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const object = (value: unknown) => isRecord(value) ? value : undefined;

const text = (value: unknown) => typeof value === "string" ? value : undefined;
const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
const flag = (value: unknown) => typeof value === "boolean" ? value : undefined;

function list<T>(value: unknown, read: (entry: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return;
  const items: T[] = [];
  for (const entry of value) {
    const item = read(entry);
    if (item !== undefined) items.push(item);
  }
  return items;
}

function rating(value: unknown): Rating | undefined {
  const row = object(value);
  const source = text(row?.source);
  const score = number(row?.value);
  const scale = number(row?.scale);
  if (source !== undefined && score !== undefined && scale !== undefined) {
    return { source, value: score, scale, votes: number(row?.votes) };
  }
}

function credit(value: unknown): Credit | undefined {
  const row = object(value);
  if (typeof row?.person === "string" && typeof row.name === "string") {
    return {
      person: row.person,
      name: row.name,
      photo: text(row.photo),
      character: text(row.character),
      job: text(row.job),
    };
  }
}

function airDate(value: unknown): AirDate | undefined {
  const row = object(value);
  const season = number(row?.season);
  if (season !== undefined && typeof row?.title === "string" && typeof row.date === "string") {
    return { season, episode: number(row.episode), title: row.title, date: row.date };
  }
}

function sourceDetails(value: unknown): ServerItem["details"] {
  const row = object(value);
  if (!row) return;
  const collection = object(row.collection);
  const total = object(row.total);
  const airing = object(row.airing);
  const seasons = number(total?.seasons);
  const episodes = number(total?.episodes);
  const days = list(airing?.days, text);
  return {
    ...row,
    tagline: text(row.tagline),
    released: text(row.released),
    ratings: list(row.ratings, rating),
    cast: list(row.cast, credit),
    crew: list(row.crew, credit),
    studios: list(row.studios, text),
    keywords: list(row.keywords, text),
    clips: list(row.clips, (value) => {
      const clip = object(value);
      if (
        typeof clip?.id === "string" && typeof clip.title === "string" &&
        typeof clip.kind === "string"
      ) {
        return { id: clip.id, title: clip.title, kind: clip.kind, thumb: text(clip.thumb) };
      }
    }),
    related: list(row.related, (value) => {
      const item = object(value);
      if (typeof item?.id === "string" && typeof item.title === "string") {
        return {
          id: item.id,
          title: item.title,
          year: number(item.year),
          poster: text(item.poster),
          owned: text(item.owned),
        };
      }
    }),
    sites: list(row.sites, (value) => {
      const site = object(value);
      if (typeof site?.name === "string" && typeof site.url === "string") {
        return { name: site.name, url: site.url };
      }
    }),
    language: text(row.language),
    countries: list(row.countries, text),
    minutes: number(row.minutes),
    budget: number(row.budget),
    revenue: number(row.revenue),
    status: text(row.status),
    network: text(row.network),
    airing: airing && days
      ? {
        days,
        network: text(airing.network),
        time: text(airing.time),
        zone: text(airing.zone),
        last: airDate(airing.last),
        next: airDate(airing.next),
      }
      : undefined,
    total: seasons !== undefined && episodes !== undefined ? { seasons, episodes } : undefined,
    seasonInfo: list(row.seasonInfo, (value) => {
      const season = object(value);
      const index = number(season?.number);
      if (!season || index === undefined) return;
      return {
        number: index,
        title: text(season.title),
        year: number(season.year),
        poster: text(season.poster),
        count: number(season.count),
        episodes: list(season.episodes, (value) => {
          const episode = object(value);
          const index = number(episode?.number);
          if (index !== undefined && typeof episode?.title === "string") {
            return {
              number: index,
              title: episode.title,
              minutes: number(episode.minutes),
              aired: text(episode.aired),
              summary: text(episode.summary),
              still: text(episode.still),
            };
          }
        }),
      };
    }),
    area: text(row.area),
    category: text(row.category),
    collection: typeof collection?.id === "string" && typeof collection.label === "string"
      ? { id: collection.id, label: collection.label }
      : text(row.collection),
  };
}

function sourceProbe(value: unknown): MediaSource["probe"] {
  const row = object(value);
  if (!row) return;
  const format = object(row.format);
  const music = object(row.music);
  const tags = object(music?.tags);
  const formats = list(music?.formats, text);
  return {
    ...row,
    format: format &&
      { ...format, duration: text(format.duration), bit_rate: text(format.bit_rate) },
    music: music && formats && tags && typeof music.truncated === "boolean"
      ? {
        has_lyrics: flag(music.has_lyrics),
        formats,
        tags: Object.fromEntries(
          Object.entries(tags).map(([key, values]) => [
            key,
            list(values, text) ?? [],
          ]),
        ),
        truncated: music.truncated,
      }
      : undefined,
    streams: list(row.streams, (value) => {
      const stream = object(value);
      if (typeof stream?.codec_type !== "string" || typeof stream.codec_name !== "string") return;
      const tags = object(stream.tags);
      const disposition = object(stream.disposition);
      return {
        ...stream,
        codec_type: stream.codec_type,
        codec_name: stream.codec_name,
        index: number(stream.index),
        width: number(stream.width),
        height: number(stream.height),
        channels: number(stream.channels),
        channel_layout: text(stream.channel_layout),
        sample_rate: text(stream.sample_rate),
        sample_fmt: text(stream.sample_fmt),
        bits_per_sample: number(stream.bits_per_sample),
        bits_per_raw_sample: text(stream.bits_per_raw_sample),
        bit_rate: text(stream.bit_rate),
        tags: tags && { language: text(tags.language), title: text(tags.title) },
        disposition: disposition && { attached_pic: number(disposition.attached_pic) },
      };
    }),
  };
}

export function mediaSource(source: Schema["Source"]): MediaSource {
  return { ...source, probe: sourceProbe(source.probe) };
}

function marker(value: unknown): SkipMarker | undefined {
  const row = object(value);
  const kind = row?.kind;
  const origin = row?.origin;
  const start_ms = number(row?.start_ms);
  const end_ms = number(row?.end_ms);
  if (
    (kind === "intro" || kind === "recap" || kind === "credits" || kind === "preview") &&
    (origin === "chapter" || origin === "chromaprint" || origin === "online" ||
      origin === "blackframe") &&
    start_ms !== undefined && end_ms !== undefined
  ) {
    return { kind, origin, start_ms, end_ms };
  }
}

// Embedded files are untyped metadata. Validate their fields before converting the probe.
function fileSource(value: unknown): MediaSource | undefined {
  const row = object(value);
  const position = number(row?.position);
  const size_bytes = number(row?.size_bytes);
  if (
    typeof row?.id === "string" && typeof row.extension === "string" &&
    typeof row.available === "boolean" && position !== undefined && size_bytes !== undefined
  ) {
    return mediaSource({
      ...row,
      id: row.id,
      extension: row.extension,
      available: row.available,
      position,
      size_bytes,
      markers: list(row.markers, marker) ?? [],
    });
  }
}

/** Adapt API data to the library model shared by catalog, reading and playback. */
export function serverItem(value: Schema["Item"]): ServerItem {
  const { release_type, watch_state } = value;
  return {
    ...value,
    release_type: release_type === "Album" || release_type === "EP" || release_type === "Single"
      ? release_type
      : undefined,
    watch_state: watch_state === "unwatched" || watch_state === "in_progress" ||
        watch_state === "watched"
      ? watch_state
      : watch_state === null
      ? null
      : undefined,
    quality: value.quality ?? undefined,
    pages: value.pages ?? undefined,
    play_count: value.play_count ?? undefined,
    total_count: value.total_count ?? undefined,
    watched_count: value.watched_count ?? undefined,
    started_count: value.started_count ?? undefined,
    ratings: list(value.ratings, rating),
    details: sourceDetails(value.details),
    files: list(value.files, fileSource),
  };
}
