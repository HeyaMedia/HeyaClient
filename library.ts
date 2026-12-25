import { videos } from "./fixtures/screen";
import { artists } from "./fixtures/music";
import { books } from "./fixtures/reading";
import { podcasts } from "./fixtures/listening/podcasts";
import { stations } from "./fixtures/listening/stations";
import { audiobooks } from "./fixtures/listening/audiobooks";
import { people } from "./fixtures/people";
import type { ChapterRecord, ServerItem } from "./api/library";
import type {
  Album,
  Art,
  Artist,
  Credit,
  Episode,
  MediaFile,
  Person,
  Rating,
  ScreenTitle,
  Series,
  Title,
} from "./model";
import type { Audiobook, Chapter, Podcast, PodcastEpisode, Station } from "./model";

export { artists, audiobooks, books, podcasts, stations, videos };
export const movies = videos.filter((v) => v.kind === "movie");
export const shows = videos.filter((v): v is Series => v.kind !== "movie");
export const titles: Title[] = [...videos, ...artists, ...books, ...podcasts];
export const albums = artists
  .flatMap((artist) => artist.albums.map((album) => ({ album, artist })))
  .sort((a, b) => b.album.year - a.album.year);

export function cover(t: Title) {
  switch (t.kind) {
    case "artist":
      return t.portrait ?? t.albums[0]?.cover;
    case "book":
    case "podcast":
      return t.cover;
    default:
      return t.poster ?? t.backdrop;
  }
}
export function landscape(t: Title) {
  return ("backdrop" in t && t.backdrop) || cover(t);
}
export function caption(t: Title) {
  switch (t.kind) {
    case "artist":
      return t.genres[0] ?? "Artist";
    case "podcast":
      return t.publisher;
    case "book":
      return t.author;
    default:
      return [t.year, t.kind === "anime" ? "Anime" : t.genres[0]].filter(Boolean).join("  ·  ");
  }
}
export const minutes = (
  m: number,
) => (m < 60 ? m + " min" : Math.floor(m / 60) + "h " + (m % 60) + "m");
export function time(seconds: number) {
  const pad = (v: number) => String(Math.floor(v)).padStart(2, "0");
  const h = Math.floor(seconds / 3600);
  return (h ? h + ":" + pad((seconds / 60) % 60) : String(Math.floor(seconds / 60))) + ":" +
    pad(seconds % 60);
}
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
/** Formats a full or partial ISO date: `2024-02-27`, `2024-02`, or `2024`. */
/** "Dec 22, 2026", for table columns. */
export function shortDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return y && m && d ? `${months[m - 1].slice(0, 3)} ${d}, ${y}` : longDate(iso);
}
export function longDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  // MusicBrainz writes an unknown year as "????".
  if (!y) return !m ? "" : d ? `${months[m - 1]} ${d}` : months[m - 1];
  if (!m) return String(y);
  return d ? `${months[m - 1]} ${d}, ${y}` : `${months[m - 1]} ${y}`;
}
export function age(born: string, died?: string | null) {
  const at = died ? new Date(died + "T12:00:00") : new Date();
  const [y, m, d] = born.split("-").map(Number);
  const before = at.getMonth() + 1 < m || (at.getMonth() + 1 === m && at.getDate() < d);
  return at.getFullYear() - y - (before ? 1 : 0);
}
/** [1, 2, 3, 5] as "1–3, 5". */
export function ranges(numbers: number[]) {
  const runs: [number, number][] = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => a === b ? String(a) : a + (b === a + 1 ? ", " : "–") + b).join(", ");
}
/** "Season 2", or "Specials" for season 0. */
export const seasonName = (n: number) => (n ? "Season " + n : "Specials");
export const count = (n: number) =>
  n >= 1e6
    ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M"
    : n >= 1e3
    ? Math.round(n / 1e3) + "K"
    : String(n);
export const money = (n: number) =>
  "$" + (n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : Math.round(n / 1e6) + "M");
