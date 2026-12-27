// The app with a voice that makes no sound and speaks for six seconds, and an engine that plays
// three seconds after a song opens.
import { effect } from "nsh";
import "../App";
import { engineState } from "../player/engine";
import { audioOutput } from "../player/sound";
import { type Voice, voiceOf } from "../player/RadioHost";

voiceOf.set((): Voice => {
  const run: Record<string, () => void> = {};
  let timers: ReturnType<typeof setTimeout>[] = [];
  const stop = () => timers.forEach(clearTimeout);
  return {
    volume: 1,
    on: (event, does) => {
      run[event] = does;
    },
    play: () => {
      stop();
      timers = [
        ...Array.from({ length: 6 }, (_, n) => setTimeout(() => run.progress?.(), n * 1000)),
        setTimeout(() => run.end?.(), 6000),
      ];
      return Promise.resolve();
    },
    pause: stop,
    preload: () => {},
    dispose: stop,
  };
});
audioOutput.set({ id: "speakers", name: "Speakers", stable: true });
effect(() => {
  if (engineState() === "buffering") setTimeout(() => engineState.set("playing"), 3000);
});
