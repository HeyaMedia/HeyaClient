import { failure, fixtures, request, type Schema, server, sessionVersion } from "./client";
import { artists, noteItem, type PageModel, refresh } from "./catalog";
import { type FacetPage, loadFacets, sampleFacets } from "./facets";
import type { FacetValue } from "./libraryQuery";
import type { Playable } from "../library";
import type { Album, Art, Artist } from "../model";
import { checkPlayback, endPlayback, playbackUrls } from "./files";
import { type ChapterRecord, chapterRecord, type ServerItem, serverItem } from "./itemRecords";
import { saveChapterProgress, saveProgress } from "./library";
import type { ListenRecorder } from "./songStore";
import type { PlaybackProfile, PlaybackSession } from "./types";
import { signal, untracked } from "nsh";

export type Analysis = Schema["TrackAnalysis"];
/**
 * A song's loudness over time, from 0 to 1, for the seek bar. The server reads
 * a new song first and asks to come back, so this asks again for a minute.
 */
export async function waveform(id: string, wanted: () => boolean): Promise<number[]> {
  for (let i = 0; i < 25 && wanted(); i++) {
    const shape = await request("GET", "/v1/items/{id}/waveform", { path: { id } });
    if (shape.ready) return shape.peaks.map((peak) => peak / 255);
    await new Promise((done) => setTimeout(done, 2500));
  }
  return [];
}
export const analysis = (id: string) => request("GET", "/v1/items/{id}/sonic", { path: { id } });
export type TrackFile = Schema["TrackFile"];
/** The files of a song and of its copies, with the one this account picked. */
export const trackFiles = (id: string) =>
  request("GET", "/v1/music/tracks/{id}/files", { path: { id } });
/** Picks the file that plays a song, on every device. Null follows the default again. */
export const chooseTrackFile = (id: string, file_id: string | null) =>
  file_id
    ? request("PUT", "/v1/music/tracks/{id}/file", { path: { id }, body: { file_id } })
    : request("DELETE", "/v1/music/tracks/{id}/file", { path: { id } });
export type SonicMatch = Schema["SimilarItem"];
export type ArtistCredit = Schema["Credit"];
export const artistCredits = (id: string) =>
  request("GET", "/v1/items/{id}/music-credits", { path: { id } });
export const findMusic = (text: string) => request("POST", "/v1/music/query", { body: { text } });
export const similar = (id: string) => request("GET", "/v1/items/{id}/similar", { path: { id } });

export const musicMixes = () => request("GET", "/v1/music/mixes");
/** The songs of a listed mix. One that the server made for this account goes by its ID. */
export const listedMixQueue = (option: Schema["MixOption"], limit = 50) =>
  request("GET", "/v1/music/queue", {
    query: { mix: option.mix, mix_id: option.mix === "made" ? option.id : undefined, limit },
  });

export type LibraryStation = Schema["LibraryStation"];
export const libraryStationQueue = (
  station: LibraryStation,
  options: { decade?: number; limit?: number } = {},
) => request("GET", "/v1/music/stations/queue", { query: { station, ...options } });

export type MusicMixSeed = Schema["MusicMixSeed"];
export const buildMixQueue = (seed: MusicMixSeed, limit?: number) =>
  request("POST", "/v1/music/mix", { body: { seed, limit } });

export type MixSeed = Schema["PreviewSeed"];
export type MixPreview = Schema["MixPreview"];
/** An ordered mix from up to ten seeds. Nothing plays or is saved yet. */
export const previewMix = (body: Schema["MixPreviewRequest"]) =>
  request("POST", "/v1/music/mix/preview", { body });

export type MusicLabelKind = Schema["MusicLabelKind"];
export const musicSeedOptions = (kind: MusicLabelKind, q?: string, limit?: number) =>
  request("GET", "/v1/music/seeds", { query: { kind, q, limit } });

export type MusicSearchGroup = "songs" | "albums" | "music" | "playlists";
export type MusicPlaylistHit = {
  id: string;
  name: string;
  count: number;
  /** Rules pick its songs. */
  smart?: boolean;
  cover?: Art;
};
export type MusicHit =
  & { id: string }
  & (
    | { kind: "songs"; song: Playable }
    | { kind: "albums"; artist: Artist; album: Album }
    | { kind: "music"; artist: Artist }
    | { kind: "playlists"; playlist: MusicPlaylistHit }
  );

