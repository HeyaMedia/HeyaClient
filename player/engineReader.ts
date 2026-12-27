// Asks the audio engine what it does, in the words of engineFacts.ts.
import type { AudioChange } from "heya-native";
import type { SongEdges } from "../api/music";
import { Audio } from "./audio";
import { type ChangeReason, type ChangeWay, engineFacts, type SongChange } from "./engineFacts";

function reason(change: AudioChange): ChangeReason | undefined {
  const { why, songBpm, nextBpm } = change;
  const which = change.which === "next" ? "next" : "song";
  switch (why) {
    case "tempos_apart":
      return songBpm && nextBpm ? { code: why, song: songBpm, next: nextBpm } : undefined;
    case "no_steady_beat":
    case "beats_not_measured":
    case "ends_not_measured":
      return { code: why, which };
    case "same_album":
    case "no_place":
    case "dj_off":
    case "chosen":
    case "skipped":
    case "off":
      return { code: why };
  }
}

function song(change: AudioChange | undefined | null, title?: string): SongChange | undefined {
  if (!change) return;
  const { songBpm, nextBpm, speed, beats } = change;
  return {
    title,
    way: change.way as ChangeWay,
    reason: reason(change),
    overlapMs: change.overlapMs ?? undefined,
    atMs: change.atMs ?? undefined,
    dj: songBpm && nextBpm && speed && beats
      ? { song: songBpm, next: nextBpm, speed, beats, bassAtMs: change.bassAtMs ?? undefined }
      : undefined,
  };
}

/** `titles` has the songs that the engine holds or held, by their keys. */
export function readEngine(
  current: { stored?: string; storedBytes?: number; edges?: SongEdges | null } | undefined,
  titles: Map<string, string>,
) {
  const facts = Audio.facts();
  if (!facts || !current) return engineFacts.set(undefined);
  const { leftRms, rightRms } = Audio.levels();
  const level = Math.sqrt((leftRms ** 2 + rightRms ** 2) / 2);
  const { edges } = current;
  engineFacts.set({
    source: current.stored
      ? { from: "disk", loaded: 1, bytes: current.storedBytes }
      : { from: "network" },
    buffer: { ms: facts.readyMs, dropouts: facts.dropouts },
    gainDb: facts.gainDb,
    levelDb: level > 0 ? 20 * Math.log10(level) : undefined,
    ends: edges
      ? {
        soundStartMs: edges.sound_start_ms ?? undefined,
        soundEndMs: edges.sound_end_ms ?? undefined,
        fadeInEndMs: edges.fade_in_end_ms ?? undefined,
        fadeOutStartMs: edges.fade_out_start_ms ?? undefined,
      }
      : undefined,
    last: song(facts.last, titles.get(facts.last?.song ?? "")),
    next: song(facts.next, titles.get(facts.next?.next ?? "")),
    mixing: facts.mixSpeed
      ? {
        speed: facts.mixSpeed,
        backInMs: facts.mixBackMs ?? undefined,
        beat: facts.mixBeat ?? undefined,
        beats: facts.last?.beats ?? undefined,
      }
      : undefined,
  });
}
