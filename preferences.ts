// What someone chose for sound, picture, subtitles and Home. pages/settings/prefs.ts saves it.
import { batch, signal } from "nsh";
import { type HomeBanner, type SubtitleStyle } from "./api/profile";

// Settings › Music, Playback, Appearance and Home. The native audio path
// applies loudness and bass; the others apply in the app's own views.
/** Loudness normalization to -18 LUFS from ReplayGain tags or a measurement. The engine's default is on. */
export const normalize = signal(true);

export type LoudnessMode = "track" | "album" | "auto";

/** Which gain a server song gets while `normalize` is on. Automatic takes the
 * album's while the listener plays an album in order, else the song's. */
export const loudnessMode = signal<LoudnessMode>("auto");

/** The level server songs are adjusted to, in LUFS. */
export const loudnessTarget = signal(-18);

export function setLoudness(mode: LoudnessMode | "off") {
  batch(() => {
    normalize.set(mode !== "off");
    if (mode !== "off") loudnessMode.set(mode);
  });
}

export function setLoudnessTarget(lufs: number) {
  loudnessTarget.set(Math.max(-23, Math.min(-11, lufs)));
}

/** Headphone crossfeed in the desktop app's music player. */
export const crossfeed = signal(false);

export function setCrossfeed(on: boolean) {
  crossfeed.set(on);
}

/** The desktop app's streaming quality on this device, in kbps; 0 is the original file. */
export const musicQuality = signal(0);

/** Songs after the playing one that this device keeps ready to play without the server. */
export const songsAhead = signal(5);

/** The most space for songs on this device, in GB. 0 keeps none. */
export const songSpace = signal(5);

/** Name a new song in a system notification while another app is in front. */
export const songNotices = signal(false);
/** Songs with near tempos are mixed on their beats. It uses this computer's power, so each device
 * has its own choice. */
export const djMixing = signal(false);
/** The tab that Song information opens with. */
export type SongInfoTab = "track" | "playback" | "nerd";
export const songInfoTab = signal<SongInfoTab>("track");

/** Look for new versions of the desktop app, and load them. */
export const autoUpdates = signal(true);

/** The bass enhancer, from 0 (off) to 1. */
export const bass = signal(0);

/** While someone holds Compare, the music plays without what shapes its tone. */
export const comparing = signal(false);

/** Subtitle text size in the player. */
export const subtitleSize = signal<"Small" | "Medium" | "Large">("Medium");

/** The style that was chosen, or nothing: only a choice is saved with the account. */
export const subtitleStyle = signal<SubtitleStyle | undefined>(undefined);

/** The style that shows. The outline reads well over almost every picture. */
export const shownSubtitleStyle = (): SubtitleStyle => subtitleStyle() ?? "Outline";

/** The edition a title opens with when it has several, such as "Director's Cut"; "" for the first. */
export const preferredEdition = signal("");

/** The tallest picture Automatic picks on this device; 0 has no limit. */
export const pictureLimit = signal(0);

export const pictureLimits = [1080, 720, 480];

/** What a server converts music to, in kbit/s. */
export const musicBitrates = [320, 256, 192, 128];

/** The interface text size relative to the system's; 0 follows the system. */
export const textScale = signal(0);

/** What the large banner on Home shows. */
export const homeBanner = signal<HomeBanner>("mixed");

/** The rows of Home in order, and whether each shows. */
export const homeRows = signal<{ id: string; shown: boolean }[]>(
  [
    "watching",
    "for-you",
    "movies",
    "top-rated",
    "series",
    "albums",
    "artists",
    "anime",
    "books",
  ].map((id) => ({ id, shown: true })),
);