export function musicHits(model: PageModel, group: MusicSearchGroup): MusicHit[] {
  const shelf = model.page?.search?.sections.find((section) => section.id === group)?.shelf;
  if (group === "playlists") {
    return (model.page?.search?.playlists?.items ?? []).map((
      { id, name, count, smart, cover_item_id },
    ) => ({
      kind: "playlists",
      id,
      playlist: {
        id,
        name,
        count,
        smart,
        cover: cover_item_id ? "/v1/items/" + cover_item_id + "/artwork/cover?w=320" : undefined,
      },
    }));
  }
  if (!shelf) return [];
  if (group === "songs") {
    return model.tracksOn(shelf).map((song) => ({ kind: "songs", id: song.id, song }));
  }
  if (group === "albums") {
    return model.albumsOn(shelf).map(({ artist, album }) => ({
      kind: "albums",
      id: album.id,
      artist,
      album,
    }));
  }
  return model.titlesOn(shelf).flatMap((artist) =>
    artist.kind === "artist" ? [{ kind: "music", id: artist.id, artist }] : []
  );
}

/** Include album tags that the catalog does not also attach to an artist. */
export interface MusicGenre extends FacetValue {
  of: "album" | "artist";
}
/** One step through the genres of the albums and of the artists, the largest first. Many stand on only one of
 * them. A genre can come again in a later step, so the reader drops what it already has. */
export async function musicGenres(
  libraryId: string | undefined,
  q: string,
  offset: number,
  limit = 60,
): Promise<{ values: MusicGenre[]; next: number | null }> {
  const pages: [MusicGenre["of"], FacetPage][] = fixtures()
    ? [["artist", await sampleFacets(artists(), "genre", q, offset, limit)]]
    : await Promise.all((["albums", "music"] as const).map(async (group) =>
      [
        group === "albums" ? "album" : "artist",
        await loadFacets(group, libraryId, "genre", q, offset, limit, "count"),
      ] as [MusicGenre["of"], FacetPage]
    ));
  const values = new Map<string, MusicGenre>();
  for (const [of, page] of pages) {
    for (const value of page.values) {
      if (!values.has(value.id)) values.set(value.id, { ...value, of });
    }
  }
  return {
    values: [...values.values()].sort((a, b) =>
      b.count - a.count || a.label.localeCompare(b.label)
    ),
    next: pages.some(([, page]) => page.next !== null) ? offset + limit : null,
  };
}

// Match the Symphonia features compiled into the native engine. It consumes
// a seekable byte stream and cannot open HLS playlists.
const profile = {
  containers: ["flac", "mp3", "mp4", "ogg", "wav", "aac", "aiff", "caf", "mkv", "webm"],
  video_codecs: [],
  audio_codecs: [
    "flac",
    "mp1",
    "mp2",
    "mp3",
    "aac",
    "alac",
    "vorbis",
    "opus",
    "pcm_s16le",
    "pcm_s24le",
    "pcm_s32le",
    "pcm_f32le",
    "pcm_f64le",
    "pcm_s16be",
    "pcm_s24be",
    "pcm_s32be",
    "pcm_u8",
  ],
  max_channels: 32,
  hdr: false,
  ten_bit: false,
  hls: false,
} satisfies PlaybackProfile;

/** What this device plays, and the largest bitrate for a song; 0 plays the original. */
export const songProfile = (kbps = 0) => ({
  ...profile,
  max_opus_channels: 2,
  ...(kbps ? { max_kbps: kbps } : {}),
});

export interface AudioIntent {
  item: string;
  intent: "start" | "resume";
  member?: string;
  context?: "queue";
  repeat?: "off" | "all" | "one";
}

interface AudioSelection extends Pick<Schema["AudioOrder"], "index" | "total"> {
  context: {
    kind: "album" | "audiobook" | "track" | "queue";
    id: string | null;
    purpose: "album_playback" | null;
    revision: string | null;
  };
  previous_id: string | null;
  next_id: string | null;
}

