// The radio host speaks between two songs, over the beginning of the second one, which is quieter
// meanwhile. The words are made while the song before plays. Without them in time, the music goes
// on as always.
import { AudioPlayer, cleanup, computed, effect, signal, untracked } from "nsh";
import { shownLanguage, t } from "../i18n";
import { aiTasks } from "../api/ai";
import { activeAudio } from "../api/music";
import { aiTrouble } from "../api/aiTrouble";
import { failure } from "../api/client";
import { makeBreak, radioHost, readRadioHost, sampleVoice } from "../api/radioHost";
import { notify } from "../components/Toast";
import { paused, playing, queue, trackId, volume } from "../store";
import { engineState } from "./engine";
import { crossfade, duck } from "./sound";

/** How loud the music stays while the host speaks: 18 dB less, as the voices are soft. */
const UNDER = 0.12;
/** The music sinks in about one second and comes back in two, in even steps to the ear. */
const STEP_TIME = 40;
const DOWN = UNDER ** (1 / 25);
const UP = UNDER ** (-1 / 50);
/** The voice ends this long before the song does, or the break is left out. */
const REST = 10_000;
/** A next song shorter than this has no room for a break. */
const SHORT = 25_000;
/** A song has to stay this long before words are made for its end. Each break costs money. */
const SETTLED = 8000;
/** The song is heard this long before the voice, also when it had to load first. */
const LEAD = 800;
/** Without a sign of the voice for this long, the music comes back. */
const SILENT = 4000;

export interface Voice {
  on: (event: "progress" | "end" | "error", run: () => void) => void;
  play: () => Promise<void>;
  pause: () => void;
  preload: () => void;
  dispose: () => void;
  volume: number;
}
/** The player of the voice, beside the one of the music. Tests put their own here. */
export const voiceOf = signal<(url: string) => Voice>((url) =>
  new AudioPlayer(url) as unknown as Voice
);

/** The voice that somebody tries in the settings. `sound` is there once the server sent it. */
const trial = signal<{ name: string; text: string; sound: Voice | null } | null>(null);
const trialHeard = signal(false);
let trying: AbortController | undefined;
/** Which voice is tried, what it says, and whether it still waits for its sound. */
export const triedVoice = computed(() => trial()?.name);
export const trialText = computed(() => trial()?.text ?? "");
export const trialWaits = computed(() => !!trial() && !trial()!.sound);

export function stopTrial() {
  trying?.abort();
  trying = undefined;
  untracked(trial)?.sound?.dispose();
  trial.set(null);
  trialHeard.set(false);
}

/** Lets one voice say a few words as the host would. The same voice again stops it. */
export async function tryVoice(name: string, language: string, character?: string) {
  const same = untracked(triedVoice) === name;
  stopTrial();
  if (same) return;
  const mine = trying = new AbortController();
  trial.set({ name, text: "", sound: null });
  try {
    const { text, url } = await sampleVoice(name, language, character, mine.signal);
    if (trying !== mine) return;
    const failed = () => {
      if (trying !== mine) return;
      stopTrial();
      notify(t("This voice could not be played."), { tone: "poor" });
    };
    if (!url) return failed();
    const sound = untracked(voiceOf)(url);
    let watch = setTimeout(failed, SILENT * 2);
    mine.signal.addEventListener("abort", () => clearTimeout(watch));
    sound.on("progress", () => {
      if (trying !== mine) return;
      trialHeard.set(true);
      clearTimeout(watch);
      watch = setTimeout(failed, SILENT);
    });
    sound.on("end", () => {
      if (trying === mine) stopTrial();
    });
    sound.on("error", failed);
    trial.set({ name, text, sound });
    await sound.play().catch(failed);
  } catch (e) {
    if (trying !== mine) return;
    stopTrial();
    notify(aiTrouble(failure(e).code), { tone: "poor" });
  }
}

const songKey = () => {
  const now = playing();
  return now?.serverAudio?.kind === "track" ? trackId(now) : "";
};
/** How long a song lasts, in milliseconds. 0: not known. */
const lengthOf = (item: { duration: number } | null | undefined) => (item?.duration ?? 0) * 1000;
const draw = (from: number, to: number) =>
  from + Math.floor(Math.random() * (Math.max(from, to) - from + 1));

