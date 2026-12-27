// Songs on this device's disk. The playing song and the next ones are kept, so
// music plays on when the server is away. heya-native's SongStore downloads
// them and makes room; this module says which songs, and how one starts alone.
import { Audio, SongStore, type StoredListen, type StoredSong } from "heya-native";
import { computed, effect, platform, signal, untracked } from "nsh";
import {
  beforeSignOut,
  link,
  report,
  request,
  type Schema,
  sessionVersion,
  signedIn,
  way,
  withSession,
} from "./client";
import { onSongMeasured } from "./events";
import { type AudioPlayback, loudnessGain, songProfile } from "./music";
import { opId } from "./profile";
import { mayDownload } from "./rights";
import { playing, queue, queueIndex, repeat, selectAgain, trackId } from "../store";
import { musicQuality, songsAhead, songSpace } from "../preferences";
import type { Playable } from "../library";

const GIGABYTE = 1_000_000_000;
/** How long the server gets to make a smaller copy before it is asked again. */
const COPY_PAUSE = 10_000;

const opened = signal(false);
/** This device can keep songs, and the listener and the server let it. */
const keepsSongs = computed(() => opened() && songSpace() > 0 && mayDownload());

export const songOf = (item?: Playable) =>
  item?.serverAudio?.kind === "track" ? item.serverAudio.id : undefined;

/** The song that plays and the ones after it, in play order. */
export function upcoming(): string[] {
  const items = queue();
  const at = queueIndex();
  const rest = repeat() === "one"
    ? []
    : [...items.slice(at + 1), ...(repeat() === "all" ? items.slice(0, at) : [])];
  const ids = [playing(), ...rest.slice(0, songsAhead())].map(songOf);
  return [...new Set(ids.filter((id): id is string => !!id))];
}

type Prepared = Schema["PreparedSong"];
/** A smaller copy, made by the server. */
const isCopy = (url: string) => url.includes("/audio.m4a?");
/** `asked` is the chosen quality. It names a copy on disk; 0 names the original. */
const stored = (p: Prepared, asked: number): StoredSong[] => {
  if (p.status !== "ready" || !p.file_id || !p.version || !p.url || !p.size_bytes) return [];
  const { track, album, measured } = p.loudness ?? {};
  return [{
    item: p.item_id,
    file: p.file_id,
    kbps: isCopy(p.url) ? asked : 0,
    version: p.version,
    sizeBytes: p.size_bytes,
    url: p.url,
    durationMs: p.duration_ms ?? 0,
    delaySamples: p.gapless?.delay_samples ?? undefined,
    paddingSamples: p.gapless?.padding_samples ?? undefined,
    audibleStartMs: p.audible?.start_ms ?? undefined,
    audibleEndMs: p.audible?.end_ms ?? undefined,
    trackGainDb: replayGain(track),
    trackPeak: track?.peak ?? undefined,
    albumGainDb: replayGain(album),
    albumPeak: album?.peak ?? undefined,
    measuredLufs: measured?.integrated_lufs,
    measuredPeakDb: measured?.true_peak_dbtp,
  }];
};
const replayGain = (level?: Schema["Level"]) =>
  level?.replay_gain_db ??
    (level?.r128_gain_db == null ? undefined : level.r128_gain_db + 5);