export interface AudioPlay
  extends
    AudioSelection,
    Pick<Schema["AudioPlay"], "file_id" | "position_ms" | "file_position_ms" | "audible"> {
  item: ServerItem;
  playback: PlaybackSession;
  chapter: ChapterRecord | null;
  loudness?: Schema["Loudness"] | null;
  gapless?: Schema["Gapless"] | null;
  quality?: Schema["AudioQuality"] | null;
}

export interface ActiveAudio extends AudioPlay {
  repeat: NonNullable<AudioIntent["repeat"]>;
  queueRevision?: string;
}

export const activeAudio = signal<ActiveAudio | null>(null);

function audioOrder(
  order: Schema["AudioOrder"],
): AudioSelection & Pick<Schema["AudioOrder"], "member"> {
  const { kind, id, purpose, revision } = order.context;
  if (kind !== "album" && kind !== "audiobook" && kind !== "track" && kind !== "queue") {
    throw new Error("The server returned an unknown audio playback order.");
  }
  return {
    context: {
      kind,
      id: id ?? null,
      purpose: purpose === "album_playback" ? purpose : null,
      revision: revision ?? null,
    },
    member: order.member,
    index: order.index,
    total: order.total,
    previous_id: order.previous_id ?? null,
    next_id: order.next_id ?? null,
  };
}

export function readAudioOrder(input: AudioIntent) {
  return request("POST", "/v1/play/audio/order", { body: input }).then(audioOrder);
}

/** No answer, or one that says to come back. Asking again later can work. */
export function serverAway(error: unknown) {
  const { kind, status, code } = failure(error);
  return code !== "transcoder_unavailable" &&
    (kind === "offline" || kind === "timeout" || kind === "busy" || kind === "unavailable" ||
      status === 502);
}

/** Why the server gives no stream for a song. */
export function audioPlayProblem(error: unknown): string {
  const { status, code, message } = failure(error);
  if (status === 409 && code === "rescan_required") {
    return "The audio file changed on the server. Try again once the library has been scanned.";
  }
  if (status === 503 && code === "transcoder_unavailable") {
    return "The server cannot convert this audio right now. Try again in a moment.";
  }
  if (status === 404) return "This audio is unavailable.";
  if (status === 422) {
    const reasons: Record<string, string> = {
      encrypted: "This audio file is encrypted.",
      missing_source: "The audio file for this title is missing.",
      not_playable: "No audio file for this title passed inspection.",
      invalid_stream: "The selected audio cannot play from this file.",
    };
    return reasons[code] ?? "This audio format cannot play on this device.";
  }
  return message;
}

/** The level of the server's own gain (`gain_db`), in LUFS. */
const SERVER_LUFS = -18;

/** The gain in dB for a loudness choice. A known peak caps it; without one it
 * never boosts more than the server's level would. Null when the server gives
 * no gain, as for bit-perfect playback. */
export function loudnessGain(
  loudness: Schema["Loudness"] | null | undefined,
  mode: "track" | "album" | "auto",
  target: number,
): number | undefined {
  if (loudness?.gain_db == null) return undefined;
  // The server's choice is already Automatic at its own level.
  if (mode === "auto" && target === SERVER_LUFS) return loudness.gain_db;
  const tagged = (level: Schema["Level"]) =>
    level.replay_gain_db ?? (level.r128_gain_db == null ? undefined : level.r128_gain_db + 5);
  const { track, album, measured } = loudness;
  const wantsAlbum = mode === "album" || mode === "auto" && loudness.mode === "album";
  const useAlbum = wantsAlbum && tagged(album) != null;
  const gain = useAlbum ? tagged(album) : tagged(track);
  let db: number;
  let limit: number;
  if (gain != null) {
    const peak = useAlbum ? album.peak ?? track.peak : track.peak;
    db = gain + target - SERVER_LUFS;
    limit = peak ? -20 * Math.log10(peak) : Math.max(gain, 0);
  } else if (measured) {
    db = target - measured.integrated_lufs;
    limit = -measured.true_peak_dbtp;
  } else return loudness.gain_db;
  return Math.max(-96, Math.min(60, db, limit));
}

