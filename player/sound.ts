// The equalizer, the profiles of the outputs and the crossfade.
import { bass, crossfeed } from "../preferences";
import { inBrowser } from "./audio";
import { computed, signal, untracked } from "nsh";
import { later, said, t } from "../i18n";
import { type AudioOutputDevice } from "heya-native";
import type { HeadphoneCorrection } from "../api/autoEq";

// A ten-band equalizer, from 31 Hz to 16 kHz, in decibels. The native audio
// path applies it; the browser keeps the settings only.
export const bands = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
export const presets: Record<string, number[]> = {
  [later("Flat")]: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [later("Bass boost")]: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  [later("Vocal")]: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
  [later("Treble")]: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  [later("Loudness")]: [5, 4, 2, 0, -1, -1, 0, 2, 4, 5],
};
export interface ToneEqualizer {
  on: boolean;
  preset: string;
  gains: number[];
}

/** The default EQ, saved by the account's preferences. */
export const equalizer = signal<ToneEqualizer>({
  on: false,
  preset: "Flat",
  gains: presets.Flat,
});

export interface OutputEqualizerProfile {
  tone?: ToneEqualizer;
  correction?: HeadphoneCorrection;
}

export const audioOutput = signal<AudioOutputDevice | null>(null);
const outputNames: Record<string, string> = {
  "This browser": later("This browser"),
  Headphones: later("Headphones"),
  "System default": later("System default", "the sound output of the computer"),
};
/** The name of the output. The names of devices stay as they are. */
export const outputName = () => {
  const name = audioOutput()?.name;
  return name && Object.hasOwn(outputNames, name) ? said(outputNames[name]) : name;
};
export const outputProfilesReady = signal(false);
export const outputProfiles = signal<Record<string, OutputEqualizerProfile>>({});
export const profileOutputId = computed(() => {
  const device = audioOutput();
  return device?.stable && outputProfilesReady() ? device.id : null;
});
const outputProfile = computed(() => {
  const id = profileOutputId();
  const profiles = outputProfiles();
  return id && Object.hasOwn(profiles, id) ? profiles[id] : undefined;
});
export const outputTone = computed(() => outputProfile()?.tone ?? equalizer());
export const outputToneSaved = computed(() => !!outputProfile()?.tone);
export const outputCorrection = computed(() => outputProfile()?.correction);
/** Whether something shapes the tone: what Compare leaves out. */
export const toneShaped = computed(() =>
  outputTone().on || !!outputCorrection()?.enabled || (bass() > 0 && !inBrowser) ||
  crossfeed()
);

export function setOutputProfile(id: string, change: Partial<OutputEqualizerProfile>) {
  if (id !== untracked(profileOutputId)) return;
  outputProfiles.update((profiles) => {
    const existing = Object.hasOwn(profiles, id) ? profiles[id] : undefined;
    const profile = { ...existing, ...change };
    const next = { ...profiles };
    if (profile.tone || profile.correction) next[id] = profile;
    else delete next[id];
    return next;
  });
}

export function setOutputTone(tone: ToneEqualizer) {
  const id = untracked(profileOutputId);
  if (id && untracked(outputToneSaved)) setOutputProfile(id, { tone });
  else equalizer.set(tone);
}

export function setOutputToneBand(index: number, gain: number) {
  const { gains } = untracked(outputTone);
  setOutputTone({
    on: true,
    preset: t("Custom"),
    gains: gains.map((value, i) => i === index ? gain : value),
  });
}
/** Seconds a song's end overlaps the next one's start; 0 lets the loudness of both decide
 * (MixRamp). An album in its order always plays without gaps. */
export const crossfade = signal(0);
/** The value of `crossfade` for Off: no overlap at all. The profile takes a number only, and apps
 * from before play it as good as gapless. */
export const NO_OVERLAP = 0.01;
/** The chosen seconds, without the two choices that are none. */
export const fixedFade = () => crossfade() > NO_OVERLAP ? crossfade() : 0;
/** The longest time that two songs sound together with MixRamp, in seconds. */
export const LONGEST_RAMP = 35;
/** How loud the music is while the radio host speaks over it. 1: as chosen. */
export const duck = signal(1);
