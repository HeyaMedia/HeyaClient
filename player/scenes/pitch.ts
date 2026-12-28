import type { Heard } from "./music";

/** Where the loudest of the notes lie, from 0 for low to 1. A scene draws the melody with it. */
export function pitchOf(heard: Heard) {
  const bands = heard.bands;
  if (!bands?.length) return 0.25 + heard.mid * 0.6;
  let sum = 0;
  let all = 1e-4;
  // Below are the drums, and above only hiss.
  const [low, top] = [Math.floor(bands.length * 0.16), Math.floor(bands.length * 0.75)];
  for (let i = low; i < top; i++) {
    const much = (bands[i] ?? 0) ** 3;
    sum += much * (i - low) / (top - low);
    all += much;
  }
  return Math.min(1, Math.max(0, (sum / all - 0.12) * 1.5));
}
