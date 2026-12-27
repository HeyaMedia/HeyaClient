import { TELL_EVERY } from "./players";
import {
  beforeSignOut,
  failure,
  passes,
  report,
  request,
  type Schema,
  sessionVersion,
  way,
} from "./client";
import { noteItem, refreshPlayed } from "./catalog";
import { onPlaybackDoubt, playbackCheck } from "./events";
import {
  checkPlayback,
  endPlayback,
  playbackUrls,
  type PlayProfile,
  type TicketedRendition,
} from "./files";
import {
  type ChapterRecord,
  chapterRecord,
  type MediaSource,
  mediaSource,
  type ServerItem,
  serverItem,
} from "./itemRecords";
import {
  changeQuality,
  changeTracks,
  discardNext,
  play,
  playNext,
  playPrevious,
  playProblem,
  type PlayRequest,
  type PlayResponse,
  renewPlay,
  trackLabel,
  type UpNext,
} from "./play";
import type { PlaybackQuality } from "./types";
import { type Accessor, batch, signal, untracked } from "nsh";
import { t } from "../i18n";

export {
  type ChapterRecord,
  chapterRecord,
  type MediaSource,
  type NextEpisode,
  type ServerItem,
  serverItem,
} from "./itemRecords";

export type ReadingLocator = Schema["Locator"];

export type ChapterPage = Omit<Schema["ChapterPage"], "items"> & {
  items: ChapterRecord[];
  next_offset: number | null;
};

export async function readChapters(
  id: string,
  offset: number,
  limit: number,
): Promise<ChapterPage> {
  const page = await request("GET", "/v1/items/{id}/chapters", {
    path: { id },
    query: { offset, limit },
  });
  return { ...page, items: page.items.map(chapterRecord), next_offset: page.next_offset ?? null };
}

/** "S1 E2" from the server's numbers, or "" when either is unknown. */
export const episodeCode = (r?: { season?: number | null; number?: number | null } | null) =>
  r?.season != null && r.number != null ? "S" + r.season + " E" + r.number : "";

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
export async function saveProgress(id: string, body: Schema["Progress"] & { observed_at: string }) {
  const item = await report("/v1/items/{id}/progress", {
    path: { id },
    query: { return_item: true },
    body,
  });
  if (!item) throw new Error(t("Missing progress response"));
  return serverItem(item);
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
      if (version === untracked(sessionVersion)) {
        notice.set({ session: version, id, message: t("Could not save your reading position.") });
      }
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
  if (version !== untracked(sessionVersion)) throw new Error(t("Session changed"));
  const detail = await request("GET", "/v1/items/{id}", { path: { id } });
  return {
    ...detail,
    item: serverItem(detail.item),
    sources: detail.sources.map(mediaSource),
  } satisfies ServerDetail;
}

const chapterRevisions = signal<Record<string, number>>({});
export const chapterRevision = (id: string) => chapterRevisions()[sessionVersion() + "/" + id] ?? 0;
function chaptersChanged(id: string, version: number) {
  const key = version + "/" + id;
  chapterRevisions.update((all) => ({ ...all, [key]: (all[key] ?? 0) + 1 }));
}

export async function saveChapterProgress(
  id: string,
  chapter_id: string,
  position: number,
  finished: boolean,
  observed_at: string,
) {
  const version = untracked(sessionVersion);
  const book = await saveProgress(id, {
    unit: "ms",
    chapter_id,
    position,
    finished,
    observed_at,
  });
  if (version !== untracked(sessionVersion)) return;
  noteItem(book);
  chaptersChanged(id, version);
}

export async function markAudiobook(id: string, finished: boolean, chapter_id?: string) {
  const version = untracked(sessionVersion);
  const result = await request("PUT", "/v1/items/{id}/watched", {
    path: { id },
    query: { return_item: true },
    body: { finished, chapter_id },
  });
  if (version !== untracked(sessionVersion)) return;
  if (!result) throw new Error(t("Missing watched response"));
  const item = { ...serverItem(result), changed: result.changed, undo: result.undo };
  noteItem(item);
  chaptersChanged(id, version);
  return item;
}

export async function undoAudiobook(id: string, undo: string) {
  const version = untracked(sessionVersion);
  const result = await request("POST", "/v1/items/{id}/watched/undo", {
    path: { id },
    body: { undo },
  });
  if (version !== untracked(sessionVersion)) return;
  chaptersChanged(id, version);
  return result;
}

