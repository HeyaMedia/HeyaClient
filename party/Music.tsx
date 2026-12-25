// The music of a party. It takes the place of the account's own player while the party lasts.
import { Audio, AudioEvents, type AudioTrack } from "heya-native";
import { batch, cleanup, computed, effect, signal, untracked } from "nsh";
import { resolveQueueEntries } from "../api/catalog";
import { sessionVersion } from "../api/client";
import {
  activeAudio,
  audioContext,
  type AudioPlayback,
  ListenedTime,
  loudnessGain,
  playAudio,
} from "../api/music";
import { recordListen } from "../api/songStore";
import type { Playable } from "../library";
import { engineFormat, engineState } from "../player/audio";
import {
  bass,
  comparing,
  crossfeed,
  equalizer,
  loudnessMode,
  loudnessTarget,
  musicQuality,
  native,
  normalize,
  partyControls,
  paused,
  position,
  showParty,
  volume,
} from "../store";
import { Conductor, type Loaded, type Report } from "./conductor";
import { serverNow, toLocal } from "./server";
import { room, you } from "./state";

interface Song extends Loaded {
  item: Playable;
  session: AudioPlayback;
  listened: ListenedTime;
}

let sequence = 0;
const track = (song: Song): AudioTrack => ({
  id: song.id,
  path: song.session.url,
  ...song.session.trim,
  ...audioContext(
    song.session.resolved.item,
    untracked(() => loudnessGain(song.session.resolved.loudness, loudnessMode(), loudnessTarget())),
  ),
});

export function PartyMusic(p: { report: (report: Report) => void }) {
  const version = untracked(sessionVersion);
  let gone = false;
  let current: Song | undefined;
  let ahead: Song | undefined;
  // It ended by itself, and its last seconds are still to be counted.
  let leaving: Song | undefined;
  const loaded = signal(false);

  const conductor = new Conductor<Song>({
    sound: "music",
    now: serverNow,
    room: () => untracked(room),
    apart: () => untracked(you)?.state === "apart",
    place: (ms) => position.set(ms / 1000),
    report: p.report,
    shows: (song, state) => {
      const old = current;
      current = song;
      if (song === ahead) ahead = undefined;
      old?.listened.interrupt();
      batch(() => {
        loaded.set(!!song);
        showParty(song?.item, state.place_ms / 1000);
        activeAudio.set(song ? { ...song.session.resolved, repeat: "off" } : null);
        native.set(
          song
            ? {
              id: song.item.id,
              length: song.session.duration,
              seek: (seconds) => untracked(partyControls)?.seek(seconds),
            }
            : null,
        );
      });
    },
    deck: {
      load: async (entry, preload) => {
        const id = entry.item?.id;
        if (!id) return;
        const [item] = await resolveQueueEntries([id]);
        if (!item?.serverAudio || gone) return;
        const session = await playAudio({ item: item.serverAudio.id, intent: "start" }, {
          version,
          progressId: item.serverAudio.id,
          wanted: () => !gone,
          quality: untracked(musicQuality),
          record: recordListen,
          preload: preload || undefined,
        });
        if (!session) return;
        // Another edition has other lengths, so nobody could keep in time with it.
        if (entry.file_id && session.resolved.file_id !== entry.file_id) {
          void session.close().catch(() => undefined);
          return;
        }
        const song: Song = {
          id: "party-audio/" + ++sequence,
          item,
          session,
          listened: new ListenedTime(),
        };
        if (preload) ahead = song;
        return song;
      },
      put: (song, place) => {
        Audio.play(track(song), place / 1000);
        // The engine may have started just now, at full volume.
        Audio.setVolume(untracked(volume) ** 3);
        Audio.pause();
      },
      follow: (song) => Audio.queueNext(song ? track(song) : null),
      startAt: (place, time) => {
        current?.listened.interrupt();
        Audio.pause();
        Audio.seek(place / 1000);
        Audio.startAt(toLocal(time));
      },
      pause: () => {
        current?.listened.interrupt();
        Audio.pause();
      },
      seek: (place) => Audio.seek(place / 1000),
      speed: (speed) => Audio.setRate(speed),
      state: () => {
        const now = Audio.status();
        if (!now?.id) return;
        return {
          id: now.id,
          place: (now.position - (now.delay ?? 0)) * 1000,
          stalled: now.state === "buffering",
        };
      },
      drop: (song) => {
        if (song === ahead) ahead = undefined;
        if (song === leaving) return;
        void song.session.close().catch(() => undefined);
      },
      clear: () => Audio.stop(),
    },
  });

  // Every change of the party, and once a second in between.
  effect(() => {
    room();
    untracked(() => queueMicrotask(() => gone || conductor.step()));
  });
  const beat = setInterval(() => conductor.step(), 1000);
  const plays = computed(() => {
    const state = room()?.state;
    return !!state?.playing && !state.waiting && you()?.state !== "apart";
  });
  effect(() => paused.set(!plays()));

  // The sound is this person's own. Only the speed and the order are the party's.
  effect(() => {
    if (loaded()) Audio.setVolume(volume() ** 3);
  });
  effect(() => {
    if (loaded()) Audio.setEqualizer(equalizer().gains, equalizer().on && !comparing());
  });
  effect(() => {
    if (loaded()) Audio.setBass(comparing() ? 0 : bass());
  });
  effect(() => {
    if (loaded()) Audio.setNormalization(normalize());
  });
  effect(() => {
    if (loaded()) Audio.setCrossfeed(crossfeed());
  });
  effect(() => {
    // One song ends where the next one begins, for everybody at the same time.
    if (loaded()) Audio.setCrossfade(0);
  });

  cleanup(() => {
    gone = true;
    clearInterval(beat);
    conductor.end();
    void leaving?.session.close().catch(() => undefined);
    Audio.setRate(1);
    batch(() => {
      native.set(null);
      activeAudio.set(null);
      engineState.set("stopped");
      engineFormat.set(null);
    });
  });
  const heard = (id: string) => current?.id === id ? current : undefined;
  return (
    <AudioEvents
      onTrack={(e) => {
        if (e.id === ahead?.id) {
          leaving = current;
          conductor.went(e.id);
        }
        engineFormat.set(Audio.status()?.format ?? null);
      }}
      onTime={(e) => {
        const song = heard(e.id);
        if (!song || untracked(engineState) !== "playing") return;
        song.listened.sample(e.seconds, 1);
        song.session.update(e.seconds, false, song.listened.ms);
      }}
      onRetired={(e) => {
        const song = heard(e.id) ?? (leaving?.id === e.id ? leaving : undefined);
        if (!song) return;
        if (e.finished) {
          const end = Math.max(song.session.duration, e.seconds);
          song.session.update(end, true, song.listened.ms);
        }
        if (song !== leaving) return;
        leaving = undefined;
        void song.session.close().catch(() => undefined);
      }}
      onState={(e) => {
        engineState.set(e.state);
        if (e.state !== "playing") current?.listened.interrupt();
      }}
      onError={() => conductor.step()}
    />
  );
}