export function score(r: Rating) {
  if (r.scale === 100) return r.source === "Rotten Tomatoes" ? r.value + "%" : String(r.value);
  return r.value.toFixed(1);
}
const languageNames: Record<string, string> = {
  eng: "English",
  jpn: "Japanese",
  dan: "Danish",
  kor: "Korean",
  fre: "French",
  fra: "French",
  ger: "German",
  deu: "German",
  spa: "Spanish",
  ita: "Italian",
  swe: "Swedish",
  nor: "Norwegian",
  fin: "Finnish",
  chi: "Chinese",
  zho: "Chinese",
  und: "",
  en: "English",
  ja: "Japanese",
  da: "Danish",
  ko: "Korean",
  fr: "French",
  de: "German",
  es: "Spanish",
  it: "Italian",
  sv: "Swedish",
  no: "Norwegian",
  nb: "Norwegian",
  nn: "Norwegian",
  fi: "Finnish",
  is: "Icelandic",
  nl: "Dutch",
  pt: "Portuguese",
  pl: "Polish",
  ru: "Russian",
  uk: "Ukrainian",
  cs: "Czech",
  sk: "Slovak",
  sl: "Slovenian",
  hr: "Croatian",
  sr: "Serbian",
  bg: "Bulgarian",
  ro: "Romanian",
  hu: "Hungarian",
  el: "Greek",
  tr: "Turkish",
  ar: "Arabic",
  he: "Hebrew",
  hi: "Hindi",
  th: "Thai",
  vi: "Vietnamese",
  id: "Indonesian",
  ms: "Malay",
  et: "Estonian",
  lv: "Latvian",
  lt: "Lithuanian",
  ca: "Catalan",
  zh: "Chinese",
  por: "Portuguese",
  dut: "Dutch",
  nld: "Dutch",
  pol: "Polish",
  rus: "Russian",
  ukr: "Ukrainian",
  cze: "Czech",
  ces: "Czech",
  slo: "Slovak",
  slk: "Slovak",
  slv: "Slovenian",
  hrv: "Croatian",
  srp: "Serbian",
  bul: "Bulgarian",
  rum: "Romanian",
  ron: "Romanian",
  hun: "Hungarian",
  gre: "Greek",
  ell: "Greek",
  tur: "Turkish",
  ara: "Arabic",
  heb: "Hebrew",
  hin: "Hindi",
  tam: "Tamil",
  tel: "Telugu",
  tha: "Thai",
  vie: "Vietnamese",
  ind: "Indonesian",
  may: "Malay",
  msa: "Malay",
  ice: "Icelandic",
  isl: "Icelandic",
  est: "Estonian",
  lav: "Latvian",
  lit: "Lithuanian",
  cat: "Catalan",
};
export const knownLanguage = (code: string): string | undefined =>
  languageNames[code.toLowerCase().split(/[-_]/)[0]!];
/** A language's name from its code; a region after the code, as in "da-DK", is left out. */
export const languageName = (code: string) => knownLanguage(code) ?? code.toUpperCase();

