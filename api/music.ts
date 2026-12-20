import { failure, request, server, sessionVersion } from "./client";
import { noteItem, refresh } from "./catalog";
import { checkPlayback, endPlayback, playbackUrls } from "./files";
import { saveChapterProgress, saveProgress, type ChapterRecord, type ServerItem } from "./library";
import type { PlaybackProfile, PlaybackSession } from "./types";
import { signal, untracked } from "nsh";

export interface Analysis {
  bpm?: number | null;
  key?: string | null;
  waveform: number[];
  inference: { styles: { name: string; score: number }[] };
}
export const analysis = (id: string) => request<Analysis>("GET", "/v1/items/" + encodeURIComponent(id) + "/sonic");
export interface SonicMatch {
  id: string;
  title: string;
  score: number;
  reason?: string;
  approximate?: boolean;
}
export interface ArtistCredit { id: string; title: string; album: string; role: string }
export const artistCredits = (id: string) =>
  request<ArtistCredit[]>("GET", "/v1/items/" + encodeURIComponent(id) + "/music-credits");
export const findMusic = (text: string) =>
  request<{ ids: string[]; reason: string; approximate: boolean }>("POST", "/v1/music/query", { text });
export const similar = (id: string) =>
  request<SonicMatch[]>(
    "GET",
    "/v1/items/" + encodeURIComponent(id) + "/similar",
  );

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

export interface AudioIntent {
  item: string;
  intent: "start" | "resume";
  member?: string;
  context?: "queue";
  repeat?: "off" | "all" | "one";
}

interface AudioFormat {
  codec: string | null;
  sample_rate: number | null;
  bit_depth: number | null;
  channels: number | null;
  channel_layout?: string | null;
  bit_rate?: number | null;
  label: string | null;
}

interface AudioGain {
  replay_gain_db: number | null;
  r128_gain_db: number | null;
  peak: number | null;
}

export interface AudioPlay {
  item: ServerItem;
  file_id: string;
  playback: PlaybackSession;
  chapter: ChapterRecord | null;
  position_ms: number;
  file_position_ms: number;
  context: {
    kind: "album" | "audiobook" | "track" | "queue";
    id: string | null;
    purpose: "album_playback" | null;
    revision: string | null;
  };
  index: number;
  total: number;
  previous_id: string | null;
  next_id: string | null;
  loudness?: {
    mode: "album" | "track";
    gain_db: number | null;
    gain_source?: "original_mix" | "replay_gain" | "r128" | null;
    peak_limited?: boolean;
    measured?: { integrated_lufs: number; true_peak_dbtp: number };
    track: AudioGain;
    album: AudioGain;
  } | null;
  gapless?: { delay_samples: number | null; padding_samples: number | null } | null;
  quality?: { source: AudioFormat; delivered: AudioFormat; original_audio: boolean } | null;
}

export interface ActiveAudio extends AudioPlay {
  repeat: NonNullable<AudioIntent["repeat"]>;
  queueRevision?: string;
}

export const activeAudio = signal<ActiveAudio | null>(null);

export function readAudioOrder(input: AudioIntent) {
  return request<Pick<AudioPlay, "context" | "index" | "total" | "previous_id" | "next_id"> & { member: string }>(
    "POST", "/v1/play/audio/order", input,
  );
}

/** An audio start can fail before the desktop engine receives a stream. */
export function audioPlayProblem(error: unknown): { message: string; retry: boolean } {
  const { status, code, message } = failure(error);
  if (status === 409 && code === "rescan_required")
    return { message: "The audio file changed on the server. Try again once the library has been scanned.", retry: true };
  if (status === 503 && code === "transcoder_unavailable")
    return { message: "The server cannot convert this audio right now. Try again in a moment.", retry: true };
  if (status === 404) return { message: "This audio is unavailable.", retry: false };
  if (status === 422) {
    const reasons: Record<string, string> = {
      encrypted: "This audio file is encrypted.",
      missing_source: "The audio file for this title is missing.",
      not_playable: "No audio file for this title passed inspection.",
      invalid_stream: "The selected audio cannot play from this file.",
    };
    return { message: reasons[code] ?? "This audio format cannot play on this device.", retry: false };
  }
  return { message, retry: status === 0 || status >= 500 };
}

export function audioContext(item: Pick<ServerItem, "kind" | "parent_id" | "album_playback">, gainDb?: number | null) {
  return {
    album: item.parent_id ?? undefined,
    albumPlayback: item.kind === "track" && item.album_playback === true,
    serverGain: true,
    gainDb: gainDb ?? undefined,
  };
}

