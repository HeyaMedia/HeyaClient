// What the native audio engine says about the playing item, for the bar, the
// song details and the visualizer. The two players write it.
import { computed, signal } from "nsh";
import type { Playable } from "../library";
import { native, playing } from "../store";

/** The engine's state: "stopped", "buffering", "playing" or "paused". */
export const engineState = signal("stopped");
/** The playing file's format ("FLAC · 44.1 kHz · Stereo"), while the engine plays. */
export const engineFormat = signal<string | null>(null);
/** Whether the engine plays the current item. */
export const nativeActive = computed(() => !!native() && native()!.id === playing()?.id);
/** A song, not an episode, a chapter, a station or a video. */
export const isMusic = (p?: Playable) => !!p?.album && !p.live && !p.video;