export function audioContext(
  item: Pick<ServerItem, "kind" | "parent_id" | "album_playback">,
  gainDb?: number | null,
) {
  return {
    album: item.parent_id ?? undefined,
    albumPlayback: item.kind === "track" && item.album_playback === true,
    serverGain: true,
    gainDb: gainDb ?? undefined,
  };
}

/** The volume of a song that the server had not measured when it started. */
export async function readLoudness(item: string, quality?: number) {
  const { items } = await request("POST", "/v1/play/audio/prepare", {
    body: { items: [{ item_id: item }], profile: songProfile(quality) },
  });
  const loudness = items[0]?.loudness;
  return loudness?.gain_db == null ? undefined : loudness;
}

export function audioQuality(quality: AudioPlay["quality"]) {
  const source = quality?.source.label;
  const delivered = quality?.delivered.label;
  return source && delivered && source !== delivered
    ? source + " → " + delivered
    : source ?? delivered ?? "";
}

/** Counts rendered time from the native deck's position samples. */
export class ListenedTime {
  private last?: number;
  private at = 0;
  private total = 0;
  get sampling() {
    return this.last != null;
  }
  get ms() {
    return this.total;
  }

  sample(seconds: number, speed: number) {
    if (!Number.isFinite(seconds)) return;
    const now = Date.now();
    if (this.last != null && seconds > this.last) {
      const heard = (seconds - this.last) * 1000 / speed;
      // More than the time that passed is a late seek, which nobody heard.
      if (heard <= now - this.at + 2000) this.total += heard;
    }
    this.last = seconds;
    this.at = now;
  }

  // A seek, rate change, pause or stall ends this run of consecutive samples.
  interrupt() {
    this.last = undefined;
  }
}

const progressWrites = new Map<string, Promise<void>>();
export async function finishAudiobookSave(id: string, version: number) {
  // Let the retiring audio session register its final save before a reset takes a snapshot.
  await Promise.resolve();
  await progressWrites.get(version + "/" + id);
}
const inaccessible = (e: unknown) => [401, 403, 404].includes(failure(e).status);

export interface AudioPlayback {
  url: string;
  duration: number;
  chapter?: ChapterRecord;
  resolved: AudioPlay;
  /** The samples to drop from a smaller copy of the song. */
  trim?: { delaySamples?: number; paddingSamples?: number };
  check: () => Promise<boolean>;
  /** The server restarted and no longer knows this stream. Open the song again. */
  forgotten: () => boolean;
  update: (seconds: number, finished?: boolean, listenedMs?: number) => void;
  flush?: () => void;
  close: () => Promise<void>;
}