/** Keeps the store open for the account, and the next songs in it. */
export function KeepSongs() {
  if (platform.os === "web") return null;
  effect(() => {
    sessionVersion();
    if (!signedIn() || !Audio.available()) return;
    let gone = false;
    queueMicrotask(() => {
      if (!gone) opened.set(withSession((...account) => SongStore.open(...account)));
    });
    return () => {
      gone = true;
      queueMicrotask(() => opened.set(false));
      SongStore.close();
    };
  });
  effect(() => {
    if (opened()) SongStore.setWay(way());
  });
  effect(() => {
    if (opened()) SongStore.setLimit(songSpace() * GIGABYTE);
  });
  effect(() => {
    if (link() !== "online") return;
    if (opened()) {
      SongStore.retry();
      void sendListens();
    }
    queueMicrotask(selectAgain);
  });
  /** What the server said about the songs, by ID. */
  let known = new Map<string, StoredSong[]>();
  effect(() => {
    // Another account, another quality, or a server that was away: ask again.
    sessionVersion();
    musicQuality();
    link();
    known = new Map();
  });
  const wanted = computed(() => keepsSongs() ? upcoming().join() : "");
  effect(() => {
    const ids = wanted().split(",").filter(Boolean);
    const kbps = musicQuality();
    if (!ids.length || link() === "offline") return;
    known = new Map([...known].filter(([id]) => ids.includes(id)));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    let busy = false;
    /** Songs that the server still makes a copy of. */
    const later = new Set<string>();
    /** Songs to ask for again, since the server has measured them. */
    const measured = new Set<string>();
    /** One song after the other, the next to play first, so that it never waits for the rest. */
    const prepare = async () => {
      if (busy) return;
      busy = true;
      let again = 0;
      for (
        let id;
        !gone && (id = ids.find((one) => measured.has(one) || !known.has(one) && !later.has(one)));
      ) {
        measured.delete(id);
        try {
          const { items: [song] } = await request("POST", "/v1/play/audio/prepare", {
            body: { items: [{ item_id: id }], profile: songProfile(kbps) },
          });
          if (gone) return;
          if (song?.status === "preparing") {
            later.add(id);
            again ||= COPY_PAUSE;
          } else known.set(id, song ? stored(song, kbps) : []);
          SongStore.want(ids.flatMap((one) => known.get(one) ?? []));
        } catch {
          // The songs play from the server meanwhile.
          again = COPY_PAUSE * 3;
          break;
        }
      }
      later.clear();
      busy = false;
      if (!gone && again) wait(again);
    };
    const wait = (ms: number) => {
      // A pass that runs takes what is new along.
      if (busy) return;
      clearTimeout(timer);
      timer = setTimeout(() => void prepare(), ms);
    };
    // Skipping through a queue asks once, for the song that stays.
    wait(1500);
    // The copy on disk knows its volume too, for a start without the server.
    const stop = onSongMeasured((item) => {
      if (!ids.includes(item)) return;
      measured.add(item);
      wait(1500);
    });
    return () => {
      gone = true;
      stop();
      clearTimeout(timer);
    };
  });
  return null;
}
beforeSignOut(async (staying) => {
  if (!untracked(opened)) return;
  await sendListens();
  if (!staying) SongStore.signOut();
});

const LISTEN_EVERY = 15_000;
const BATCH = 100;
let sending = false;
/** Sends the plays that the server does not know yet. The others wait on disk. */
async function sendListens() {
  if (sending || !untracked(opened) || untracked(link) === "offline") return;
  sending = true;
  const version = untracked(sessionVersion);
  try {
    let plays: StoredListen[];
    do {
      plays = SongStore.listens(BATCH);
      if (!plays.length) return;
      const { results } = await report("/v1/listens", {
        body: {
          listens: plays.map((play) => ({
            id: play.id,
            item_id: play.item,
            file_id: play.file,
            started_at: new Date(play.startedAt).toISOString(),
            observed_at: new Date(play.observedAt).toISOString(),
            position_ms: play.positionMs,
            listened_ms: play.listenedMs,
            finished: play.finished,
          })),
        },
      });
      if (version !== untracked(sessionVersion)) return;
      // A refused play stays refused, so it goes too. One from a clock that is
      // ahead waits until the clock is right.
      const settled = new Set(
        results.filter((result) => result.code !== "in_future").map((result) => result.id),
      );
      const done = plays.filter((play) => settled.has(play.id));
      SongStore.sent(done);
      if (!done.length) return;
    } while (plays.length === BATCH);
  } catch {
    // The next play, or a server that is back, sends them again.
  } finally {
    sending = false;
  }
}

export interface ListenRecorder {
  update: (seconds: number, finished: boolean, listenedMs: number) => void;
  close: () => void;
}
/** Keeps one play of a song. Undefined where this device has no store: the
 * server then counts the play from its progress. */
export function recordListen(item: string, file: string): ListenRecorder | undefined {
  if (!untracked(opened)) return;
  const id = opId();
  let startedAt = 0;
  let written = 0;
  let latest: StoredListen | undefined;
  function write() {
    if (!latest || !untracked(opened)) return;
    SongStore.listen(latest);
    latest = undefined;
    written = Date.now();
    void sendListens();
  }
  return {
    update(seconds, finished, listenedMs) {
      if (listenedMs <= 0) return;
      const now = Date.now();
      startedAt ||= now - Math.round(listenedMs);
      written ||= now;
      latest = {
        id,
        item,
        file,
        startedAt,
        observedAt: now,
        positionMs: Math.round(seconds * 1000),
        listenedMs: Math.round(listenedMs),
        finished,
      };
      if (finished || now - written >= LISTEN_EVERY) write();
    },
    close: write,
  };
}

