import { beginMix } from "./playingArt";
import { applySound } from "./soundSettings";
import type { AudioTrack } from "heya-native";
import { Audio, AudioEvents } from "./audio";
import { batch, cleanup, computed, effect, platform, signal, untracked } from "nsh";
import { t } from "../i18n";
import { failure, link, sessionVersion, sourceState } from "../api/client";
import {
  activeAudio,
  audioContext,
  type AudioIntent,
  type AudioPlay,
  type AudioPlayback,
  audioPlayProblem,
  ListenedTime,
  loudnessGain,
  playAudio,
  serverAway,
  type SongBeats,
  type SongEdges,
} from "../api/music";
import type { Playable } from "../library";
import { musicExtension } from "../api/profile";
import { engineFormat, engineState } from "./engine";
import { engineWatched } from "./engineFacts";
import { readEngine } from "./engineReader";
import {
  forgetSong,
  isStored,
  recordListen,
  storedFile,
  storedNeighbor,
  storedPlayback,
} from "../api/songStore";
import { onPlaybackDoubt, onSongMeasured, playbackCheck } from "../api/events";
import { analyzeSongs } from "../api/songAnalysis";
import { notify } from "../components/Toast";
import { playbackError, playbackRetry, soundStarted, startFailed, startPending } from "../starting";
import {
  advance,
  audioRate,
  audioStart,
  canAdvance,
  currentAudioOrder,
  endRevokedStream,
  length,
  native,
  paused,
  playing,
  position,
  promoteAudio,
  queue,
  queueIndex,
  queueSection,
  rate,
  refreshAudioOrder,
  repeat,
  requestedAudio,
  selectingAudio,
  serverQueue,
  sleep,
  songOpener,
  start,
  trackId,
  volume,
} from "../store";
import { crossfade, duck, fixedFade, LONGEST_RAMP } from "./sound";
import { djMixing, loudnessMode, loudnessTarget, musicQuality } from "../preferences";

const pendingAudio = signal(false);
/** The song should sound, and its audio has not arrived yet. */
export const openingAudio = computed(() =>
  !!playing()?.serverAudio && !paused() && (pendingAudio() || engineState() === "buffering")
);
/** The last request for a song or its ticket found the server away. */
const unanswered = signal(false);
/** The server answers and cannot reach the files of its library. */
const unreadable = signal(false);
/** The song that plays needs nothing from the server. */
const fromDisk = signal(false);
/** Nothing sounds until the server is back. */
export const waitingAudio = computed(() =>
  openingAudio() && !fromDisk() && (unanswered() || unreadable() || link() === "offline")
);
/** Music sounds from this device while the server is away. */
export const playsAlone = computed(() =>
  !!playing()?.serverAudio && link() === "offline" && !waitingAudio()
);
/** Seconds before the next song when its volume is read once more. */
const LAST_LOOK = 15;
/** Seconds that a song needs to load again. */
const RELOAD_TIME = 5;
/** A song whose beats the server has not found yet is asked for again after these seconds. It has
 * no news for them, and a song without a steady beat never gets any. */
const BEATS_AFTER = [10, 30, 90];
/** The pause before asking an absent server again, doubled up to the longest one. */
const FIRST_PAUSE = 1000;
const LONGEST_PAUSE = 5000;
/** How long a pressed song asks a server that is away, such as one that restarts. */
const AWAY_WITHIN = 20_000;
/** Songs in a row that may fail before the player stops trying the next one. */
const MAX_SKIPS = 3;

interface Selection {
  key: string;
  item: Playable;
  order: number;
  version: number;
  intent: AudioIntent;
  queueRevision?: string;
  seek?: number;
}

interface Slot {
  selection: Selection;
  session: AudioPlayback;
  retired: boolean;
  listened: ListenedTime;
  speed: number;
  /** The copy on disk that the engine reads. */
  disk: ReturnType<typeof storedFile>;
}

let sequence = 0;
const slotGain = ({ session }: Slot) =>
  loudnessGain(session.resolved.loudness, loudnessMode(), loudnessTarget());
const engineEdges = (edges?: SongEdges | null): AudioTrack["edges"] =>
  edges
    ? {
      opening: edges.opening,
      ending: edges.ending,
      endingStartMs: edges.ending_start_ms,
      soundStartMs: edges.sound_start_ms,
      soundEndMs: edges.sound_end_ms,
      fadeOutStartMs: edges.fade_out_start_ms,
    }
    : undefined;