export async function playAudio(
  input: AudioIntent,
  options: {
    version: number;
    progressId: string;
    wanted: () => boolean;
    /** A smaller copy at this bitrate, in kbps; 0 plays the original. */
    quality?: number;
    /** Counts the play of a song on this device, instead of with its progress. */
    record?: (item: string, file: string) => ListenRecorder | undefined;
    /** Nobody waits for it, so the server takes time for the song's volume. */
    preload?: boolean;
  },
): Promise<AudioPlayback | undefined> {
  const { version, progressId, wanted, quality, preload } = options;
  await progressWrites.get(version + "/" + progressId);
  if (version !== untracked(sessionVersion) || !wanted()) return;
  const origin = untracked(server);
  const reply = await request("POST", "/v1/play/audio", {
    body: {
      ...input,
      preload,
      profile: songProfile(quality),
    },
  });
  const { file_id: fileId, playback: session } = reply;
  const current = () => version === untracked(sessionVersion);
  const chapter = reply.chapter ? chapterRecord(reply.chapter) : undefined;
  let resolved: AudioPlay;
  try {
    resolved = {
      ...reply,
      ...audioOrder(reply),
      item: serverItem(reply.item),
      chapter: chapter ?? null,
    };
  } catch (error) {
    if (current()) void endPlayback(session.id).catch(() => {});
    throw error;
  }
  const id = resolved.item.id;
  const progressKey = version + "/" + id;
  const urls = playbackUrls(origin, fileId, session, false);
  const duration = session.plan.duration_ms / 1000;
  const listen = resolved.item.kind === "track" ? options.record?.(id, fileId) : undefined;
  let closed = false;
  let revoked = false;
  let forgotten = false;
  let closing: Promise<void> | undefined;
  let lastSave = Date.now();
  let lastPlayedAt = resolved.item.last_played_at;
  let place: {
    unit: "ms";
    position: number;
    finished: boolean;
    observed_at: string;
    file_id?: string;
    playback_id?: string;
    listened_ms?: number;
  } | undefined;
  function save() {
    if (!place || revoked || !current()) return;
    const body = place;
    place = undefined;
    lastSave = Date.now();
    const write = (progressWrites.get(progressKey) ?? Promise.resolve()).then(async () => {
      if (!current() || revoked) return;
      try {
        if (chapter) {
          await saveChapterProgress(id, chapter.id, body.position, body.finished, body.observed_at);
        } else {
          const item = await saveProgress(id, body);
          if (current() && item) {
            noteItem(item);
            if (item.last_played_at && item.last_played_at !== lastPlayedAt) void refresh();
            lastPlayedAt = item.last_played_at;
          }
        }
      } catch {
        // The next report sends it, or a newer place.
        place ??= body;
      }
    });
    progressWrites.set(progressKey, write);
    void write.then(() => {
      if (progressWrites.get(progressKey) === write) progressWrites.delete(progressKey);
    });
  }
  function close() {
    if (!closed) listen?.close();
    closed = true;
    return closing ??= (async () => {
      await progressWrites.get(progressKey);
      save();
      await progressWrites.get(progressKey);
      if (!current()) return;
      try {
        await endPlayback(session.id);
      } catch (e) {
        if (!inaccessible(e)) throw e;
      }
    })().catch((e) => {
      closing = undefined;
      throw e;
    });
  }
  if (!current() || !urls) {
    void close().catch(() => {});
    if (!current()) return;
    throw new Error("Invalid playback response");
  }
  let trackedProgress = false;
  let finishedLast = false;
  const chapterEnd = chapter
    ? (chapter.duration_ms ?? Math.max(0, duration * 1000 - chapter.start_ms)) / 1000
    : duration;
  const trim = session.url.includes("/audio.m4a?")
    ? {
      delaySamples: reply.gapless?.delay_samples ?? undefined,
      paddingSamples: reply.gapless?.padding_samples ?? undefined,
    }
    : undefined;
  return {
    url: urls.url,
    duration,
    chapter,
    resolved,
    trim,
    forgotten: () => forgotten,
    async check() {
      if (closed || revoked || !current()) return false;
      if (forgotten) return true;
      try {
        await checkPlayback(session.id);
        return current() && !closed && !revoked;
      } catch (e) {
        if (failure(e).code === "playback_changed") {
          forgotten = true;
          return true;
        }
        if (!inaccessible(e)) throw e;
        revoked = true;
        return false;
      }
    },
    update(seconds, finished = false, listenedMs = 0) {
      if (closed || revoked || !Number.isFinite(seconds)) return;
      if (!trackedProgress && seconds === 0 && !finished) return;
      if (finishedLast && seconds >= chapterEnd - 1) return;
      trackedProgress = true;
      finishedLast = finished;
      listen?.update(seconds, finished, listenedMs);
      place = {
        unit: "ms",
        position: Math.max(
          0,
          Math.round((chapter && chapterEnd > 0 ? Math.min(chapterEnd, seconds) : seconds) * 1000),
        ),
        finished,
        observed_at: new Date().toISOString(),
        ...(!chapter && !listen
          ? {
            file_id: fileId,
            playback_id: session.id,
            listened_ms: Math.round(listenedMs),
          }
          : {}),
      };
      if (finished || Date.now() - lastSave >= 15000) save();
    },
    flush: chapter ? save : undefined,
    close,
  };
}

export type ArtistCatalog = Schema["ArtistCatalog"];
/** An artist's popular songs and releases, matched to the library. */
export const artistCatalog = (id: string) =>
  request("GET", "/v1/music/artists/{id}/catalog", { path: { id } });
