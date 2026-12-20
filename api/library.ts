import { beforeSignOut, failure, request, server, sessionVersion } from "./client";
import { noteItem, refresh } from "./catalog";
import { checkPlayback, endPlayback, playbackUrls, type PlayProfile, type TicketedRendition } from "./files";
import {
  changeQuality,
  changeTracks,
  discardNext,
  play,
  playNext,
  playProblem,
  renewPlay,
  trackLabel,
  type PlayRequest,
  type PlayResponse,
  type UpNext,
} from "./play";
import type { PlaybackQuality, SkipMarker } from "./types";
import { batch, signal, untracked, type Accessor } from "nsh";

export interface ServerItem {
  id: string;
  library_id: string;
  metadata_state?: string | null;
  artwork?: Partial<Record<"poster"|"cover"|"portrait"|"logo"|"backdrop"|"still",string>>;
  poster?: string | null;
  backdrop?: string | null;
  logo?: string | null;
  overview?: string | null;
  original_title?: string | null;
  tagline?: string | null;
  release_date?: string | null;
  runtime_minutes?: number | null;
  release_type?: "Album" | "EP" | "Single";
  quality?: string;
  pages?: number;
  rating?: number | null;
  ratings?: import("../model").Rating[];
  genres?: string[];
  details?: import("../model").Details & Pick<import("../model").ArtistDetails, "area" | "category"> & {
    collection?: { id: string; label: string } | string;
  };
  files?: MediaSource[];
  progress_at?: string | null;
  locator?: ReadingLocator | null;
  reader?: { file_id: string; format: "epub" | "pdf" | "cbz" } | null;
  continue_hidden?: boolean;
  parent_id?: string | null;
  /** Only tracks returned as an ordered album use album gain and gapless transitions. */
  album_playback?: boolean;
  parent_title?: string | null;
  series_title?: string | null;
  creator?: string | null;
  unit?: string | null;
  disc?: number | null;
  duration_ms?: number | null;
  playable?: boolean | null;
  has_lyrics?: boolean;
  play_count?: number;
  last_played_at?: string | null;
  kind: string;
  title: string;
  year?: number | null;
  number?: number | null;
  children: number;
  position?: number | null;
  finished?: boolean | null;
  /** When the item joined its library and when it was last watched, ISO 8601. */
  added_at?: string | null;
  viewed_at?: string | null;
  /** Such as "PG-13". */
  content_rating?: string | null;
  /** The best file's height, such as "2160p". */
  resolution?: string | null;
  /** Present only when true. */
  hdr?: boolean;
  dolby_vision?: boolean;
  hdr10_plus?: boolean;
  atmos?: boolean;
  /** The account's progress as the server decides it. Render these; never derive them. */
  watch_state?: "unwatched" | "in_progress" | "watched" | null;
  /** From 0 to 1. Null when the total is unknown. */
  progress_fraction?: number | null;
  /** Where Play resumes, in `unit`: zero for a finished item or a video below one second. */
  resume_position?: number | null;
  /** An episode's season number, beside its own `number`. */
  season?: number | null;
  /** A series or season: its available, finished and started episodes. */
  total_count?: number;
  watched_count?: number;
  started_count?: number;
  /** What Play starts for a series or season, even outside the loaded page. */
  next?: NextEpisode | null;
  /** An episode's neighbors in season and episode order, across seasons. */
  previous_id?: string | null;
  next_id?: string | null;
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

export interface ReadingLocator {
  href: string;
  progression: number;
}

export interface ChapterRecord {
  id: string;
  file_id: string;
  title: string;
  number: number;
  start_ms: number;
  duration_ms: number | null;
  resume_position: number;
  finished: boolean;
  progress_fraction: number | null;
}

export interface ChapterPage {
  items: ChapterRecord[];
  total: number;
  next_offset: number | null;
}

export function readChapters(id: string, offset: number, limit: number) {
  return request<ChapterPage>("GET", `/v1/items/${encodeURIComponent(id)}/chapters?offset=${offset}&limit=${limit}`);
}

/** "S1 E2" from the server's numbers, or "" when either is unknown. */
export const episodeCode = (r?: { season?: number | null; number?: number | null } | null) =>
  r?.season != null && r.number != null ? "S" + r.season + " E" + r.number : "";

export interface MediaSource {
  id: string;
  position: number;
  size_bytes: number;
  extension: string;
  available: boolean;
  markers: SkipMarker[];
  probe?: {
    format?: { duration?: string; bit_rate?: string };
    music?: { has_lyrics?: boolean; formats: string[]; tags: Record<string, string[]>; truncated: boolean };
    streams?: {
      index?: number;
      codec_type: string;
      codec_name: string;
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

export interface ServerDetail {
  item: ServerItem;
  sources: MediaSource[];
}

// Finish the last progress write before a reopened screen reads its position.
const pending = new Map<string, Promise<void>>();
const notice = signal({ session: -1, id: "", message: "" });
export function playbackNotice(id: string) {
  const n = notice();
  return n.session === sessionVersion() && n.id === id ? n.message : "";
}
/** Saves a progress observation and returns the item as the server now sees it. Send the
 * original `observed_at` on a retry: the server ignores an observation older than its own. */
export function saveProgress(id: string, body: {
  unit?: string;
  position: number;
  observed_at: string;
  file_id?: string;
  finished?: boolean;
  locator?: ReadingLocator;
  chapter_id?: string;
  /** Video: the play session that observed the position, which is relative to `file_id`. */
  playback_id?: string;
  /** Cumulative audible milliseconds on this track's session. */
  listened_ms?: number;
}) {
  return request<ServerItem>("PUT", "/v1/items/" + encodeURIComponent(id) + "/progress?return_item=true", body);
}
export type ReadingObservation = {
  unit: "chapter" | "page";
  position: number;
  observed_at: string;
  locator?: ReadingLocator;
  file_id?: string;
};
export function saveReading(id: string, observation: ReadingObservation) {
  const version = untracked(sessionVersion);
  const key = version + "/" + id;
  const write = (pending.get(key) ?? Promise.resolve()).then(async () => {
    if (version !== untracked(sessionVersion)) return;
    try {
      const item = await saveProgress(id, observation);
      if (version !== untracked(sessionVersion)) return;
      noteItem(item);
      notice.set({ session: version, id, message: "" });
    } catch {
      if (version === untracked(sessionVersion)) notice.set({ session: version, id, message: "Could not save your reading position." });
    }
  });
  pending.set(key, write);
  void write.then(() => {
    if (pending.get(key) === write) pending.delete(key);
  });
}
export async function serverDetail(id: string) {
  const version = untracked(sessionVersion);
  // NSH can mount the destination before it disposes the reader or player.
  // Let the departing screen register its final save before looking it up.
  await Promise.resolve();
  await Promise.all([pending.get(id), pending.get(version + "/" + id)]);
  if (version !== untracked(sessionVersion)) throw new Error("Session changed");
  return request<ServerDetail>("GET", "/v1/items/" + encodeURIComponent(id));
}

const chapterRevisions = signal<Record<string, number>>({});
export const chapterRevision = (id: string) => chapterRevisions()[sessionVersion() + "/" + id] ?? 0;
function chaptersChanged(id: string, version: number) {
  const key = version + "/" + id;
  chapterRevisions.update((all) => ({ ...all, [key]: (all[key] ?? 0) + 1 }));
}

export async function saveChapterProgress(id: string, chapter_id: string, position: number, finished: boolean, observed_at: string) {
  const version = untracked(sessionVersion);
  const book = await saveProgress(id, { unit: "ms", chapter_id, position, finished, observed_at });
  if (version !== untracked(sessionVersion)) return;
  noteItem(book);
  chaptersChanged(id, version);
}

export async function markAudiobook(id: string, finished: boolean, chapter_id?: string) {
  const version = untracked(sessionVersion);
  const item = await request<ServerItem & { changed?: number; undo?: string | null }>(
    "PUT", `/v1/items/${encodeURIComponent(id)}/watched?return_item=true`, { finished, chapter_id },
  );
  if (version !== untracked(sessionVersion)) return;
  noteItem(item);
  chaptersChanged(id, version);
  return item;
}

export async function undoAudiobook(id: string, undo: string) {
  const version = untracked(sessionVersion);
  const result = await request<{ restored: number; skipped: number }>("POST", `/v1/items/${encodeURIComponent(id)}/watched/undo`, { undo });
  if (version !== untracked(sessionVersion)) return;
  chaptersChanged(id, version);
  return result;
}

/** One accepted play response with its ticketed URLs. They stay in memory, out of history and the profile. */
export interface PlaySource extends PlayResponse {
  url: string;
  renditions: TicketedRendition[];
  subtitleUrl?: string;
  subtitleTitle?: string;
  subtitleLanguage?: string;
  /** Seconds: where to open the file, its length, where it starts in the work, and the work's length. */
  start: number;
  duration: number;
  offset: number;
  total: number;
}

/** A server playback. Transitions, renewals, track and version changes replace its source. */
export interface ServerPlayback {
  source: Accessor<PlaySource>;
  warning: Accessor<string>;
  /** A transition, track change or renewal is on its way. */
  busy: Accessor<boolean>;
  seekTarget: Accessor<number | undefined>;
  /** The server asked for a choice before the next episode: "confirm" (Still watching?) or "manual" (no countdown). */
  asked: Accessor<"confirm" | "manual" | null>;
  cancelNext: () => void;
  /** Reports the position in the playing file. `end` is true when the player reached the file's end. */
  update: (seconds: number, end?: boolean) => void;
  /** At the file's end: moves on to the next part, or to the next episode when the server allows it. False stops. */
  ended: () => boolean;
  /** Plays what the server offers next. `automatic` only when the player moves on by itself. */
  next: (automatic: boolean) => Promise<void>;
  /** Selects tracks by FFprobe index; -1 turns subtitles off. */
  setTracks: (audio: number | null, subtitle: number) => Promise<void>;
  /** A pending quality change keeps the accepted ticket alive until the candidate loads. */
  qualitySwitch?: Accessor<{ start: number; candidate?: PlaySource } | null>;
  setQuality?: (quality: PlaybackQuality, readPosition: () => number) => Promise<void>;
  qualityReady?: (id: string, error?: string) => void;
  /** Restarts a fragmented MP4 stream at `seconds` of the file, for a seek outside what it delivered. */
  restartAt: (seconds: number) => Promise<void>;
  playVersion: (file: string) => Promise<void>;
  /** Hears each new source, after a transition or a replacement. */
  onSource: (listener: (source: PlaySource) => void) => void;
  monitor: (stop: () => void) => void;
  close: () => Promise<void>;
}

const sourceOf = (origin: string, r: PlayResponse, hls: boolean): PlaySource | undefined => {
  const urls = playbackUrls(origin, r.file_id, r.playback, hls);
  if (!urls) return;
  const part = r.parts.find((p) => p.index === r.part_index);
  const subtitle = urls.subtitleUrl ? r.subtitle_tracks.find((t) => t.id === r.playback.plan.subtitle) : undefined;
  const duration = (part?.duration_ms ?? r.playback.plan.duration_ms) / 1000;
  return {
    ...r,
    ...urls,
    subtitleTitle: subtitle ? trackLabel(subtitle, "subtitles") : undefined,
    subtitleLanguage: subtitle?.language ?? undefined,
    start: r.part_position_ms / 1000,
    duration,
    offset: (part?.start_ms ?? 0) / 1000,
    total: r.duration_ms != null ? r.duration_ms / 1000 : duration,
  };
};
const asksToConfirm = (u: UpNext) =>
  !!u.requires_confirmation || (u.still_watching_after != null && (u.consecutive ?? 0) >= u.still_watching_after);

/** Starts a server playback through POST /v1/play. The server picks the file, the tracks and the start. */
export async function openPlay(choice: PlayRequest, profile: PlayProfile): Promise<ServerPlayback> {
  const origin = untracked(server);
  const version = untracked(sessionVersion);
  const current = () => untracked(sessionVersion) === version;
  const hls = profile.hls !== false;
  const web = profile.fragmented_mp4 === true;
  // The previous player's final write can land after the destination mounts.
  await Promise.resolve();
  await Promise.all(pending.values());
  const opened = await play(choice, profile);
  function checkedSource(answer: PlayResponse) {
    const next = sourceOf(origin, answer, hls);
    if (!next) throw new Error("Invalid playback response");
    return next;
  }
  let first: PlaySource;
  try {
    first = checkedSource(opened);
    if (!current()) throw new Error("Playback account changed");
  } catch (e) {
    if (opened.playback?.id && current()) void endPlayback(opened.playback.id).catch(() => {});
    throw e;
  }
  const source = signal(first);
  const warning = signal("");
  const busy = signal(false);
  const qualitySwitch = signal<{ start: number; candidate?: PlaySource } | null>(null);
  let finishQuality: ((error?: string) => void) | undefined;
  const asked = signal<"confirm" | "manual" | null>(null);
  const seekTarget = signal<number | undefined>(undefined);
  const listeners: ((s: PlaySource) => void)[] = [];
  const retired = new Set<string>();
  const ending = new Set<Promise<void>>();
  const shown = () => untracked(source);
  const owns = (s: PlaySource) => shown().playback.id === s.playback.id;
  const sameFile = (s: PlaySource) => shown().file_id === s.file_id && shown().item.id === s.item.id;
  const active = () => !closed && !revoked && current();
  let lastSave = Date.now();
  let time: number | undefined;
  let observed = "";
  let finished = false;
  let saved = false;
  let dirty = false;
  let closed = false;
  let revoked = false;
  let changing = false;
  let queued = 0;
  let operations = Promise.resolve();
  let closing: Promise<void> | undefined;
  let nextPending = false;
  let requestedSeek: { source: PlaySource; seconds: number } | undefined;
  let seekTask: Promise<void> | undefined;
  let renewalDue = Infinity;
  let expiresAt = Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let renewal: ReturnType<typeof setTimeout> | undefined;
  let stopPlayer: (() => void) | undefined;

  function notify(message: string) {
    if (!current() || closed) return;
    notice.set({ session: version, id: shown().item.id, message });
    warning.set(message);
  }
  function revoke() {
    if (revoked || closed) return;
    revoked = true;
    notify("Playback ended. The server closed the session or access changed.");
    stopPlayer?.();
  }
  function endOnce(id: string | undefined) {
    if (!id || retired.has(id) || !current()) return Promise.resolve();
    retired.add(id);
    const end = endPlayback(id).catch(() => {});
    ending.add(end);
    void end.then(() => ending.delete(end));
    return end;
  }
  function enqueue(run: () => Promise<void>) {
    if (!active()) return Promise.resolve();
    queued++;
    busy.set(true);
    operations = operations.then(async () => {
      if (!active()) return;
      try {
        await run();
      } catch (e) {
        if (active()) notify(playProblem(e, web).message);
      }
    }).finally(() => {
      changing = false;
      busy.set(--queued > 0);
    });
    return operations;
  }

  function save() {
    const s = shown();
    if (!dirty || time === undefined || revoked || !current() || retired.has(s.playback.id)) {
      return pending.get(s.item.id) ?? Promise.resolve();
    }
    dirty = false;
    saved = true;
    const id = s.item.id;
    const body = {
      unit: "ms",
      position: Math.max(0, Math.round(time * 1000)),
      observed_at: observed,
      playback_id: s.playback.id,
      file_id: s.file_id,
      ...(finished ? { finished: true } : {}),
    };
    const write = (pending.get(id) ?? Promise.resolve()).then(async () => {
      if (!current() || revoked || retired.has(body.playback_id)) return;
      try {
        const answer = await saveProgress(id, body);
        if (current()) noteItem(answer);
      } catch (e) {
        if (!owns(s) || retired.has(body.playback_id)) return;
        const status = failure(e).status;
        if (!closed && !changing && (status === 403 || status === 404) && Date.now() < expiresAt) return revoke();
        dirty = true;
        notify("Could not save your place. Check the server connection.");
      }
    });
    pending.set(id, write);
    void write.then(() => {
      if (pending.get(id) === write) pending.delete(id);
    });
    lastSave = Date.now();
    return write;
  }

  const at = () => Math.round((time ?? shown().start) * 1000);
  const again = (s: PlaySource, file: string): PlayRequest => ({
    item: s.item.id,
    intent: "resume",
    ...(choice.context ? { context: choice.context } : {}),
    file_id: file,
  });

  async function accept(old: PlaySource, answer: PlayResponse, consumed: boolean) {
    const id = answer.playback?.id;
    if (consumed && id && id !== old.playback.id) retired.add(old.playback.id);
    if (!active() || !owns(old)) {
      await endOnce(id);
      return;
    }
    let next: PlaySource;
    try {
      next = checkedSource(answer);
    } catch (e) {
      await endOnce(id);
      throw e;
    }
    if (id !== old.playback.id) void endOnce(old.playback.id);
    time = undefined;
    dirty = false;
    finished = false;
    batch(() => {
      if (old.item.id !== next.item.id || old.part_index !== next.part_index) asked.set(null);
      source.set(next);
      notify("");
    });
    schedule(next);
    for (const listener of listeners) listener(next);
  }

  async function renewAt(s: PlaySource, target: number) {
    let answer: PlayResponse;
    try {
      answer = await renewPlay(s.playback.id, target);
    } catch (e) {
      if (!active() || !owns(s)) return;
      const status = failure(e).status;
      if (status === 401) throw e;
      if (status === 403 || (status === 404 && Date.now() < expiresAt && !retired.has(s.playback.id))) {
        return revoke();
      }
      const selected = again(s, s.file_id);
      const audio = s.audio_tracks.find((track) => track.selected)?.id;
      if (audio != null) selected.audio_track = audio;
      selected.subtitle_track = s.subtitle_tracks.find((track) => track.selected)?.id ?? -1;
      const quality = s.playback.plan.quality;
      answer = await play(selected, quality ? { ...profile, quality } : profile);
      if (active() && owns(s) && answer.part_position_ms !== target) {
        const replacement = answer.playback.id;
        try {
          answer = await renewPlay(replacement, target);
          if (answer.playback.id !== replacement) retired.add(replacement);
        } catch (restartError) {
          await endOnce(replacement);
          throw restartError;
        }
      }
      await accept(s, answer, false);
      return;
    }
    await accept(s, answer, true);
  }

  function maintain(s: PlaySource) {
    return enqueue(async () => {
      if (!owns(s)) return;
      await save();
      if (!active()) return;
      changing = true;
      await renewAt(s, at());
    });
  }
  function schedule(s: PlaySource) {
    clearTimeout(renewal);
    const seconds = s.playback.expires_in_seconds;
    const delay = seconds > 0 && Number.isFinite(seconds) ? Math.max(1, Math.min(seconds - 60, seconds * 0.8)) * 1000 : Infinity;
    expiresAt = Number.isFinite(delay) ? Date.now() + seconds * 1000 : Infinity;
    renewalDue = Date.now() + delay;
    if (Number.isFinite(delay)) renewal = setTimeout(() => {
      if (!untracked(busy)) void maintain(s);
    }, delay);
  }
  async function check() {
    if (!active()) return;
    const s = shown();
    // The renewal and heartbeat timers can both be overdue after sleep.
    if (!untracked(busy)) {
      if (Date.now() >= renewalDue || retired.has(s.playback.id)) await maintain(s);
      else {
        try {
          await checkPlayback(s.playback.id);
        } catch (e) {
          const status = failure(e).status;
          if (active() && owns(s) && !changing && !retired.has(s.playback.id)) {
            if (Date.now() >= renewalDue || status === 410) await maintain(s);
            else if (status === 403 || status === 404) return revoke();
          }
        }
      }
    }
    if (active()) timer = setTimeout(check, 10000);
  }

  function cancelNext() {
    asked.set("manual");
  }
  function autoplay() {
    const u = shown().up_next;
    return u.action === "next_part" ||
      (u.action === "next_episode" && u.autoplay && !asksToConfirm(u) && !untracked(asked));
  }

  const playback: ServerPlayback = {
    source,
    warning,
    busy,
    asked,
    seekTarget,
    qualitySwitch,
    cancelNext,
    onSource: (listener) => listeners.push(listener),
    monitor(stop) {
      stopPlayer = stop;
      timer = setTimeout(check, 10000);
    },
    update(seconds, end = false) {
      if (!active() || changing || !Number.isFinite(seconds)) return;
      if (time === undefined && seconds === 0 && !end) return;
      const s = shown();
      if (finished && seconds >= s.duration - 1) return;
      time = seconds;
      observed = new Date().toISOString();
      finished = end && s.up_next.action !== "next_part";
      dirty = true;
      if ((end || Date.now() - lastSave >= 15000) && !retired.has(s.playback.id)) void save();
    },
    ended() {
      const go = autoplay();
      if (go) void playback.next(true);
      return go;
    },
    next(automatic) {
      if (nextPending || !active()) return Promise.resolve();
      const offered = shown();
      nextPending = true;
      return enqueue(async () => {
        if (!sameFile(offered) || (automatic && !autoplay())) return;
        await save();
        if (!active() || (automatic && !autoplay())) return;
        changing = true;
        let s = shown();
        async function advance() {
          await accept(s, await playNext(s.playback.id, automatic), true);
        }
        try {
          try {
            await advance();
          } catch (e) {
            if (failure(e).status !== 410 || !active()) throw e;
            await renewAt(s, at());
            if (!active() || !sameFile(offered) || (automatic && !autoplay())) return;
            s = shown();
            await advance();
          }
        } catch (e) {
          if (!active()) return;
          const { code } = failure(e);
          if (code === "confirmation_required") asked.set("confirm");
          else {
            cancelNext();
            if (code !== "autoplay_disabled") throw e;
          }
        }
      }).finally(() => { nextPending = false; });
    },
    setTracks(audio, subtitle) {
      const selected = shown();
      return enqueue(async () => {
        if (!sameFile(selected)) return;
        await save();
        if (!active()) return;
        changing = true;
        const s = shown();
        const change = await changeTracks(s.playback.id, audio, subtitle, at());
        if (change.replacement) {
          await accept(s, change.replacement, !change.reused);
        } else if (active() && owns(s) && change.reused) {
          source.set({
            ...s,
            playback: { ...s.playback, plan: change.plan },
            audio_tracks: change.audio_tracks,
            subtitle_tracks: change.subtitle_tracks,
            languages: change.languages,
            summary: change.summary,
          });
          notify("");
        }
      });
    },
    setQuality(quality, readPosition) {
      const offered = shown();
      if (untracked(busy) || quality === (offered.playback.plan.quality ?? "auto") ||
        !offered.playback.plan.quality_options?.some((option) => option.id === quality)) return Promise.resolve();
      return enqueue(async () => {
        if (!owns(offered)) return;
        await save();
        if (!active()) return;
        discardNext(offered.playback.id);
        const position = readPosition();
        const lastFrame = offered.duration > 0 ? Math.max(0, offered.duration - 0.1) : Infinity;
        const start = Math.max(0, Math.min(lastFrame, Number.isFinite(position) ? position : offered.start));
        changing = true;
        qualitySwitch.set({ start });
        notify("");
        let candidateId: string | undefined;
        let committed = false;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          const answer = await changeQuality(offered.playback.id, quality, Math.round(start * 1000));
          const id = answer.playback?.id;
          if (id && id !== offered.playback.id) candidateId = id;
          if (!active() || !owns(offered)) return;
          const candidate = checkedSource(answer);
          if (!candidateId || candidate.item.id !== offered.item.id || candidate.file_id !== offered.file_id ||
            candidate.part_index !== offered.part_index || candidate.playback.plan.quality !== quality) {
            throw new Error("The server returned a different playback or quality.");
          }
          await new Promise<void>((resolve, reject) => {
            finishQuality = (error) => error ? reject(new Error(error)) : resolve();
            timeout = setTimeout(() => finishQuality?.("The new stream took too long to start."), 20_000);
            qualitySwitch.set({ start, candidate });
          });
          if (!active() || !owns(offered)) return;
          await accept(offered, answer, false);
          committed = true;
          time = candidate.start;
          observed = new Date().toISOString();
          dirty = true;
        } catch (e) {
          if (active()) notify("Could not change video quality. " + playProblem(e, web).message);
        } finally {
          clearTimeout(timeout);
          finishQuality = undefined;
          qualitySwitch.set(null);
          if (!committed) void endOnce(candidateId);
        }
      });
    },
    qualityReady(id, error) {
      if (untracked(qualitySwitch)?.candidate?.playback.id === id) finishQuality?.(error);
    },
    restartAt(seconds) {
      if (!active()) return Promise.resolve();
      requestedSeek = { source: shown(), seconds };
      seekTarget.set(seconds);
      if (seekTask) return seekTask;
      const clearSeek = () => {
        seekTask = undefined;
        requestedSeek = undefined;
        seekTarget.set(undefined);
      };
      const task = enqueue(async () => {
        try {
          while (active() && requestedSeek) {
            const seek = requestedSeek;
            requestedSeek = undefined;
            if (!sameFile(seek.source)) continue;
            await save();
            if (!active()) return;
            changing = true;
            try {
              await renewAt(shown(), Math.max(0, Math.round(seek.seconds * 1000)));
            } catch (e) {
              if (!requestedSeek) throw e;
            }
          }
        } finally {
          clearSeek();
        }
      });
      seekTask = task;
      // The queue skips work after close or a revoked login.
      void task.then(() => { if (seekTask === task) clearSeek(); });
      return task;
    },
    playVersion(file) {
      const selected = shown();
      return enqueue(async () => {
        if (!sameFile(selected)) return;
        await save();
        if (!active()) return;
        changing = true;
        const s = shown();
        await accept(s, await play(again(s, file), profile), false);
      });
    },
    close() {
      if (closing) return closing;
      closed = true;
      finishQuality?.();
      clearTimeout(timer);
      clearTimeout(renewal);
      stopPlayer = undefined;
      closing = operations.then(async () => {
        await save();
        await endOnce(shown().playback.id);
        await Promise.all(ending);
        removeSignOutListener();
        if (saved && current()) void refresh();
      });
      return closing;
    },
  };
  const removeSignOutListener = beforeSignOut(playback.close);
  schedule(first);
  return playback;
}
