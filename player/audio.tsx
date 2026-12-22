import { batch, cleanup, computed, effect, signal, untracked } from "nsh";
import { Audio, AudioEvents, type AudioTrack } from "heya-native";
import type { Playable } from "../library";
import { activeAudio } from "../api/music";
import {
  advance,
  audioRate,
  bass,
  crossfade,
  equalizer,
  length,
  native,
  normalize,
  paused,
  playing,
  position,
  queue,
  queueIndex,
  repeat,
  savePosition,
  sleep,
  start,
  volume,
} from "../store";

// Native music: Hibiki's audio engine (ext/heya-native/src/audio*) plays a
// sample file for each music track while the interface shows the fixture
// track. The store keeps the transport; the engine reports the position,
// the file's length, the next track it moved to, and the end. Elsewhere
// (headless tests, the web, no samples) the fixture clock runs as before.

let files: string[] | undefined;
/** The sample files native music plays; empty where the fixture clock runs. */
export function sampleFiles(): string[] {
  files ??= Audio.available() ? Audio.samplePaths() : [];
  return files;
}

/** Music tracks play natively; episodes, chapters, stations and videos do not. */
export const isMusic = (p?: Playable) => !!p?.album && !p.live && !p.video;

/** The sample file a track plays: the same one every time. */
export function sampleFor(id: string) {
  const list = sampleFiles();
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return list[hash % list.length];
}

const trackOf = (p: Playable): AudioTrack => ({
  path: sampleFor(p.id),
  id: p.id,
  album: p.album?.id,
  albumPlayback: !!p.album && queue().every((item) => item.album?.id === p.album?.id),
});

/** The engine's state: "stopped", "buffering", "playing" or "paused". */
export const engineState = signal("stopped");
/** The playing file's format ("Vorbis · 44.1 kHz · Stereo"), while the engine plays. */
export const engineFormat = signal<string | null>(null);
/** Settings and gain decisions for the active deck. Device format comes from the open stream. */
export function musicProcessing() {
  const audio = activeAudio();
  const level = audio?.loudness;
  const source = level?.gain_source === "original_mix"
    ? "original mix"
    : level?.gain_source === "r128"
    ? "R128"
    : level?.gain_source === "replay_gain"
    ? "ReplayGain"
    : "";
  const gain = !normalize()
    ? "Normalization off"
    : !audio
    ? "Normalization on"
    : level?.gain_db == null
    ? "No gain data"
    : `${level.mode} ${source} ${level.gain_db.toFixed(1)} dB${
      level.peak_limited ? " · peak limited" : ""
    }`;
  const transition = !crossfade()
    ? "Gapless mode"
    : `${crossfade()} s crossfade · gapless during album playback`;
  return [
    gain,
    equalizer().on ? "EQ on" : "EQ off",
    bass() ? `Bass ${bass()}` : "Bass off",
    `${audioRate()}×`,
    `Volume ${Math.round(volume() * 100)}%`,
    transition,
    "Output clamp on",
  ].join(" · ");
}

/** The newest playback failure, cleared by the next track. */
export const engineError = signal("");
/** Whether the engine plays the current item. */
export const nativeActive = computed(() => !!native() && native()!.id === playing()?.id);

/** The perceived volume: the slider's position cubed, as mpv does. */
const gain = (v: number) => Math.max(0, Math.min(1, v)) ** 3;

/**
 * Plays the queue's music through the native engine while it is mounted,
 * where native audio and the sample files exist. Mount it once, beside the
 * app's shell; it shows nothing.
 */
