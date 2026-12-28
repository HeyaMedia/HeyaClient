import type { ImageAsset } from "nsh";

import type { ServerItem } from "./api/library";

export type Art = ImageAsset | string;

export interface Episode {
  server?: ServerItem;
  id: string;
  number: number;
  title: string;
  minutes: number;
  summary?: string;
  still?: Art;
  files?: MediaFile[];
  aired?: string;
}

export interface Season {
  server?: ServerItem;
  id: string;
  number: number;
  episodes: Episode[];
  title?: string;
  year?: number;
  poster?: Art;
  /** Episodes in the season according to the metadata service, held or not. */
  count?: number;
}

/** A provider score as the metadata service reports it. */
export interface Rating {
  source: string;
  value: number;
  scale: number;
  votes?: number;
}

/** A person credited on a title. The person ID is shared across titles. */
export interface Credit {
  person: string;
  name: string;
  photo?: Art;
  character?: string;
  job?: string;
}

/** A trailer or extra hosted on YouTube. The ID is the video key. */
export interface Clip {
  id: string;
  title: string;
  kind: string;
  thumb?: Art;
}

/** A recommended title. `owned` names the library title when the server has it. */
export interface Suggestion {
  id: string;
  title: string;
  year?: number;
  poster?: Art;
  owned?: string;
}

export interface Site {
  name: string;
  url: string;
}

export interface AirDate {
  season: number;
  episode?: number;
  title: string;
  date: string;
}

/** The TVmaze broadcast schedule: the regular slot and the nearest airings. */
export interface Airing {
  network?: string;
  days: string[];
  time?: string;
  zone?: string;
  last?: AirDate;
  next?: AirDate;
}

/** An audio or subtitle stream in a media file. */
export interface Stream {
  language: string;
  codec: string;
  channels?: string;
  title?: string;
  default?: boolean;
  forced?: boolean;
}

/** A playable file on the media server. Each edition of a title has its own file. */
export interface MediaFile {
  available?: boolean;
  id: string;
  edition?: string;
  minutes?: number;
  container: string;
  gigabytes: number;
  resolution: string;
  video: string;
  hdr?: string;
  audio: Stream[];
  subtitles: Stream[];
}

/** Metadata service fields shared by movies and series. */
export interface Details {
  tagline?: string;
  released?: string;
  ratings?: Rating[];
  cast?: Credit[];
  crew?: Credit[];
  studios?: string[];
  keywords?: string[];
  clips?: Clip[];
  related?: Suggestion[];
  sites?: Site[];
  language?: string;
  countries?: string[];
  minutes?: number;
  budget?: number;
  revenue?: number;
  status?: string;
  network?: string;
  airing?: Airing;
  total?: { seasons: number; episodes: number };
  seasonInfo?: (Omit<Season, "id" | "episodes"> & {
    episodes?: (Pick<Episode, "number" | "title"> & Partial<Omit<Episode, "id">>)[];
  })[];
}

interface Video {
  server?: ServerItem;
  id: string;
  title: string;
  year: number;
  genres: string[];
  summary: string;
  poster?: Art;
  backdrop?: Art;
  logo?: Art;
  rating?: string;
  /** The country that the age rating is from, such as "DK". */
  ratingCountry?: string;
  tagline?: string;
  released?: string;
  ratings?: Rating[];
  cast?: Credit[];
  crew?: Credit[];
  studios?: string[];
  keywords?: string[];
  clips?: Clip[];
  related?: Suggestion[];
  sites?: Site[];
  language?: string;
  countries?: string[];
  collection?: string;
  /** What the library lists this collection by. */
  collectionId?: string;
  files?: MediaFile[];
}

export type Movie = Video & { kind: "movie"; minutes: number; budget?: number; revenue?: number };
export type Series = Video & {
  kind: "tv" | "anime";
  seasons: Season[];
  status?: string;
  network?: string;
  airing?: Airing;
  total?: { seasons: number; episodes: number };
};
export type ScreenTitle = Movie | Series;

export interface Track {
  server?: ServerItem;
  id: string;
  title: string;
  seconds: number;
}

/** Metadata service fields for a release group, plus the server's best file quality. */
export interface AlbumDetails {
  released?: string;
  rating?: Rating;
  sites?: Site[];
  quality?: string;
}