const engineBeats = (beats?: SongBeats | null): AudioTrack["beats"] => {
  if (!beats) return;
  const end = (side?: SongBeats["start"]) =>
    side
      ? {
        beatMs: side.beat_ms,
        barMs: side.bar_ms,
        low: side.low,
        all: side.all,
        loudMs: side.loud_ms,
      }
      : undefined;
  return { start: end(beats.start), end: end(beats.end) };
};
const track = (slot: Slot): AudioTrack => ({
  id: slot.selection.key,
  path: slot.session.url,
  ...slot.disk,
  ...slot.session.trim,
  audibleStartMs: slot.session.resolved.audible.start_ms ?? undefined,
  audibleEndMs: slot.session.resolved.audible.end_ms ?? undefined,
  edges: engineEdges(slot.session.resolved.edges),
  beats: engineBeats(slot.session.resolved.beats),
  ...audioContext(slot.session.resolved.item, untracked(() => slotGain(slot))),
});
const offset = (slot: Slot) => (slot.session.chapter?.start_ms ?? 0) / 1000;
const publish = (slot: Slot) =>
  activeAudio.set({
    ...slot.session.resolved,
    repeat: slot.selection.intent.repeat ?? "off",
    queueRevision: slot.selection.queueRevision,
  });
function slotLength(slot: Slot, duration = slot.session.duration) {
  const chapter = slot.session.chapter;
  return chapter?.duration_ms ? chapter.duration_ms / 1000 : Math.max(0, duration - offset(slot));
}

function countListened(slot: Slot, seconds: number) {
  if (!slot.session.chapter) slot.listened.sample(seconds, slot.speed);
}

function savePosition(slot: Slot, seconds: number, finished = false) {
  slot.session.update(seconds, finished, slot.listened.ms);
}

function following() {
  const member = activeAudio()?.next_id;
  if (!member) return -1;
  return queue().findIndex((item) => trackId(item) === member);
}

function audioIntent(
  item: Playable,
  intent: AudioIntent["intent"],
  context?: AudioPlay["context"],
): AudioIntent {
  const record = item.serverAudio!;
  if (context?.kind === "queue") {
    return {
      item: record.id,
      member: trackId(item),
      context: "queue",
      intent,
      repeat: untracked(repeat),
    };
  }
  const album = context?.kind === "album" ? context.id : undefined;
  return {
    item: album ?? record.id,
    intent,
    member: item.serverChapter?.id ?? (album ? record.id : undefined),
    repeat: untracked(repeat),
  };
}

const sameRequest = (a: AudioIntent, b: AudioIntent) =>
  a.intent === b.intent && a.item === b.item && a.member === b.member &&
  a.context === b.context && a.repeat === b.repeat;
const sameStart = (a: AudioIntent, b: AudioIntent) => a.intent === "start" && sameRequest(a, b);

/** Two ticket slots follow the two decks. During a crossfade, both slots
 * stay with their sounding decks until the outgoing deck retires. */
