// Gives the audio engine what the listener chose for the sound, now and at each change.
import { Audio } from "heya-native";
import { effect } from "nsh";
import { equalizer } from "../store";
import { bass, comparing, crossfeed, normalize } from "../preferences";

/** For a component that plays through the engine. Nothing is sent while `ready` says no. */
export function applySound(ready: () => boolean) {
  effect(() => {
    const { gains, on } = equalizer();
    if (ready()) Audio.setEqualizer(gains, on && !comparing());
  });
  effect(() => {
    if (ready()) Audio.setBass(comparing() ? 0 : bass());
  });
  effect(() => {
    if (ready()) Audio.setNormalization(normalize());
  });
  effect(() => {
    if (ready()) Audio.setCrossfeed(!comparing() && crossfeed());
  });
}