export function RadioHost() {
  const offered = computed(() => aiTasks().includes("host"));
  effect(() => {
    if (offered()) void readRadioHost().catch(() => {});
    else radioHost.set(null);
  });
  const on = computed(() => offered() && !!radioHost()?.on);

  /** Songs until the next break, the playing one included. 0: not counted yet. */
  let left = 0;
  let last = "";
  const due = signal(false);
  let asked: AbortController | undefined;
  let ready: { before: string; text: string; length: number; voice: Voice } | undefined;
  const speaks = signal<Voice | null>(null);
  const heard = signal(false);
  let watch: ReturnType<typeof setTimeout> | undefined;
  /** Takes the notice with the words back. It shows as long as the host speaks. */
  let quiet: (() => void) | undefined;

  function forget() {
    asked?.abort();
    asked = undefined;
    ready?.voice.dispose();
    ready = undefined;
    due.set(false);
  }
  function hush() {
    clearTimeout(watch);
    quiet?.();
    quiet = undefined;
    untracked(speaks)?.dispose();
    speaks.set(null);
    heard.set(false);
  }
  function listen(voice: Voice) {
    clearTimeout(watch);
    watch = setTimeout(() => {
      if (untracked(speaks) === voice) hush();
    }, SILENT);
  }

  function moved(key: string) {
    hush();
    const now = untracked(radioHost);
    if (!key || !now || !untracked(on)) {
      left = 0;
      return forget();
    }
    const said = ready?.before === key ? ready : undefined;
    if (said) ready = undefined;
    forget();
    left = said || left <= 1 ? draw(now.songs_from, now.songs_to) : left - 1;
    due.set(left === 1);
    if (!said) return;
    const song = lengthOf(untracked(playing));
    if (song && LEAD + said.length + REST + untracked(crossfade) * 1000 > song) {
      return said.voice.dispose();
    }
    stopTrial();
    speaks.set(said.voice);
    quiet = notify(t("Radio host (AI voice): {text}", { text: said.text }), {
      action: { label: t("Stop"), run: hush },
      stays: true,
    });
  }
  effect(() => {
    const key = songKey();
    on();
    if (key === last && (untracked(on) ? left > 0 : left === 0)) return;
    last = key;
    untracked(() => moved(key));
  });

  const next = computed(() => {
    const id = activeAudio()?.next_id;
    const item = id ? queue().find((one) => trackId(one) === id) : undefined;
    return item?.serverAudio?.kind === "track" ? item : undefined;
  });
  effect(() => {
    const item = due() && !paused() && volume() > 0 ? next() : undefined;
    const now = untracked(playing);
    if (!item || !now?.serverAudio || trackId(item) === trackId(now)) return;
    const length = lengthOf(item);
    if (length && length < SHORT) return;
    const timer = setTimeout(() => {
      due.set(false);
      const mine = asked = new AbortController();
      void makeBreak(
        now.serverAudio!.id,
        item.serverAudio!.id,
        untracked(shownLanguage),
        mine.signal,
      ).then(({ text, url, length }) => {
        if (asked !== mine || !url) return;
        const voice = untracked(voiceOf)(url);
        voice.preload();
        ready = { before: trackId(item), text, length, voice };
      }).catch(() => {});
    }, SETTLED);
    cleanup(() => clearTimeout(timer));
  });

  effect(() => {
    const voice = speaks();
    if (!voice) return;
    voice.on("progress", () => {
      heard.set(true);
      listen(voice);
    });
    voice.on("end", hush);
    voice.on("error", hush);
  });
  // Only one of them speaks.
  effect(() => {
    if (trial()) untracked(hush);
  });
  effect(() => {
    const loud = Math.min(1, volume() ** 3);
    for (const voice of [speaks(), trial()?.sound]) {
      if (voice) voice.volume = loud;
    }
  });
  effect(() => {
    const voice = speaks();
    if (!voice) return;
    if (paused() || engineState() !== "playing") {
      clearTimeout(watch);
      return voice.pause();
    }
    const timer = setTimeout(() => {
      listen(voice);
      void voice.play().catch(hush);
    }, LEAD);
    cleanup(() => clearTimeout(timer));
  });
  effect(() => {
    const goal = (speaks() && heard()) || trialHeard() ? UNDER : 1;
    const timer = setInterval(() => {
      const now = untracked(duck);
      const to = goal < now ? Math.max(goal, now * DOWN) : Math.min(goal, now * UP);
      if (to === now) clearInterval(timer);
      else duck.set(to);
    }, STEP_TIME);
    cleanup(() => clearInterval(timer));
  });
  cleanup(() => {
    forget();
    hush();
    stopTrial();
    duck.set(1);
  });
  return null;
}
