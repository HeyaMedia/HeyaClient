// Corrections to lyrics that run early or late, by song, on this device.
import { signal, Storage, untracked } from "nsh";

export const step = 100;
const key = "heya.lyrics-offsets";
const offsets = signal<Record<string, number>>({});
void Storage.getItem(key).then((saved) => {
  if (saved) offsets.set({ ...JSON.parse(saved), ...untracked(offsets) });
}).catch(() => {});

/** Milliseconds that this song's lyrics are shown later. */
export const offsetOf = (id: string) => offsets()[id] ?? 0;

export function shiftLyrics(id: string, ms: number) {
  const { [id]: _, ...rest } = untracked(offsets);
  const kept = Object.entries(rest).slice(-499);
  const next = Object.fromEntries(
    ms ? [...kept, [id, Math.max(-30000, Math.min(30000, ms))]] : kept,
  );
  offsets.set(next);
  void Storage.setItem(key, JSON.stringify(next)).catch(() => {});
}