export function audioQuality(quality: AudioPlay["quality"]) {
  const source = quality?.source.label;
  const delivered = quality?.delivered.label;
  return source && delivered && source !== delivered ? source + " → " + delivered : source ?? delivered ?? "";
}

export function sourceQuality(play: AudioPlay) {
  const quality = play.quality;
  if (!quality) return "Source format unavailable";
  const format = (f: AudioFormat) => [f.codec?.toUpperCase(), f.bit_depth && `${f.bit_depth}-bit`,
    f.sample_rate && `${f.sample_rate} Hz`, f.channel_layout || (f.channels && `${f.channels} ch`),
    f.bit_rate && `${Math.round(f.bit_rate / 1000)} kbps`].filter(Boolean).join(" · ");
  const original = format(quality.source);
  return quality.original_audio ? `Original stream · ${original}` : `Server conversion · ${original} → ${format(quality.delivered)}`;
}

/** Counts rendered time from the native deck's position samples. */
export class ListenedTime {
  private last?: number;
  private total = 0;
  get sampling() { return this.last != null; }
  get ms() { return this.total; }

  sample(seconds: number, speed: number) {
    if (!Number.isFinite(seconds)) return;
    if (this.last != null && seconds > this.last) this.total += (seconds - this.last) * 1000 / speed;
    this.last = seconds;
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
  check: () => Promise<boolean>;
  update: (seconds: number, finished?: boolean, listenedMs?: number) => void;
  flush?: () => void;
  close: () => Promise<void>;
}

export async function playAudio(
  input: AudioIntent,
  options: { version: number; progressId: string; wanted: () => boolean; warn: (message: string) => void },
): Promise<AudioPlayback | undefined> {
  const { version, progressId, wanted, warn } = options;
  await progressWrites.get(version + "/" + progressId);
  if (version !== untracked(sessionVersion) || !wanted()) return;
  const origin = untracked(server);
  const resolved = await request<AudioPlay>("POST", "/v1/play/audio", {
    ...input,
    profile: { ...profile, max_opus_channels: 2 },
  });
  const { file_id: fileId, playback: session } = resolved;
  const id = resolved.item.id;
  const chapter = resolved.chapter ?? undefined;
  const current = () => version === untracked(sessionVersion);
  const progressKey = version + "/" + id;
  const urls = playbackUrls(origin, fileId, session, false);
  const duration = session.plan.duration_ms / 1000;
  let closed = false;
  let revoked = false;
  let closing: Promise<void> | undefined;
  let lastSave = Date.now();
  let lastPlayedAt = resolved.item.last_played_at;
  let place: {
    unit: "ms"; position: number; finished: boolean; observed_at: string;
    file_id?: string; playback_id?: string; listened_ms?: number;
  } | undefined;
  function save() {
    if (!place || revoked || !current()) return;
    const body = place;
    place = undefined;
    lastSave = Date.now();
    const write = (progressWrites.get(progressKey) ?? Promise.resolve()).then(async () => {
      if (!current() || revoked) return;
      try {
        if (chapter) await saveChapterProgress(id, chapter.id, body.position, body.finished, body.observed_at);
        else {
          const item = await saveProgress(id, body);
          if (current() && item) {
            noteItem(item);
            if (item.last_played_at && item.last_played_at !== lastPlayedAt) void refresh();
            lastPlayedAt = item.last_played_at;
          }
        }
        if (!closed) warn("");
      } catch {
        place ??= body;
        if (!closed && current() && !revoked) warn("Could not save your place. Check the server connection.");
      }
    });
    progressWrites.set(progressKey, write);
    void write.then(() => {
      if (progressWrites.get(progressKey) === write) progressWrites.delete(progressKey);
    });
  }
  function close() {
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
  const chapterEnd = chapter ? (chapter.duration_ms ?? Math.max(0, duration * 1000 - chapter.start_ms)) / 1000 : duration;
  return {
    url: urls.url,
    duration,
    chapter,
    resolved,
    async check() {
      if (closed || revoked || !current()) return false;
      try {
        await checkPlayback(session.id);
        return current() && !closed && !revoked;
      } catch (e) {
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
      place = {
        unit: "ms",
        position: Math.max(0, Math.round((chapter && chapterEnd > 0 ? Math.min(chapterEnd, seconds) : seconds) * 1000)),
        finished,
        observed_at: new Date().toISOString(),
        ...(!chapter ? {
          file_id: fileId,
          playback_id: session.id,
          listened_ms: Math.round(listenedMs),
        } : {}),
      };
      if (finished || Date.now() - lastSave >= 15000) save();
    },
    flush: chapter ? save : undefined,
    close,
  };
}
