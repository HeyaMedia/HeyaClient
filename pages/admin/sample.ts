// Half a minute of a file, to hear what it is. One sample plays at a time, and the
// person's own music waits until it is over.
import { AudioPlayer, cleanup, signal, untracked } from "nsh";
import { describe } from "../../api/client";
import * as matching from "../../api/matching";
import { paused, playing, volume } from "../../store";

/** The addresses work for 10 minutes. */
const fresh = 8 * 60_000;

export function samples() {
  /** The file that plays or is on its way. */
  const file = signal("");
  const loading = signal(false);
  const problem = signal("");
  const ready = new Map<string, { at: number; url: Promise<string> }>();
  let player: AudioPlayer | undefined;
  let resumes = false;

  function address(id: string) {
    const known = ready.get(id);
    if (known && Date.now() - known.at < fresh) return known.url;
    const url = matching.sample(id);
    ready.set(id, { at: Date.now(), url });
    url.catch(() => ready.delete(id));
    return url;
  }
  function silence() {
    player?.dispose();
    player = undefined;
  }
  function stop() {
    silence();
    file.set("");
    loading.set(false);
    if (resumes && untracked(playing)) paused.set(false);
    resumes = false;
  }
  async function play(id: string) {
    silence();
    problem.set("");
    file.set(id);
    loading.set(true);
    const current = () => untracked(file) === id;
    try {
      const url = await address(id);
      if (!current()) return;
      if (untracked(playing) && !untracked(paused)) {
        resumes = true;
        paused.set(true);
      }
      const made = player = new AudioPlayer(url, { volume: untracked(volume) });
      made.on("end", () => player === made && stop());
      await made.play();
      if (player === made) loading.set(false);
    } catch (e) {
      if (!current()) return;
      ready.delete(id);
      stop();
      problem.set(describe(e));
    }
  }
  cleanup(stop);
  return {
    file,
    loading,
    problem,
    /** Asks the server to make the sample, so that it starts at once later. */
    prepare: (id: string) => void address(id).catch(() => {}),
    toggle: (id: string) => untracked(file) === id ? stop() : void play(id),
    stop: () => {
      problem.set("");
      if (untracked(file)) stop();
    },
  };
}
export type Samples = ReturnType<typeof samples>;
