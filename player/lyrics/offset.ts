// Lyrics that run early or late: the correction is kept on the server, by song and account.
import { cleanup, effect, signal, Storage, untracked } from "nsh";
import type { Sheet } from "./model";
import { choose } from "./source";

export const step = 100;
const limit = 10000;
const clamp = (ms: number) => Math.max(-limit, Math.min(limit, Math.round(ms)));
/** Where earlier versions kept the corrections of this device. */
const old = "heya.lyrics-offsets";

const device = async () => JSON.parse(await Storage.getItem(old) ?? "{}") as Record<string, number>;

/** Hands this device's correction for a song to the server, once. */
async function takeOver(song: string, server: number) {
  const ms = (await device())[song];
  if (!ms) return null;
  // What the account has already set on the server counts.
  if (!server) await choose(song, { shift_ms: clamp(ms) });
  const { [song]: _, ...rest } = await device();
  await Storage.setItem(old, JSON.stringify(rest));
  return server ? null : clamp(ms);
}

export function lyricsShift(id: () => string, sheet: () => Sheet, loaded: () => boolean) {
  const value = signal(0);
  let saved = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting: { song: string; ms: number } | null = null;
  const flush = () => {
    clearTimeout(timer);
    const change = waiting;
    waiting = null;
    if (!change) return;
    void choose(change.song, { shift_ms: change.ms }).then(() => {
      if (change.song === untracked(id)) saved = change.ms;
    }, () => {
      // Not kept: show what the server still has.
      if (change.song === untracked(id) && !waiting) value.set(saved);
    });
  };
  cleanup(flush);
  effect(() => {
    id();
    return flush;
  });
  effect(() => {
    if (!loaded()) return;
    const song = id();
    const server = sheet().shift;
    let active = true;
    queueMicrotask(() => {
      if (!active || waiting) return;
      saved = server;
      value.set(server);
      void takeOver(song, server).then((ms) => {
        if (ms === null || !active || waiting) return;
        saved = ms;
        value.set(ms);
      }).catch(() => {});
    });
    return () => {
      active = false;
    };
  });
  return {
    /** Milliseconds that this song's lyrics are shown later. */
    value: () => value(),
    /** Shows it at once, and keeps it after the last step of a row of them. */
    set: (ms: number) => {
      value.set(clamp(ms));
      waiting = { song: untracked(id), ms: clamp(ms) };
      clearTimeout(timer);
      timer = setTimeout(flush, 600);
    },
  };
}