export function seriesEpisodes(title: Series) {
  return title.seasons.flatMap((season) => season.episodes.map((episode) => ({ season, episode })));
}
export function episodeName(title: Series, e: Episode) {
  const part = title.seasons.find((s) => s.episodes.some((item) => item.id === e.id));
  return "S" + (part?.number ?? 1) + " E" + e.number + "  ·  " + e.title;
}
export interface Playable {
  /** Available only while a server video occupies the player. */
  serverVideo?: import("./api/library").ServerPlayback;
  /** Queue entries are catalog records. The engine requests tickets as it needs them. */
  serverAudio?: import("./api/library").ServerItem;
  serverChapter?: ChapterRecord;
  /** A catalog queue reference can name the book or episode instead of the player entry. */
  queueReference?: string;
  /** The file of the chosen edition. The server picks one without it. */
  editionFile?: string;
  /** Read more chapters at the end of the locally loaded book sequence. */
  continueChapters?: boolean;
  id: string;
  title: string;
  subtitle: string;
  image?: Art;
  duration: number;
  video?: ScreenTitle;
  episode?: Episode;
  file?: MediaFile;
  live?: boolean;
  /** Music: the artist and release a track belongs to. */
  artist?: Artist;
  album?: Album;
  /** Spoken audio: the show or audiobook an episode or chapter belongs to. */
  podcast?: Podcast;
  audiobook?: Audiobook;
  /** Chapter markers inside a podcast episode. */
  chapters?: Chapter[];
  /** Radio: the station a live stream belongs to. */
  station?: Station;
}
export function movieItem(
  title: ScreenTitle,
  episode?: Episode,
  file = title.files?.find((f) => f.available !== false) ?? title.files?.[0],
): Playable {
  const e = title.kind === "movie" ? undefined : (episode ??
    seriesEpisodes(title).find((s) => s.episode.server?.playable !== false)?.episode ??
    title.seasons[0]?.episodes[0]);
  const server = e?.server ?? title.server;
  const source = e?.files?.find((f) => f.available !== false) ?? file;
  const edition = title.kind === "movie" && (title.files?.length ?? 0) > 1
    ? file?.edition
    : undefined;
  return {
    id: e ? title.id + "/" + e.id : title.id,
    title: title.title,
    video: title,
    episode: e,
    file: source,
    subtitle: title.kind !== "movie" && e
      ? episodeName(title, e)
      : [caption(title), edition].filter(Boolean).join("  ·  "),
    image: e?.still ?? landscape(title),
    duration: server?.duration_ms
      ? server.duration_ms / 1000
      : (title.kind === "movie" ? (file?.minutes ?? title.minutes) : (e?.minutes ?? 0)) * 60,
  };
}
/** Server tracks carry their own quality, including on mixed-format releases. */
export const trackQuality = (item: Playable) =>
  item.serverAudio ? item.serverAudio.quality : item.album?.quality;

/** Every music track in the library, album by album. */
export const songs = (): Playable[] =>
  albums.flatMap(({ artist, album }) => albumQueue(artist, album));
export function albumQueue(artist: Artist, album: Album): Playable[] {
  return album.tracks.map((track) => ({
    id: [artist.id, album.id, track.id].join("/"),
    title: track.title,
    serverAudio: track.server,
    subtitle: artist.title,
    image: album.cover,
    duration: track.seconds,
    artist,
    album,
  }));
}
export function episodeItem(podcast: Podcast, episode: PodcastEpisode): Playable {
  return {
    id: episode.id,
    title: episode.title,
    subtitle: podcast.title,
    image: podcast.cover,
    duration: episode.minutes * 60,
    episode,
    podcast,
    chapters: episode.chapters,
  };
}
/** A show's episodes in the order they aired. */
export const episodeQueue = (podcast: Podcast) =>
  podcast.episodes.map((e) => episodeItem(podcast, e));
export function chapterQueue(book: Audiobook): Playable[] {
  return book.chapters.map((c) => ({
    id: c.id,
    title: c.title,
    subtitle: book.title + "  ·  " + book.author,
    image: book.cover,
    duration: c.seconds,
    audiobook: book,
  }));
}
export function audiobookChapter(
  book: Audiobook,
  record: ServerItem,
  chapter: ChapterRecord,
): Playable {
  return {
    id: chapter.id,
    title: chapter.title,
    subtitle: book.title + "  ·  " + book.author,
    image: book.cover,
    duration: (chapter.duration_ms ?? 0) / 1000,
    audiobook: book,
    serverAudio: record,
    serverChapter: chapter,
    continueChapters: true,
  };
}