export function ServerAudio() {
  let selected: Selection | undefined;
  let scheduled: Selection | undefined;
  let current: Slot | undefined;
  let next: Slot | undefined;
  let outgoing: Slot | undefined;
  let opening = Promise.resolve();
  let ended = false;
  let sounding = false;
  let seeking = 0;
  let seekUntil = 0;
  let checking = false;
  let doubted = false;
  let disposed = false;
  // A song that somebody pressed is open here before the store shows it.
  let ahead: { choice: Selection; session?: AudioPlayback; refusal?: unknown } | undefined;
  let skips = 0;
  // The server has yet to answer for the scheduled song.
  let preparing = false;
  // The song ended, and the next one starts as soon as the server gives it.
  let holding = false;
  // The last song on disk ended, and only the server has the next one.
  const stranded = signal(false);
  const active = signal(false);
  // What Play does after a failure.
  const retry = signal<(() => void) | null>(null);
  const deckChanged = signal(0);

  const matches = (selection: Selection) =>
    !disposed && selection.version === untracked(sessionVersion) &&
    selection.order === untracked(audioStart) && selection.item === untracked(playing);
  const owns = (selection: Selection) => selected === selection && matches(selection);

  const queuedItem = () => {
    if (sleep()?.kind === "track") return;
    const item = queue()[following()];
    return item?.serverAudio ? item : undefined;
  };

  function retire(session: AudioPlayback) {
    // Let a ticket expire when the server cannot confirm its DELETE.
    void session.close().catch(() => {});
  }

  function discardNext() {
    scheduled = undefined;
    preparing = false;
    if (!next) return;
    Audio.queueNext(null);
    retire(next.session);
    next = undefined;
  }

  function release(keep?: Slot) {
    samplePlayingTrack();
    const wasPlaying = !!current;
    const old = [current, next, outgoing];
    selected = scheduled = undefined;
    current = next = outgoing = undefined;
    sounding = false;
    ended = false;
    holding = preparing = false;
    if (wasPlaying) Audio.stop();
    for (const slot of old) {
      if (slot && slot !== keep) retire(slot.session);
    }
    active.set(false);
    stranded.set(false);
    activeAudio.set(null);
    pendingAudio.set(false);
    unanswered.set(false);
    fromDisk.set(false);
    engineState.set("stopped");
    retry.set(null);
    native.set(null);
  }

  /** Goes on with the next song. Play tries this one again when nothing follows,
   * or when `stay` says that the next song would fail for the same reason. */
  function unplayable(choice: Selection, reason = "", stay = false) {
    const follows = !stay &&
      untracked(() =>
        !paused() && repeat() !== "one" && sleep()?.kind !== "track" &&
        (activeAudio()
          ? canAdvance(1)
          : !!queue()[queueIndex() + 1] || (repeat() === "all" && queue().length > 1))
      );
    release();
    paused.set(true);
    const text = [t("Could not play {title}.", { title: choice.item.title }), reason]
      .filter(Boolean).join(" ");
    if (follows && ++skips <= MAX_SKIPS) {
      notify(text, { tone: "poor" });
      // The wait was for this song. The bar shows how the next one does.
      soundStarted();
      return advance(1);
    }
    skips = 0;
    retry.set(() => reopen(choice));
    if (startFailed(reason, choice.item.title)) return;
    // Nothing plays anymore, so the reason stays until it is read.
    playbackError.set(text);
    playbackRetry.set(() => {
      playbackError.set("");
      paused.set(false);
    });
  }

  function refused(choice: Selection, error: unknown) {
    // The limit is on the account, so it stops every song alike.
    unplayable(choice, audioPlayProblem(error), failure(error).code === "stream_limit");
  }

  function reopen(choice: Selection, seek = choice.seek) {
    if (!matches(choice)) return;
    const { item, order, version, intent, queueRevision } = choice;
    open(selection(item, order, version, intent, queueRevision, seek));
  }

  function seek(seconds: number) {
    if (!current) return;
    samplePlayingTrack();
    current.listened.interrupt();
    seeking = seconds + offset(current);
    seekUntil = Date.now() + 900;
    savePosition(current, seconds);
    Audio.seek(seeking);
  }

  function samplePlayingTrack() {
    if (!current || ended || !current.listened.sampling) return;
    const status = Audio.status();
    if (status?.id !== current.selection.key || status.state !== "playing") return;
    countListened(current, status.position);
    savePosition(current, status.position);
  }

  function selection(
    item: Playable,
    order: number,
    version: number,
    intent: AudioIntent,
    queueRevision?: string,
    seek?: number,
  ): Selection {
    return { key: "server-audio/" + ++sequence, item, order, version, intent, queueRevision, seek };
  }

  const slotOf = (choice: Selection, session: AudioPlayback): Slot => ({
    selection: choice,
    session,
    retired: false,
    listened: new ListenedTime(),
    speed: untracked(audioRate),
    disk: storedFile(session),
  });
  const askFor = (choice: Selection, wanted: () => boolean, extra: {
    preload?: boolean;
    signal?: AbortSignal;
  }) =>
    playAudio(choice.intent, {
      progressId: choice.item.serverAudio!.id,
      version: choice.version,
      wanted,
      quality: platform.os === "web" ? 0 : untracked(musicQuality),
      record: recordListen,
      ...extra,
    });

  function dropAhead() {
    if (ahead?.session) retire(ahead.session);
    ahead = undefined;
  }
  /** Opens a song while what plays goes on. Gives up only when the server does not
   * answer: any other refusal shows when the song's turn comes. */
  songOpener.open = async (item, intent, at, start) => {
    dropAhead();
    if (!Audio.available() || (untracked(link) === "offline" && isStored(item))) return;
    const version = untracked(sessionVersion);
    const choice = selection(
      item,
      0,
      version,
      { ...intent, repeat: untracked(repeat) },
      undefined,
      at,
    );
    if (
      next && next.selection.version === version && at == null &&
      sameStart(next.selection.intent, choice.intent)
    ) return;
    const until = Date.now() + AWAY_WITHIN;
    for (let pause = FIRST_PAUSE;; pause = Math.min(LONGEST_PAUSE, pause * 2)) {
      try {
        const session = await askFor(choice, start.wanted, { signal: start.signal });
        if (!session) return;
        if (start.wanted() && !disposed) ahead = { choice, session };
        else retire(session);
        return;
      } catch (e) {
        if (!start.wanted()) return;
        if (!serverAway(e)) {
          // The song that plays can be the one too many, and it ends first.
          if (!current || failure(e).code !== "stream_limit") ahead = { choice, refusal: e };
          return;
        }
        if (failure(e).kind === "timeout" || Date.now() >= until) throw e;
      }
      await new Promise((done) => setTimeout(done, pause));
      if (!start.wanted()) return;
    }
  };

  function acquire(
    choice: Selection,
    wanted: () => boolean,
    accept: (slot: Slot) => void,
    reject: (error: unknown) => void,
    preload = false,
  ) {
    // At most one creation is in flight. A late response retires its ticket.
    opening = opening.catch(() => {}).then(async () => {
      if (!wanted()) return;
      const take = (session: AudioPlayback) => accept(slotOf(choice, session));
      // Without the server, a song on disk plays alone.
      const alone = () => {
        const session = storedPlayback(choice.item, choice.queueRevision);
        if (session) take(session);
        return !!session;
      };
      if (untracked(link) === "offline" && alone()) return;
      try {
        const session = await askFor(choice, wanted, { preload: preload || undefined });
        if (!session) return;
        if (!wanted()) {
          retire(session);
          return;
        }
        take(session);
      } catch (e) {
        if (!wanted() || (serverAway(e) && alone())) return;
        reject(e);
      }
    });
  }

  function playSlot(slot: Slot) {
    current = slot;
    sounding = false;
    holding = false;
    unanswered.set(false);
    fromDisk.set(slot.session.url.startsWith("/"));
    pendingAudio.set(true);
    engineState.set("buffering");
    const { chapter, resolved } = slot.session;
    const seekTo = slot.selection.seek;
    const seconds = seekTo == null
      ? resolved.position_ms / 1000
      : Math.max(0, Math.min(slotLength(slot), seekTo));
    batch(() => {
      native.set({ id: slot.selection.item.id, length: slotLength(slot), seek });
      position.set(seconds);
      publish(slot);
    });
    const from = seekTo == null ? resolved.file_position_ms / 1000 : offset(slot) + seconds;
    seekUntil = 0;
    if (chapter && from > 0) {
      seeking = from;
      seekUntil = Date.now() + 900;
    }
    Audio.play(track(slot), from);
    // An engine that is not there reports no first sound.
    if (!Audio.status()) soundStarted();
    if (untracked(paused)) Audio.pause();
    active.set(true);
  }

  /** The next song starts with what the server has measured by then. A song that
   * already plays keeps its volume to the end. */
  async function freshen(slot: Slot) {
    const known = slot.session.resolved;
    if (slot !== next || slot.session.chapter) return;
    if (known.loudness?.measured && known.audible.end_ms != null && known.edges) return;
    const [song] = await analyzeSongs([{
      id: slot.selection.item.serverAudio!.id,
      file_id: known.file_id,
    }]).catch(() => []);
    if (disposed || slot !== next || song?.file_id !== known.file_id) return;
    const edges = song.audible.start_ms !== known.audible.start_ms ||
      song.audible.end_ms !== known.audible.end_ms || !!song.edges && !known.edges;
    known.loudness = song.loudness;
    known.audible = song.audible;
    known.edges = song.edges ?? known.edges;
    known.beats = song.beats ?? known.beats;
    if (holding) return;
    // New edges load the song again, which needs some seconds before its start.
    if (edges && untilNext() > RELOAD_TIME) Audio.queueNext(track(slot));
    else Audio.setTrackGain(slot.selection.key, untracked(() => slotGain(slot)) ?? 0);
  }

  /** Seconds until the next song is heard. */
  const untilNext = () =>
    untracked(() =>
      (length() - position()) / (current?.speed || 1) - (crossfade() || LONGEST_RAMP)
    );
  cleanup(onSongMeasured((item) => {
    if (next?.selection.item.serverAudio?.id === item) void freshen(next);
  }));

  function open(choice: Selection) {
    selected = choice;
    seekUntil = 0;
    retry.set(null);
    engineFormat.set(null);
    pendingAudio.set(true);
    unanswered.set(false);
    engineState.set("buffering");
    request(choice);
  }

  /** Asks for the song until the server answers or the listener moves on. */
  function request(choice: Selection, pause = FIRST_PAUSE) {
    acquire(choice, () => owns(choice), (slot) => {
      if (!Audio.available()) {
        retire(slot.session);
        release();
        paused.set(true);
        notify(
          platform.os === "web"
            ? t("This browser cannot play music.")
            : t("Audio playback needs a desktop audio output."),
          { tone: "poor" },
        );
        soundStarted();
        position.set(slot.session.resolved.position_ms / 1000);
        publish(slot);
        return;
      }
      playSlot(slot);
    }, (error) => {
      if (!serverAway(error)) return refused(choice, error);
      unanswered.set(true);
      setTimeout(() => {
        if (owns(choice)) request(choice, Math.min(LONGEST_PAUSE, pause * 2));
      }, pause);
    });
  }

  // The engine asks again by itself for a song that does not arrive. Learn why,
  // so that the silence has a reason on the screen.
  const silent = computed(() => openingAudio() && !fromDisk());
  effect(() => {
    if (!silent()) return;
    let stopped = false;
    const look = async () => {
      const file = current?.session.resolved.file_id;
      const state = file ? await sourceState(file) : "ready";
      if (stopped) return;
      unreadable.set(state === "files");
      timer = setTimeout(look, 5000);
    };
    let timer = setTimeout(look, 3000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      unreadable.set(false);
    };
  });

  // One toast for each outage that stops the music.
  let told = false;
  effect(() => {
    if (!waitingAudio()) return;
    const timer = setTimeout(() => {
      if (told) return;
      told = true;
      notify(
        untracked(unreadable)
          ? t("The server cannot reach its files. Music continues when it can.")
          : t("The server does not answer. Music continues when it is back."),
      );
    }, 1000);
    return () => clearTimeout(timer);
  });

  // Play tries a failed song again.
  effect(() => {
    const again = retry();
    if (!again || paused()) return;
    queueMicrotask(() => {
      if (untracked(retry) !== again || untracked(paused)) return;
      retry.set(null);
      again();
    });
  });

  effect(() => {
    const order = audioStart();
    const item = playing();
    const version = sessionVersion();
    const command = requestedAudio();
    queueMicrotask(() => {
      if (
        disposed || version !== untracked(sessionVersion) || order !== untracked(audioStart) ||
        item !== untracked(playing)
      ) return;
      if (selected?.order === order && selected.item === item && selected.version === version) {
        return;
      }
      if (!item?.serverAudio || !command) {
        if (selected || current || untracked(retry)) release();
        return;
      }
      const choice = selection(
        item,
        order,
        version,
        { ...command.intent, repeat: untracked(repeat) },
        command.queueRevision,
        command.seek,
      );
      const ready = next && next.selection.version === version && choice.seek == null &&
          sameStart(next.selection.intent, choice.intent)
        ? next
        : undefined;
      const held = !ready && ahead?.choice.version === version &&
          trackId(ahead.choice.item) === trackId(item) && ahead.choice.seek === choice.seek &&
          sameRequest(ahead.choice.intent, choice.intent)
        ? ahead
        : undefined;
      if (held) ahead = undefined;
      if (selected || current) release(ready);
      if (ready) {
        selected = {
          ...choice,
          key: ready.selection.key,
          // A confirmed select may have changed the order since preloading.
          queueRevision: ready.selection.queueRevision,
        };
        engineFormat.set(null);
        playSlot({ ...ready, selection: selected });
      } else if (held) {
        selected = choice;
        retry.set(null);
        engineFormat.set(null);
        if (held.session) playSlot(slotOf(choice, held.session));
        else refused(choice, held.refusal);
      } else {
        dropAhead();
        open(choice);
      }
    });
  });

  effect(() => {
    deckChanged();
    const audio = activeAudio();
    const ready = audio && currentAudioOrder(audio);
    if (audio && !ready) untracked(() => void refreshAudioOrder());
    const item = queuedItem();
    const selecting = selectingAudio();
    untracked(() => {
      const owner = current;
      if (
        holding && owner && scheduled && !selecting && owns(owner.selection) &&
        (!ready || scheduled.item !== item)
      ) {
        // The queue changed while the player waited: ask what follows now.
        scheduled = undefined;
        preparing = false;
        return advance(1);
      }
      if (!owner || !owns(owner.selection) || !sounding || ended || outgoing) return;
      if (
        next && selecting && sameStart(next.selection.intent, { ...selecting, repeat: repeat() })
      ) return;
      if (!ready) {
        discardNext();
        return;
      }
      if (scheduled?.item === item) return;
      discardNext();
      if (!item) return;
      const choice = selection(
        item,
        owner.selection.order + 1,
        owner.selection.version,
        audio.queueRevision === undefined ? audioIntent(item, "start", audio.context) : {
          item: item.serverAudio!.id,
          member: trackId(item),
          context: "queue",
          intent: "start",
          repeat: repeat(),
        },
        audio.queueRevision,
      );
      scheduled = choice;
      // A smaller copy takes the server a few seconds to make, so ask a little later.
      const wait = platform.os !== "web" && musicQuality()
        ? Math.min(8000, slotLength(owner) * 250)
        : 0;
      const wanted = () =>
        scheduled === choice && owns(owner.selection) &&
        currentAudioOrder(audio) && queuedItem() === item;
      const preload = (pause = FIRST_PAUSE) =>
        acquire(choice, wanted, (slot) => {
          next = slot;
          preparing = false;
          if (holding) {
            if (!paused()) promoted(slot);
          } else if (!owner.session.chapter && !slot.session.chapter) Audio.queueNext(track(slot));
        }, (error) => {
          // Keep the current track audible. Without a retry here, a later explicit
          // play or the normal end-of-track path can try the item again.
          if (!serverAway(error)) {
            preparing = false;
            // Go there the normal way, which tells why it fails.
            if (holding) advance(1);
            return;
          }
          if (holding) {
            unanswered.set(true);
            // A later song of the queue is on disk.
            if (link() === "offline" && storedNeighbor(1) >= 0) return advance(1);
          }
          setTimeout(() => {
            if (wanted()) preload(Math.min(LONGEST_PAUSE, pause * 2));
          }, pause);
        }, !holding);
      preparing = true;
      if (wait) setTimeout(preload, wait);
      else preload();
    });
  });

  function promoted(slot: Slot, duration?: number) {
    const index = following();
    const audio = activeAudio();
    if (
      !current || !audio || !currentAudioOrder(audio) || queue()[index] !== slot.selection.item ||
      queuedItem() !== slot.selection.item
    ) {
      // The queue changed while the audio thread delivered its transition.
      const items = queue();
      const at = queueIndex();
      release();
      if (items[at]?.serverAudio) start(items, at, false, { unasked: true });
      return;
    }
    if (duration != null && djMixing()) {
      beginMix(slot.selection.item, slot.selection.key, Audio.facts()?.last);
    }
    const previous = current;
    next = undefined;
    scheduled = undefined;
    current = slot;
    selected = slot.selection;
    if (previous.retired || duration == null) retire(previous.session);
    else outgoing = previous;
    ended = false;
    holding = preparing = false;
    batch(() => {
      fromDisk.set(slot.session.url.startsWith("/"));
      promoteAudio(queue(), index, slot.selection.intent);
      if (duration == null) playSlot(slot);
      else {
        native.set({ id: slot.selection.item.id, length: duration || slot.session.duration, seek });
        publish(slot);
        seekUntil = 0;
      }
    });
  }

  function revoke(slot: Slot) {
    if (!current || !owns(current.selection)) return;
    if (slot === next) discardNext();
    else if (slot === current || slot === outgoing) {
      release();
      endRevokedStream();
    }
  }

  async function checkTickets() {
    if (checking) return;
    checking = true;
    doubted = false;
    try {
      await Promise.all([current, next, outgoing].map(async (slot) => {
        if (!slot) return;
        try {
          const allowed = await slot.session.check();
          if (slot === current && !holding && owns(slot.selection)) unanswered.set(false);
          if (!allowed) revoke(slot);
          else if (slot === next && slot.session.forgotten()) {
            // Prepare it again with the server that restarted.
            discardNext();
            deckChanged.update((n) => n + 1);
          }
        } catch (e) {
          // A temporary connection failure does not revoke buffered playback.
          if (slot === current && owns(slot.selection) && serverAway(e)) unanswered.set(true);
        }
      }));
    } finally {
      checking = false;
      if (doubted && !disposed) void checkTickets();
    }
  }

  // Fill a small runway only after an explicit opt-in. The profile reply
  // invalidates order normally, so the server still chooses both neighbors.
  let extended = "";
  effect(() => {
    const audio = activeAudio();
    const saved = serverQueue();
    if (
      !active() || paused() || sleep() || selectingAudio() || repeat() !== "off" ||
      !saved?.continuation?.available || saved.index + 3 < saved.items.length ||
      audio?.context.kind !== "queue" || audio.item.kind !== "track" || !currentAudioOrder(audio) ||
      saved.items[saved.index] !== audio.item.id || queueSection.busy()
    ) return;
    const revision = queueSection.revision();
    const key = sessionVersion() + "/" + revision;
    if (extended === key) return;
    extended = key;
    const op = musicExtension("continue", audio.item.id, revision);
    untracked(() =>
      void queueSection.run(op).catch(() => {
        if (!disposed && key === sessionVersion() + "/" + queueSection.revision()) {
          notify(t("Could not extend the queue. Try again in Music."));
        }
      })
    );
  });

  let lastCheck = 0;
  cleanup(onPlaybackDoubt((id) => {
    if (![current, next, outgoing].some((slot) => slot && (!id || slot.session.id === id))) return;
    lastCheck = Date.now();
    // A running check may have its answer already, from before the change.
    doubted = checking;
    void checkTickets();
  }));
  // Read only while somebody looks at it.
  effect(() => {
    if (!active() || !engineWatched()) return;
    const titles = new Map<string, string>();
    const read = () => {
      const slots = [outgoing, current, next].filter((slot) => slot !== undefined);
      for (const { selection, session } of slots) {
        titles.set(selection.key, session.resolved.item.title);
      }
      readEngine(current && { ...current.disk, edges: current.session.resolved.edges }, titles);
    };
    untracked(read);
    const timer = setInterval(read, 250);
    cleanup(() => clearInterval(timer));
  });
  const beatsAsked = new WeakMap<Slot, { since: number; times: number }>();
  async function askBeats() {
    if (!untracked(djMixing) || untracked(crossfade)) return;
    const slots = [current, next].filter((slot): slot is Slot => {
      if (!slot || slot.session.resolved.beats || slot.session.chapter) return false;
      if (slot.selection.item.serverAudio?.kind !== "track") return false;
      const asked = beatsAsked.get(slot) ?? { since: Date.now(), times: 0 };
      beatsAsked.set(slot, asked);
      const wait = BEATS_AFTER[asked.times];
      if (wait == null || Date.now() - asked.since < wait * 1000) return false;
      asked.times++;
      return true;
    });
    if (!slots.length) return;
    const songs = await analyzeSongs(slots.map((slot) => ({
      id: slot.selection.item.serverAudio!.id,
      file_id: slot.session.resolved.file_id,
    }))).catch(() => []);
    for (const slot of slots) {
      const known = slot.session.resolved;
      const found = songs.find((song) => song.file_id === known.file_id)?.beats;
      const beats = engineBeats(found);
      if (disposed || !beats || slot !== current && slot !== next) continue;
      known.beats = found;
      Audio.setTrackBeats(slot.selection.key, beats);
    }
  }
  let looked: Slot | undefined;
  const interval = setInterval(() => {
    if (current && sounding && owns(current.selection)) {
      engineFormat.set(Audio.status()?.format ?? null);
    }
    if (next && next !== looked && sounding && untracked(length) > 0 && untilNext() <= LAST_LOOK) {
      looked = next;
      void freshen(next);
    }
    if (sounding) void askBeats();
    // A server that does not answer is asked again sooner.
    const pause = untracked(unanswered) ? 2000 : playbackCheck();
    if ((current || next || outgoing) && Date.now() - lastCheck >= pause - 100) {
      lastCheck = Date.now();
      void checkTickets();
    }
  }, 2000);
  effect(() => {
    if (!active()) return;
    if (paused()) {
      samplePlayingTrack();
      current?.listened.interrupt();
      outgoing?.listened.interrupt();
      Audio.pause();
      current?.session.flush?.();
    } else if (holding) {
      queueMicrotask(() => {
        if (holding && next && !paused()) promoted(next);
      });
    } else if (stranded()) {
      if (link() === "offline") return;
      queueMicrotask(() => {
        if (!stranded() || paused()) return;
        stranded.set(false);
        advance(1);
      });
    } else if (ended) {
      queueMicrotask(() => {
        if (ended && playing()?.serverAudio && !paused()) {
          start(queue(), queueIndex(), true, { unasked: true });
        }
      });
    } else Audio.resume();
  });
  effect(() => {
    if (active()) Audio.setVolume(volume() ** 3 * duck());
  });
  applySound(active);
  // A changed loudness choice also reaches the loaded tracks. Zero is unity.
  effect(() => {
    loudnessMode();
    loudnessTarget();
    if (!active()) return;
    for (const slot of [current, next, outgoing]) {
      if (slot) Audio.setTrackGain(slot.selection.key, untracked(() => slotGain(slot)) ?? 0);
    }
  });
  effect(() => {
    if (!active()) return;
    const song = playing()?.serverAudio?.kind === "track";
    Audio.setCrossfade(song ? fixedFade() : 0, false, song && !crossfade(), djMixing());
  });
  // Songs play at the music speed. Spoken items (episodes and audiobook
  // chapters) play at the spoken speed, capped at the engine's 2× limit.
  const MAX_SPOKEN_RATE = 2;
  let rated = false;
  effect(() => {
    if (!active()) return;
    rated = true;
    const item = playing();
    if (item?.serverAudio?.kind === "track") {
      const speed = audioRate();
      if (current && current.speed !== speed) {
        samplePlayingTrack();
        current.listened.interrupt();
        current.speed = speed;
      }
      if (outgoing && outgoing.speed !== speed) {
        outgoing.listened.interrupt();
        outgoing.speed = speed;
      }
      Audio.setRate(speed);
      return;
    }
    const requested = rate();
    const clamped = Math.min(MAX_SPOKEN_RATE, Math.max(0.5, requested));
    if (requested > MAX_SPOKEN_RATE) {
      queueMicrotask(() => {
        if (rate() > MAX_SPOKEN_RATE) {
          rate.set(MAX_SPOKEN_RATE);
          notify(t("Playback speed is capped at 2.0× on this player."));
        }
      });
    }
    Audio.setRate(clamped);
  });
  cleanup(() => {
    if (rated) Audio.setRate(1);
    disposed = true;
    songOpener.open = undefined;
    dropAhead();
    clearInterval(interval);
    release();
    engineFormat.set(null);
  });

  function finish(slot: Slot) {
    ended = true;
    const duration = length();
    const { chapter } = slot.session;
    savePosition(slot, duration, true);
    if (chapter) Audio.pause();
    if (startPending()) {
      // Somebody pressed another song, which comes next.
      batch(() => {
        position.set(duration);
        paused.set(true);
      });
      return;
    }
    const atChapterEnd = sleep()?.kind === "track";
    if (!atChapterEnd && next && queuedItem() === next.selection.item) {
      promoted(next);
      return;
    }
    if (!atChapterEnd && preparing && scheduled && queuedItem() === scheduled.item) {
      // The next song starts when the server gives it.
      holding = true;
      fromDisk.set(false);
      pendingAudio.set(true);
      return;
    }
    discardNext();
    if (atChapterEnd) sleep.set(null);
    else if (canAdvance(1)) {
      if (link() !== "offline" || storedNeighbor(1) >= 0) return advance(1);
      batch(() => {
        position.set(duration);
        fromDisk.set(false);
        pendingAudio.set(true);
        stranded.set(true);
      });
      return;
    }
    batch(() => {
      position.set(duration);
      paused.set(true);
    });
  }

  return (
    <AudioEvents
      onTrack={(e) => {
        if (!current || !owns(current.selection)) return;
        const moved = next?.selection.key === e.id;
        if (next && moved) promoted(next, e.duration);
        if (current?.selection.key !== e.id) return;
        sounding = true;
        skips = 0;
        current.speed = untracked(audioRate);
        if (!paused() && engineState() === "playing") {
          // A crossfade starts the next song past its silent opening.
          countListened(
            current,
            (moved && Audio.status()?.position) ||
              current.session.resolved.file_position_ms / 1000,
          );
        }
        pendingAudio.set(false);
        soundStarted();
        const duration = slotLength(current, e.duration || current.session.duration);
        native.update((n) => n && { ...n, length: duration || n.length });
        engineFormat.set(Audio.status()?.format ?? null);
        lastCheck = Date.now();
        void checkTickets();
        deckChanged.update((n) => n + 1);
      }}
      onTime={(e) => {
        if (
          current?.selection.key !== e.id || !owns(current.selection) || !sounding || ended ||
          (Date.now() < seekUntil && Math.abs(e.seconds - seeking) > 1.5)
        ) return;
        const seconds = Math.max(0, e.seconds - offset(current));
        if (current.session.chapter && length() > 0 && seconds >= length()) return finish(current);
        position.set(seconds);
        if (!paused() && engineState() === "playing") countListened(current, seconds);
        savePosition(current, seconds);
      }}
      onRetired={(e) => {
        const slot = [current, outgoing].find((s) => s?.selection.key === e.id);
        if (!slot || slot.selection.version !== untracked(sessionVersion)) return;
        slot.retired = true;
        if (slot.session.chapter) {
          if (!ended && !e.finished) slot.session.update(Math.max(0, e.seconds - offset(slot)));
          return;
        }
        const seconds = e.finished ? Math.max(slot.session.duration, e.seconds) : e.seconds;
        if (slot.listened.sampling) countListened(slot, e.seconds);
        savePosition(slot, seconds, e.finished);
        const item = slot.selection.item;
        if (e.finished && (slot === current || current?.selection.item.id !== item.id)) {
          const end = Math.max(seconds, item.duration);
          if (slot === current && owns(slot.selection)) position.set(end);
        }
        if (outgoing === slot) {
          outgoing = undefined;
          retire(slot.session);
          deckChanged.update((n) => n + 1);
        }
      }}
      onPreloadFailed={(e) => {
        if (next?.selection.key !== e.id) return;
        retire(next.session);
        next = undefined;
      }}
      onEnd={(e) => {
        if (current?.selection.key !== e.id || !owns(current.selection) || ended) return;
        if (next && Audio.status()?.id === next.selection.key) return;
        finish(current);
      }}
      onState={(e) => {
        if (!current || !owns(current.selection)) return;
        engineState.set(e.state);
        // Learn whether the server is away, and not only slow.
        if (e.state === "buffering") void checkTickets();
        if (e.state === "playing") told = false;
        else {
          current.listened.interrupt();
          outgoing?.listened.interrupt();
        }
      }}
      onError={(e) => {
        const slot = current;
        if (!slot || (e.id && e.id !== slot.selection.key) || !owns(slot.selection)) return;
        // The engine waits for a server that is away, so this stream is refused or broken.
        void slot.session.check().catch(() => undefined).then((allowed) => {
          if (slot !== current || !owns(slot.selection)) return;
          const at = untracked(position);
          if (allowed === false) revoke(slot);
          else if (allowed == null || slot.session.forgotten()) {
            // The server restarted, or left again: open the song at the same place.
            discardNext();
            retire(slot.session);
            reopen(slot.selection, at);
          } else if (slot.disk.storedBytes || slot.session.url.startsWith("/")) {
            // The file on disk can be damaged. The server's own copy decides.
            forgetSong(slot.session);
            discardNext();
            retire(slot.session);
            reopen(slot.selection, at);
          } else if (
            next && !paused() && repeat() !== "one" && skips < MAX_SKIPS &&
            queuedItem() === next.selection.item &&
            Audio.status()?.queued === next.selection.key
          ) {
            // The other deck holds the next song. Resume starts it.
            skips++;
            notify(t("Could not play {title}.", { title: slot.selection.item.title }), {
              tone: "poor",
            });
            Audio.resume();
          } else unplayable({ ...slot.selection, seek: at });
        });
      }}
    />
  );
}