/** One accepted play response with its ticketed URLs. They stay in memory, out of history and the profile. */
export interface PlaySource extends PlayResponse {
  url: string;
  renditions: TicketedRendition[];
  subtitleUrl?: string;
  styled?: { url: string; fontsUrl: string };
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
  /** The current episode reached its end and has a next episode. */
  episodeEnded?: Accessor<boolean>;
  /** Clears episode completion when the viewer resumes or seeks. */
  resumeEpisode?: () => void;
  /** Advances to the next part at EOF. False leaves the player on the current item. */
  ended: () => boolean;
  /** Plays what the server offers next. `automatic` only when the player moves on by itself. */
  next: (automatic: boolean) => Promise<void>;
  /** Plays the episode before this one. */
  previous?: () => Promise<void>;
  /** Selects tracks by FFprobe index; -1 turns subtitles off. */
  setTracks: (audio: number | null, subtitle: number) => Promise<void>;
  /** A pending quality change keeps the accepted ticket alive until the candidate loads. */
  qualitySwitch?: Accessor<{ candidate?: PlaySource } | null>;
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
  const subtitle = urls.subtitleUrl
    ? r.subtitle_tracks.find((entry) => entry.id === r.playback.plan.subtitle)
    : undefined;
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
  !!u.requires_confirmation ||
  (u.still_watching_after != null && (u.consecutive ?? 0) >= u.still_watching_after);

/** Starts a server playback through POST /v1/play. The server picks the file, the tracks and the start. A preview saves no position. */
export async function openPlay(
  choice: PlayRequest,
  profile: PlayProfile,
  preview = false,
  stop?: AbortSignal,
): Promise<ServerPlayback> {
  const origin = untracked(way);
  const version = untracked(sessionVersion);
  const current = () => untracked(sessionVersion) === version;
  const hls = profile.hls !== false;
  const web = profile.fragmented_mp4 === true;
  // The previous player's final write can land after the destination mounts.
  await Promise.resolve();
  await Promise.all(pending.values());
  const opened = await play(choice, profile, stop);
  function checkedSource(answer: PlayResponse) {
    const next = sourceOf(origin, answer, hls);
    if (!next) throw new Error(t("Invalid playback response"));
    return next;
  }
  let first: PlaySource;
  try {
    first = checkedSource(opened);
    if (!current()) throw new Error(t("Playback account changed"));
  } catch (e) {
    if (opened.playback?.id && current()) void endPlayback(opened.playback.id).catch(() => {});
    throw e;
  }
  const source = signal(first);
  const warning = signal("");
  const busy = signal(false);
  const qualitySwitch = signal<{ candidate?: PlaySource } | null>(null);
  let finishQuality: ((error?: string) => void) | undefined;
  const asked = signal<"confirm" | "manual" | null>(null);
  const endedEpisode = signal<string | null>(null);
  const seekTarget = signal<number | undefined>(undefined);
  const listeners: ((s: PlaySource) => void)[] = [];
  const retired = new Set<string>();
  const ending = new Set<Promise<void>>();
  const shown = () => untracked(source);
  const owns = (s: PlaySource) => shown().playback.id === s.playback.id;
  const sameFile = (s: PlaySource) =>
    shown().file_id === s.file_id && shown().item.id === s.item.id;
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
  function revoke(why = t("Playback ended. The server closed the session or access changed.")) {
    if (revoked || closed) return;
    revoked = true;
    notify(why);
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

  const saveWarning = t("Could not save your place. Check the server connection.");
  function save() {
    const s = shown();
    if (
      preview || !dirty || time === undefined || revoked || !current() || retired.has(s.playback.id)
    ) {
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
        if (active() && owns(s) && untracked(warning) === saveWarning) notify("");
      } catch (e) {
        if (!owns(s) || retired.has(body.playback_id)) return;
        const status = failure(e).status;
        if (!closed && !changing && (status === 403 || status === 404) && Date.now() < expiresAt) {
          return revoke();
        }
        dirty = true;
        notify(saveWarning);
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

  /** The session ran out, or the server restarted and knows it no more. */
  const forgotten = (e: unknown) => {
    const { status, code } = failure(e);
    return status === 410 || code === "playback_changed";
  };
  /** Starts the same file anew, with its tracks and quality. */
  function anew(s: PlaySource) {
    const selected = again(s, s.file_id);
    const audio = s.audio_tracks.find((track) => track.selected)?.id;
    if (audio != null) selected.audio_track = audio;
    selected.subtitle_track = s.subtitle_tracks.find((track) => track.selected)?.id ?? -1;
    const quality = s.playback.plan.quality;
    return play(selected, quality ? { ...profile, quality } : profile);
  }
  /** Goes to another episode. When the server forgot the session, a new one that nobody sees
   * leads there: opening the old episode again would hold the player at its end. */
  async function move(
    s: PlaySource,
    go: (playback: string) => Promise<PlayResponse>,
    wanted: () => boolean,
  ) {
    try {
      return await accept(s, await go(s.playback.id), true);
    } catch (e) {
      if (!forgotten(e) || !active()) throw e;
    }
    // Renewing keeps the order of the episodes. A server that restarted cannot.
    const between = (await renewPlay(s.playback.id, at()).catch((e) => {
      if (!forgotten(e) || !active()) throw e;
      return anew(s);
    })).playback.id;
    if (!wanted()) return endOnce(between);
    let answer: PlayResponse;
    try {
      answer = await go(between);
    } catch (e) {
      await endOnce(between);
      throw e;
    }
    await accept(s, answer, true);
  }
  async function renewAt(s: PlaySource, target: number) {
    let answer: PlayResponse;
    try {
      answer = await renewPlay(s.playback.id, target);
    } catch (e) {
      if (!active() || !owns(s)) return;
      const status = failure(e).status;
      if (status === 401) throw e;
      if (
        status === 403 || (status === 404 && Date.now() < expiresAt && !retired.has(s.playback.id))
      ) {
        return revoke();
      }
      answer = await anew(s);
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
    const delay = seconds > 0 && Number.isFinite(seconds)
      ? Math.max(1, Math.min(seconds - 60, seconds * 0.8)) * 1000
      : Infinity;
    expiresAt = Number.isFinite(delay) ? Date.now() + seconds * 1000 : Infinity;
    renewalDue = Date.now() + delay;
    if (Number.isFinite(delay)) {
      renewal = setTimeout(() => {
        if (!untracked(busy)) void maintain(s);
      }, delay);
    }
  }
  let doubted = false;
  /** When the server was last asked, or said that the stream runs. */
  let lastAsked = Date.now();
  /** The timer comes in time to renew the stream, and soon after the connection is gone. */
  const nextCheck = () => Math.max(1000, Math.min(10_000, renewalDue - Date.now()));
  const offDoubt = onPlaybackDoubt((id, reason) => {
    if (id && id !== shown().playback.id) return;
    // A check would find the stream gone and start it again.
    if (reason === "paused_too_long") {
      return revoke(
        t("The video was paused for a long time, so the server ended it. Your place is kept."),
      );
    }
    // Without a timer a check runs already, and it may have its answer from before the change.
    if (timer === undefined) return void (doubted = true);
    clearTimeout(timer);
    void check(true);
  });
  async function check(now = false) {
    timer = undefined;
    doubted = false;
    if (!active()) return;
    const s = shown();
    const due = now || Date.now() - lastAsked >= playbackCheck() - 100;
    // The renewal and heartbeat timers can both be overdue after sleep. An
    // ended episode needs no stream: renewing it would start it again.
    if (!untracked(busy) && untracked(endedEpisode) !== s.item.id) {
      if (Date.now() >= renewalDue || retired.has(s.playback.id)) await maintain(s);
      else if (due) {
        lastAsked = Date.now();
        try {
          await checkPlayback(s.playback.id);
        } catch (e) {
          const status = failure(e).status;
          if (active() && owns(s) && !changing && !retired.has(s.playback.id)) {
            // 409: the server restarted and forgot the stream.
            if (Date.now() >= renewalDue || status === 410 || status === 409) await maintain(s);
            else if (status === 403 || status === 404) return revoke();
          }
        }
      }
    }
    if (active()) timer = setTimeout(check, doubted ? 0 : nextCheck(), doubted);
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
    episodeEnded: () => endedEpisode() === source().item.id,
    resumeEpisode: () => endedEpisode.set(null),
    onSource: (listener) => listeners.push(listener),
    monitor(stop) {
      stopPlayer = stop;
      timer = setTimeout(check, nextCheck());
    },
    update(seconds, end = false) {
      if (!active() || changing || !Number.isFinite(seconds)) return;
      if (time === undefined && seconds === 0 && !end) return;
      const s = shown();
      // The renderer can report a last position after Skip credits paused it.
      if (!end && untracked(endedEpisode) === s.item.id) return;
      if (finished && seconds >= s.duration - 1) return;
      time = seconds;
      observed = new Date().toISOString();
      finished = end && s.up_next.action !== "next_part";
      dirty = true;
      if ((end || Date.now() - lastSave >= TELL_EVERY) && !retired.has(s.playback.id)) void save();
    },
    ended() {
      const s = shown();
      if (s.up_next.action === "next_episode") endedEpisode.set(s.item.id);
      if (s.up_next.action !== "next_part") return false;
      void playback.next(true);
      return true;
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
        const s = shown();
        const wanted = () => active() && sameFile(offered) && (!automatic || autoplay());
        // A server that restarts is back within a minute or so. Giving up at
        // once would leave the viewer at the end of a finished episode.
        const until = Date.now() + 90_000;
        async function advance() {
          for (let wait = 1000;; wait = Math.min(wait * 2, 5000)) {
            try {
              return await move(s, (id) => playNext(id, automatic), wanted);
            } catch (e) {
              if (!passes(e) || Date.now() > until || !active()) throw e;
            }
            await new Promise((done) => setTimeout(done, wait));
            // The finished mark may have failed with it. Afterwards the player holds the next one.
            await save();
            if (!wanted()) return;
          }
        }
        try {
          await advance();
        } catch (e) {
          if (!active()) return;
          const { code } = failure(e);
          if (code === "confirmation_required") asked.set("confirm");
          else {
            cancelNext();
            if (code !== "autoplay_disabled") throw e;
          }
        }
      }).finally(() => {
        nextPending = false;
      });
    },
    previous() {
      const offered = shown();
      if (!active() || !offered.previous) return Promise.resolve();
      return enqueue(async () => {
        if (!sameFile(offered)) return;
        await save();
        if (!active()) return;
        changing = true;
        await move(shown(), playPrevious, () => active() && sameFile(offered));
      });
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
      if (
        untracked(busy) || quality === (offered.playback.plan.quality ?? "auto") ||
        !offered.playback.plan.quality_options?.some((option) => option.id === quality)
      ) return Promise.resolve();
      return enqueue(async () => {
        if (!owns(offered)) return;
        await save();
        if (!active()) return;
        discardNext(offered.playback.id);
        const position = readPosition();
        const lastFrame = offered.duration > 0 ? Math.max(0, offered.duration - 0.1) : Infinity;
        const start = Math.max(
          0,
          Math.min(lastFrame, Number.isFinite(position) ? position : offered.start),
        );
        changing = true;
        qualitySwitch.set({});
        notify("");
        let candidateId: string | undefined;
        let committed = false;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          const answer = await changeQuality(
            offered.playback.id,
            quality,
            Math.round(start * 1000),
          );
          const id = answer.playback?.id;
          if (id && id !== offered.playback.id) candidateId = id;
          if (!active() || !owns(offered)) return;
          const candidate = checkedSource(answer);
          if (
            !candidateId || candidate.item.id !== offered.item.id ||
            candidate.file_id !== offered.file_id ||
            candidate.part_index !== offered.part_index ||
            candidate.playback.plan.quality !== quality
          ) {
            throw new Error(t("The server returned a different playback or quality."));
          }
          await new Promise<void>((resolve, reject) => {
            finishQuality = (error) => error ? reject(new Error(error)) : resolve();
            timeout = setTimeout(
              () => finishQuality?.(t("The new stream took too long to start.")),
              20_000,
            );
            qualitySwitch.set({ candidate });
          });
          if (!active() || !owns(offered)) return;
          await accept(offered, answer, false);
          committed = true;
          time = candidate.start;
          observed = new Date().toISOString();
          dirty = true;
        } catch (e) {
          if (active()) {
            notify(
              t("Could not change video quality. {message}", {
                message: playProblem(e, web).message,
              }),
            );
          }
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
      void task.then(() => {
        if (seekTask === task) clearSeek();
      });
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
      offDoubt();
      stopPlayer = undefined;
      closing = operations.then(async () => {
        await save();
        await endOnce(shown().playback.id);
        await Promise.all(ending);
        removeSignOutListener();
        if (saved && current()) void refreshPlayed(shown().item);
      });
      return closing;
    },
  };
  const removeSignOutListener = beforeSignOut(playback.close);
  schedule(first);
  return playback;
}