/** The server's chapter selection can be outside the loaded list. */
export function nextAudiobookChapter(book: Audiobook, record?: ServerItem) {
  const next = record?.next;
  if (!record || !next?.file_id || next.start_ms == null) return;
  return audiobookChapter(book, record, {
    id: next.id,
    file_id: next.file_id,
    title: next.title,
    number: next.number ?? 0,
    start_ms: next.start_ms,
    duration_ms: next.duration_ms ?? null,
    resume_position: next.position,
    finished: false,
    progress_fraction: null,
  });
}
export function stationItem(station: Station): Playable {
  return {
    id: station.id,
    title: station.title,
    subtitle: station.now,
    duration: 0,
    live: true,
    image: station.cover,
    station,
  };
}
// A person's page lists their credits across the library. Catalogue
// biographies fill in the rest when the metadata service has one.
export interface Appearance {
  title: ScreenTitle;
  credit: Credit;
  /** Characters and jobs on this title, such as "Director, Writer". */
  roles: string[];
}
export function castIndex(items: ScreenTitle[]) {
  const appearances = new Map<string, Appearance[]>();
  for (const title of items) {
    for (const credit of [...(title.cast ?? []), ...(title.crew ?? [])]) {
      const list = appearances.get(credit.person) ?? [];
      const role = credit.character ?? credit.job ?? "";
      const seen = list.find((a) => a.title.id === title.id);
      if (seen) {
        if (role && !seen.roles.includes(role)) seen.roles.push(role);
      } else list.push({ title, credit, roles: role ? [role] : [] });
      appearances.set(credit.person, list);
    }
  }
  return appearances;
}
const appearances = castIndex(videos);
export const creditsOf = (id: string) => appearances.get(id) ?? [];
export function person(id: string): Person {
  return { ...creditPerson(id, creditsOf(id)), ...people.find((p) => p.id === id) };
}
export function creditPerson(id: string, seen: Appearance[]): Person {
  return {
    id,
    name: seen[0]?.credit.name ?? id,
    photo: seen.find((a) => a.credit.photo)?.credit.photo,
    department: seen.some((a) => a.credit.character) ? "Acting" : seen[0]?.credit.job,
  };
}

// Fold case and accents so "timothee" finds "Timothée".
const searchKey = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFKC")
    .toLowerCase()
    .trim();
const index = titles.map((title) => ({
  title,
  text: searchKey(
    [
      title.title,
      ...title.genres,
      ...(title.kind === "artist"
        ? title.albums.flatMap((a) => [a.title, ...a.tracks.map((t) => t.title)])
        : title.kind === "book"
        ? [title.author]
        : title.kind === "podcast"
        ? [title.publisher, ...title.episodes.map((e) => e.title)]
        : [...(title.cast ?? []), ...(title.crew ?? [])].flatMap((
          c,
        ) => [c.name, c.character ?? ""])),
    ].join(" "),
  ),
}));
export function find(query: string) {
  const words = searchKey(query).split(/\s+/);
  return index.filter((r) => words.every((w) => r.text.includes(w))).map((r) => r.title);
}
const everyone = [...appearances.keys()].map((id) => ({ id, text: searchKey(person(id).name) }));
/** People credited in the library whose names match, most credited first. */
export function findPeople(query: string) {
  const words = searchKey(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return everyone
    .filter((p) => words.every((w) => p.text.includes(w)))
    .map((p) => person(p.id))
    .sort((a, b) => creditsOf(b.id).length - creditsOf(a.id).length)
    .slice(0, 12);
}

/** "2 hr 5 min", from milliseconds. */
export const hoursOf = (ms: number) => {
  const all = Math.max(1, Math.round(ms / 60000));
  const hours = Math.floor(all / 60);
  return [
    hours ? hours.toLocaleString() + " hr" : "",
    all % 60 || !hours ? (all % 60) + " min" : "",
  ].filter(Boolean).join(" ");
};

/** A size as Finder writes it: 1 GB is 1,000,000,000 bytes. */
export function bytes(n?: number | null) {
  if (n === undefined || n === null) return "—";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let v = n;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  const digits = i > 0 && (v < 10 || (i > 2 && v < 100)) ? 1 : 0;
  return Number(v.toFixed(digits)) + " " + units[i];
}
/** "8 Mbit/s" or "320 kbit/s", from bits per second. */
export const bitrate = (bits?: number | null) =>
  !bits || !Number.isFinite(bits) || bits < 0
    ? ""
    : bits >= 1e6
    ? Number((bits / 1e6).toFixed(1)) + " Mbit/s"
    : Math.round(bits / 1000) + " kbit/s";