export function MusicEngine() {
  if (!sampleFiles().length) return null;
  const started = signal(false);
  // The ID the engine plays, and the one it moved to by itself (gapless or
  // crossfaded), which the store then catches up with.
  let current = "";
  let expect = "";
  let ended = false;
  // The engine has not yet reported the start of the track it was given.
  let fresh = false;
  // A seek holds the reported position until the engine arrives there.
  let seekTarget = { at: 0, until: 0 };

  const own = (p: Playable) => {
    current = p.id;
    ended = false;
    fresh = true;
    native.set({
      id: p.id,
      length: 0,
      seek: (seconds) => {
        // The store keeps the seek position until Play reopens the finished track.
        if (ended && untracked(paused)) return;
        seekTarget = { at: seconds, until: Date.now() + 800 };
        if (ended) {
          ended = false;
          fresh = true;
          Audio.play(trackOf(p), seconds);
          const next = untracked(upcoming);
          Audio.queueNext(next ? trackOf(next) : null);
        } else Audio.seek(seconds);
      },
    });
  };

  const upcoming = computed(() => {
    const p = playing();
    if (!isMusic(p) || sleep()?.kind === "track") return null;
    if (repeat() === "one") return p;
    const next = queue()[queueIndex() + 1] ?? (repeat() === "all" ? queue()[0] : undefined);
    return next && isMusic(next) ? next : null;
  });

  // Follow the playing item: play it, unless the engine moved there itself.
  effect(() => {
    const p = playing();
    if (!isMusic(p)) {
      if (untracked(native)) {
        Audio.stop();
        current = "";
        native.set(null);
      }
      return;
    }
    if (p.id === expect) {
      expect = "";
      return;
    }
    untracked(() => {
      own(p);
      engineError.set("");
      Audio.play(trackOf(p), position());
      started.set(true);
      if (paused()) Audio.pause();
      const next = upcoming();
      Audio.queueNext(next ? trackOf(next) : null);
    });
  });
  // Queue what follows, for a gapless or crossfaded change.
  effect(() => {
    const next = upcoming();
    if (!untracked(native)) return;
    Audio.queueNext(next ? trackOf(next) : null);
  });
  effect(() => {
    const stop = paused();
    if (!untracked(native)) return;
    if (stop) Audio.pause();
    else if (ended) untracked(() => native()?.seek(position()));
    else Audio.resume();
  });
  // Settings apply once the engine runs, and on each change.
  effect(() => {
    if (started()) Audio.setRate(audioRate());
  });
  effect(() => {
    if (started()) Audio.setVolume(gain(volume()));
  });
  effect(() => {
    const e = equalizer();
    if (started()) Audio.setEqualizer(e.gains, e.on);
  });
  effect(() => {
    if (started()) Audio.setCrossfade(crossfade());
  });
  effect(() => {
    if (started()) Audio.setNormalization(normalize());
  });
  effect(() => {
    if (started()) Audio.setBass(bass());
  });
  cleanup(() => {
    if (untracked(native)) Audio.stop();
    if (untracked(started)) Audio.setRate(1);
    native.set(null);
  });

  // The engine moved to `id` at a gapless change or a crossfade's start.
  const moved = (id: string, duration: number) => {
    const p = playing();
    if (p && id === p.id) {
      // Its first start keeps the resume point; a repeat starts at 0.
      if (!fresh && current === id) position.set(0);
      fresh = false;
      current = id;
      native.update((n) => n && { ...n, length: duration });
      return;
    }
    const index = queue()[queueIndex() + 1]?.id === id
      ? queueIndex() + 1
      : queue().findIndex((q) => q.id === id);
    if (index < 0) return;
    expect = id;
    batch(() => {
      if (index === queueIndex() + 1 || (repeat() === "all" && index === 0)) advance(1);
      else start(queue(), index, true);
      own(queue()[index]);
      fresh = false;
      native.update((n) => n && { ...n, length: duration });
    });
  };

  // The track ended with nothing queued: as the fixture clock's end.
  const finished = () => {
    ended = true;
    const stopAfterTrack = sleep()?.kind === "track";
    if (
      !stopAfterTrack && (queue()[queueIndex() + 1] || (repeat() === "all" && queue().length > 1))
    ) {
      advance(1);
      return;
    }
    batch(() => {
      if (stopAfterTrack) sleep.set(null);
      position.set(length());
      paused.set(true);
    });
    savePosition();
  };

  return (
    <>
      {started()
        ? (
          <AudioEvents
            onTime={(e) => {
              if (e.id !== current || playing()?.id !== current || ended) return;
              if (Date.now() < seekTarget.until && Math.abs(e.seconds - seekTarget.at) > 1.5) {
                return;
              }
              position.set(e.seconds);
            }}
            onDuration={(e) => native.update((n) => n && { ...n, length: e.seconds })}
            onTrack={(e) => {
              moved(e.id, e.duration);
              engineFormat.set(Audio.status()?.format ?? null);
            }}
            onEnd={(e) => {
              if (e.id === current && !ended) finished();
            }}
            onState={(e) => engineState.set(e.state)}
            onError={(e) => engineError.set(e.message)}
          />
        )
        : null}
    </>
  );
}