/** The file behind a stream, for the engine to read from disk where it can. */
export function storedFile(session: AudioPlayback) {
  if (!untracked(keepsSongs) || session.chapter) return {};
  const kbps = isCopy(session.url) ? untracked(musicQuality) : 0;
  const found = SongStore.file(session.resolved.file_id, kbps);
  if (!found) return {};
  SongStore.used(session.resolved.file_id);
  return { stored: found.path, storedBytes: found.sizeBytes };
}

/** Deletes a file that did not play. Its next start comes from the server. */
export function forgetSong(session: AudioPlayback) {
  for (const kbps of new Set([0, untracked(musicQuality)])) {
    SongStore.forget(session.resolved.file_id, kbps);
  }
}

/** The place in the queue where music goes on without the server: the next
 * song on disk, `by` steps on or back. */
export function storedNeighbor(by: number): number {
  if (!untracked(keepsSongs)) return -1;
  const items = untracked(queue);
  const at = untracked(queueIndex);
  const round = untracked(repeat) === "all";
  const places: number[] = [];
  for (let step = 1; step <= items.length; step++) {
    const place = at + step * Math.sign(by);
    if (!round && !items[place]) break;
    places.push((place + items.length * 2) % items.length);
  }
  const ids = places.map((place) => songOf(items[place]) ?? "");
  const found = new Set(SongStore.find(ids.filter(Boolean)).map((song) => song.item));
  const first = ids.findIndex((id) => found.has(id));
  return first < 0 ? -1 : places[first];
}

/** Whether a song can start from disk alone. */
export function isStored(item?: Playable) {
  const id = songOf(item);
  return !!id && untracked(keepsSongs) && SongStore.find([id]).length > 0;
}

let serial = 0;
/** Plays a song from disk alone, when the server does not answer. */
export function storedPlayback(item: Playable, revision?: string): AudioPlayback | undefined {
  const id = songOf(item);
  if (!id || !untracked(keepsSongs)) return;
  const [song] = SongStore.find([id]);
  if (!song) return;
  const listen = recordListen(id, song.file);
  SongStore.used(song.file);
  const items = untracked(queue);
  const index = items.indexOf(item);
  const around = (by: number) => {
    const place = index + by;
    const other = untracked(repeat) === "all"
      ? items[(place + items.length) % items.length]
      : items[place];
    return other && other !== item ? trackId(other) : null;
  };
  const loudness: Schema["Loudness"] = {
    mode: "track",
    gain_db: null,
    peak_limited: false,
    track: { replay_gain_db: song.trackGainDb, peak: song.trackPeak },
    album: { replay_gain_db: song.albumGainDb, peak: song.albumPeak },
    measured: song.measuredLufs == null || song.measuredPeakDb == null
      ? null
      : { integrated_lufs: song.measuredLufs, true_peak_dbtp: song.measuredPeakDb },
  };
  loudness.gain_db = loudnessGain({ ...loudness, gain_db: 0 }, "track", -18);
  return {
    url: song.url,
    duration: song.durationMs / 1000,
    trim: song.delaySamples == null
      ? undefined
      : { delaySamples: song.delaySamples, paddingSamples: song.paddingSamples ?? undefined },
    resolved: {
      item: item.serverAudio!,
      file_id: song.file,
      playback: { id: "stored-" + ++serial } as AudioPlayback["resolved"]["playback"],
      chapter: null,
      loudness,
      position_ms: 0,
      file_position_ms: 0,
      audible: { start_ms: song.audibleStartMs, end_ms: song.audibleEndMs },
      context: { kind: "queue", id: null, purpose: null, revision: revision ?? null },
      index,
      total: items.length,
      previous_id: around(-1),
      next_id: around(1),
    },
    check: () => Promise.resolve(true),
    forgotten: () => false,
    update: (seconds, finished = false, listenedMs = 0) =>
      listen?.update(seconds, finished, listenedMs),
    close: () => {
      listen?.close();
      return Promise.resolve();
    },
  };
}