export interface Album extends AlbumDetails {
  server?: ServerItem;
  id: string;
  title: string;
  year: number;
  type: "Album" | "EP" | "Single";
  cover?: Art;
  tracks: Track[];
}

/** An artist the metadata service relates to another. `owned` names a library artist. */
export interface ArtistRef {
  id: string;
  name: string;
  photo?: Art;
  owned?: string;
}

/** A release the metadata service knows and the library does not hold. */
export interface Release {
  id: string;
  title: string;
  date: string;
  cover?: Art;
}

export interface ArtistDetails {
  /** Moods as a source names them, apart from what Heya hears itself. */
  moods?: string[];
  category?: string;
  area?: string;
  begin?: string;
  fans?: number;
  listeners?: number;
  plays?: number;
  rating?: Rating;
  popular?: string[];
  similar?: ArtistRef[];
  discography?: { type: string; total: number; items: Release[] }[];
  sites?: Site[];
}

export interface Artist extends ArtistDetails {
  server?: ServerItem;
  id: string;
  kind: "artist";
  title: string;
  summary: string;
  genres: string[];
  portrait?: Art;
  backdrop?: Art;
  logo?: Art;
  /** The figure alone, cut out of its picture. */
  figure?: Art;
  /** Where the pictures come from, where a source wants to be named. */
  sources?: { name: string; url?: string | null }[];
  /** Where the summary comes from, and its language, such as "en". */
  textSource?: TextSource;
  textLanguage?: string;
  albums: Album[];
}

/** Who wrote a text. Some, such as Wikipedia, ask for the license beside it. */
export interface TextSource {
  name: string;
  url?: string | null;
  license?: string | null;
  license_url?: string | null;
}

/** Biography fields the metadata service returns once a person is looked up. */
export interface Person {
  id: string;
  name: string;
  photo?: Art;
  department?: string;
  born?: string;
  birthplace?: string;
  died?: string;
  bio?: string;
  aka?: string[];
}

export interface Book {
  server?: ServerItem;
  /** A granted source identifier, never a ticket. */
  serverFile?: string;
  serverItem?: string;
  id: string;
  kind: "book";
  title: string;
  author: string;
  year: number;
  genres: string[];
  summary: string;
  cover: Art;
  pages: number;
  excerpt: string;
  /** How the reader opens the book: `text` (the default) shows the excerpt alone. */
  format?: BookFormat;
  /** The book file's URL: `asset:/` for a sample shipped with the app. */
  file?: string;
}

/** A reader for each kind of book file: EPUB, PDF, a comic archive (CBZ), or the excerpt text. */
export type BookFormat = "epub" | "pdf" | "cbz" | "text";

export interface Podcast {
  id: string;
  kind: "podcast";
  title: string;
  publisher: string;
  genres: string[];
  summary: string;
  cover: Art;
  episodes: PodcastEpisode[];
  language?: string;
  /** How often new episodes arrive, such as "Weekly". */
  schedule?: string;
  website?: string;
}

/** A chapter marker inside an episode, from its start in seconds. */
export interface Chapter {
  title: string;
  start: number;
}

/** A podcast episode: its date is `aired`, its show notes `notes`. */
export interface PodcastEpisode extends Episode {
  notes?: string;
  chapters?: Chapter[];
}

export interface Station {
  id: string;
  title: string;
  genre: string;
  cover: Art;
  now: string;
  country?: string;
  language?: string;
  description?: string;
  /** A public stream URL. One without it cannot play. */
  stream?: string;
  codec?: string;
  bitrate?: number;
  /** Its ID in the public radio directory. */
  directory?: string;
  website?: string;
}

/** A spoken-word recording, with chapter boundaries in its audio files. */
export interface Audiobook {
  server?: ServerItem;
  id: string;
  title: string;
  author: string;
  reader: string;
  year?: number;
  language: string;
  genres: string[];
  summary: string;
  cover?: Art;
  /** The public-domain text the recording reads. */
  source?: string;
  chapters: AudiobookChapter[];
}

export interface AudiobookChapter {
  id: string;
  number: number;
  title: string;
  seconds: number;
  reader?: string;
}

/** The parts of the library with titles of their own pages. */
export type Domain = "Movies" | "TV" | "Books";
export type Title = ScreenTitle | Artist | Book | Podcast;
