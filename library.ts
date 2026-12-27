import { later, number, said, t, tx } from "./i18n";
import { fullDate, month, monthDay, monthYear, shortDay } from "./i18n/dates";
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
import type { Audiobook, Podcast, PodcastEpisode, Station } from "./model";

export function cover(subject: Title) {
  switch (subject.kind) {
    case "artist":
      return subject.portrait ?? subject.albums[0]?.cover;
    case "book":
    case "podcast":
      return subject.cover;
    default:
      return subject.poster ?? subject.backdrop;
  }
}
export function landscape(subject: Title) {
  return ("backdrop" in subject && subject.backdrop) || cover(subject);
}
export function caption(subject: Title) {
  switch (subject.kind) {
    case "artist":
      return subject.genres[0] ?? t("Artist");
    case "podcast":
      return subject.publisher;
    case "book":
      return subject.author;
    default:
      return [subject.year, subject.kind === "anime" ? t("Anime") : subject.genres[0]].filter(
        Boolean,
      ).join("  ·  ");
  }
}
export const minutes = (
  m: number,
) => (m < 60
  ? t("{n} min", { n: m })
  : t("{hours}h {minutes}m", { hours: Math.floor(m / 60), minutes: m % 60 }));
export function time(seconds: number) {
  const pad = (v: number) => String(Math.floor(v)).padStart(2, "0");
  const h = Math.floor(seconds / 3600);
  return (h ? h + ":" + pad((seconds / 60) % 60) : String(Math.floor(seconds / 60))) + ":" +
    pad(seconds % 60);
}
/** "Dec 22, 2026", for table columns. */
export function shortDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return y && m && d ? shortDay(y, m - 1, d) : longDate(iso);
}
/** Formats a full or partial ISO date: `2024-02-27`, `2024-02`, or `2024`. */
export function longDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  // MusicBrainz writes an unknown year as "????".
  if (!y) return !m ? "" : d ? monthDay(m - 1, d) : month(m - 1);
  if (!m) return String(y);
  return d ? fullDate(y, m - 1, d) : monthYear(m - 1, y);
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
export const seasonName = (n: number) => (n ? t("Season {n}", { n }) : t("Specials"));
export const count = (n: number) =>
  n >= 1e6
    ? tx("million", "{n}M", { n: number(Number((n / 1e6).toFixed(1))) })
    : n >= 1e3
    ? tx("thousand", "{n}K", { n: Math.round(n / 1e3) })
    : String(n);
export const money = (n: number) =>
  n >= 1e9
    ? tx("billion dollars", "${n}B", { n: number(n / 1e9, 2) })
    : tx("million dollars", "${n}M", { n: Math.round(n / 1e6) });
export function score(r: Rating) {
  if (r.scale === 100) return r.source === "Rotten Tomatoes" ? r.value + "%" : String(r.value);
  return number(r.value, 1);
}
const languageNames: Record<string, string> = {
  eng: later("English"),
  jpn: later("Japanese"),
  dan: later("Danish"),
  kor: later("Korean"),
  fre: later("French"),
  fra: later("French"),
  ger: later("German"),
  deu: later("German"),
  spa: later("Spanish"),
  ita: later("Italian"),
  swe: later("Swedish"),
  nor: later("Norwegian"),
  fin: later("Finnish"),
  chi: later("Chinese"),
  zho: later("Chinese"),
  und: "",
  en: later("English"),
  ja: later("Japanese"),
  da: later("Danish"),
  ko: later("Korean"),
  fr: later("French"),
  de: later("German"),
  es: later("Spanish"),
  it: later("Italian"),
  sv: later("Swedish"),
  no: later("Norwegian"),
  nb: later("Norwegian"),
  nn: later("Norwegian"),
  fi: later("Finnish"),
  is: later("Icelandic"),
  nl: later("Dutch"),
  pt: later("Portuguese"),
  pl: later("Polish"),
  ru: later("Russian"),
  uk: later("Ukrainian"),
  cs: later("Czech"),
  sk: later("Slovak"),
  sl: later("Slovenian"),
  hr: later("Croatian"),
  sr: later("Serbian"),
  bg: later("Bulgarian"),
  ro: later("Romanian"),
  hu: later("Hungarian"),
  el: later("Greek"),
  tr: later("Turkish"),
  ar: later("Arabic"),
  he: later("Hebrew"),
  hi: later("Hindi"),
  th: later("Thai"),
  vi: later("Vietnamese"),
  id: "Indonesian",
  ms: later("Malay"),
  et: later("Estonian"),
  lv: later("Latvian"),
  lt: later("Lithuanian"),
  ca: later("Catalan"),
  zh: later("Chinese"),
  por: later("Portuguese"),
  dut: later("Dutch"),
  nld: later("Dutch"),
  pol: later("Polish"),
  rus: later("Russian"),
  ukr: later("Ukrainian"),
  cze: later("Czech"),
  ces: later("Czech"),
  slo: later("Slovak"),
  slk: later("Slovak"),
  slv: later("Slovenian"),
  hrv: later("Croatian"),
  srp: later("Serbian"),
  bul: later("Bulgarian"),
  rum: later("Romanian"),
  ron: later("Romanian"),
  hun: later("Hungarian"),
  gre: later("Greek"),
  ell: later("Greek"),
  tur: later("Turkish"),
  ara: later("Arabic"),
  heb: later("Hebrew"),
  hin: later("Hindi"),
  tam: later("Tamil"),
  tel: later("Telugu"),
  tha: later("Thai"),
  vie: later("Vietnamese"),
  ind: later("Indonesian"),
  may: later("Malay"),
  msa: later("Malay"),
  ice: later("Icelandic"),
  isl: later("Icelandic"),
  est: later("Estonian"),
  lav: later("Latvian"),
  lit: later("Lithuanian"),
  cat: later("Catalan"),
};
const englishName = (code: string) => languageNames[code.toLowerCase().split(/[-_]/)[0]!];
export const knownLanguage = (code: string): string | undefined => said(englishName(code));
/** The English name, for data that outlives a change of the program's language. */
export const languageKey = (code: string) => englishName(code) ?? code.toUpperCase();
/** A language's name from its code; a region after the code, as in "da-DK", is left out. */
export const languageName = (code: string) => knownLanguage(code) ?? code.toUpperCase();

