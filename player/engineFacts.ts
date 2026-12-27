// What the audio engine knows about itself, for the folded part of Song information. A field that
// is not measured is left out: nothing here is ever 0 for "unknown".
import { signal } from "nsh";

/** How one song follows another. */
export type ChangeWay = "cut" | "gapless" | "seconds" | "mixramp" | "dj";

/** Why the way is not a closer one. The panel has the words, the engine the numbers. */
export type ChangeReason =
  | { code: "same_album" }
  | { code: "tempos_apart"; song: number; next: number }
  | { code: "no_steady_beat"; which: "song" | "next" }
  | { code: "beats_not_measured"; which: "song" | "next" }
  | { code: "not_on_device"; which: "song" | "next" }
  | { code: "no_place" }
  | { code: "dj_off" }
  | { code: "ends_not_measured"; which: "song" | "next" }
  | { code: "chosen" }
  | { code: "skipped" }
  | { code: "off" };

export interface SongChange {
  /** The title of the other song: the one before, or the one after. */
  title?: string;
  way: ChangeWay;
  reason?: ChangeReason;
  /** How long both sound. */
  overlapMs?: number;
  /** Where it begins in the song that goes. */
  atMs?: number;
  dj?: {
    /** Beats a minute of the song that goes, and of the one that comes. */
    song: number;
    next: number;
    /** How much faster the next song plays while both sound: 1.04 is 4 % faster. */
    speed: number;
    beats: number;
    /** Where the basses change over, in the song that goes. */
    bassAtMs?: number;
  };
}

export interface EngineFacts {
  source?: {
    from: "disk" | "cache" | "network";
    /** From 0 to 1. */
    loaded?: number;
    bytes?: number;
  };
  /** Sound that is ready to play, and how often there was none since the app started. */
  buffer?: { ms?: number; dropouts?: number };
  /** The gain in use, in dB. */
  gainDb?: number;
  /** The level now, in dBFS. */
  levelDb?: number;
  /** The measured ends of the song. */
  ends?: {
    soundStartMs?: number;
    soundEndMs?: number;
    fadeInEndMs?: number;
    fadeOutStartMs?: number;
  };
  last?: SongChange;
  next?: SongChange;
  /** Only while a DJ mix runs, or while the song returns to its own tempo. */
  mixing?: {
    speed: number;
    /** Until the song has its own tempo again. */
    backInMs?: number;
    beat?: number;
    beats?: number;
  };
}

/** Undefined while nobody looks, and while the engine says nothing. */
export const engineFacts = signal<EngineFacts | undefined>(undefined);

let watching = 0;
/** Whether somebody looks. The engine is asked a few times a second only then. */
export const engineWatched = signal(false);

/** Call it when the part opens, and the answer when it closes. */
export function watchEngine() {
  watching++;
  engineWatched.set(true);
  let on = true;
  return () => {
    if (!on) return;
    on = false;
    if (--watching) return;
    engineWatched.set(false);
    engineFacts.set(undefined);
  };
}