export function seriesEpisodes(title: Series) {
  return title.seasons.flatMap((season) => season.episodes.map((episode) => ({ season, episode })));
}
function episodeName(title: Series, e: Episode) {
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
  /** Radio: the station a live stream belongs to. */
  station?: Station;
}
/** How long the items play in all. */
export const runtime = (items: Playable[]) =>
  minutes(Math.round(items.reduce((s, subject) => s + subject.duration, 0) / 60));
export function movieItem(
  title: ScreenTitle,
  episode?: Episode,
  file = title.files?.find((f) => f.available !== false) ?? title.files?.[0],
): Playable {
  const e = title.kind === "movie" ? undefined : episode ??
    seriesEpisodes(title).find((s) => s.episode.server?.playable !== false)?.episode ??
    title.seasons[0]?.episodes[0];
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
      : (title.kind === "movie" ? file?.minutes ?? title.minutes : e?.minutes ?? 0) * 60,
  };
}
/** Server tracks carry their own quality, including on mixed-format releases. */
export const trackQuality = (item: Playable) =>
  item.serverAudio ? item.serverAudio.quality : item.album?.quality;

/** Who performs a song. On a compilation, or a remix on the album of who made it, that is not the
 * artist of the album. Without credits, the album's artist has to do. */
export function performerOf(creator: string | null | undefined, artist: string | undefined) {
  const own = artist ?? "";
  // The server joins several with a comma. A guest beside the album's artist changes nothing here.
  return !creator || (own && `, ${creator}, `.includes(`, ${own}, `)) ? own : creator;
}
export const songArtist = (item: Playable) =>
  item.serverAudio?.kind === "track"
    ? performerOf(item.serverAudio.creator, item.artist?.title)
    : item.artist?.title ?? "";

/** The artists that a song leads to. An older server names performers without their pages. */
export function songArtists(item: Playable): { id: string; title: string }[] {
  const performers = item.serverAudio?.kind === "track" ? item.serverAudio.performers : undefined;
  return performers?.length ? performers : item.artist ? [item.artist] : [];
}
/** The one that stands for all of them: the album's own artist, or who is credited first. */
export const leadArtist = (item: Playable) => {
  const all = songArtists(item);
  return all.find((one) => one.id === item.artist?.id) ?? all[0];
};

export function albumQueue(artist: Artist, album: Album): Playable[] {
  return album.tracks.map((track) => ({
    id: [artist.id, album.id, track.id].join("/"),
    title: track.title,
    serverAudio: track.server,
    subtitle: performerOf(track.server?.creator, artist.title),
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
export function creditPerson(id: string, seen: Appearance[]): Person {
  return {
    id,
    name: seen[0]?.credit.name ?? id,
    photo: seen.find((a) => a.credit.photo)?.credit.photo,
    department: seen.some((a) => a.credit.character) ? "Acting" : seen[0]?.credit.job,
  };
}

/** "2 hr 5 min", from milliseconds. */
export const hoursOf = (ms: number) => {
  const all = Math.max(1, Math.round(ms / 60000));
  const hours = Math.floor(all / 60);
  return [
    hours ? t("{n} hr", { n: number(hours) }) : "",
    all % 60 || !hours ? t("{n} min", { n: all % 60 }) : "",
  ].filter(Boolean).join(" ");
};

const sizes = [
  later("{n} B"),
  later("{n} KB"),
  later("{n} MB"),
  later("{n} GB"),
  later("{n} TB"),
  later("{n} PB"),
];
/** A size as Finder writes it: 1 GB is 1,000,000,000 bytes. */
export function bytes(n?: number | null) {
  if (n === undefined || n === null) return "—";
  let v = n;
  let i = 0;
  while (v >= 1000 && i < sizes.length - 1) {
    v /= 1000;
    i++;
  }
  const digits = i > 0 && (v < 10 || (i > 2 && v < 100)) ? 1 : 0;
  return said(sizes[i], { n: number(Number(v.toFixed(digits))) }) ?? "";
}
/** "8 Mbit/s" or "320 kbit/s", from bits per second. */
export const bitrate = (bits?: number | null) =>
  !bits || !Number.isFinite(bits) || bits < 0
    ? ""
    : bits >= 1e6
    ? t("{n} Mbit/s", { n: number(Number((bits / 1e6).toFixed(1))) })
    : t("{n} kbit/s", { n: Math.round(bits / 1000) });
