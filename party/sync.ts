// Keeping a player in time with the party: where it should be, and what brings it there.
// The numbers are those of notes/ROOMS-DESIGN.md. They are to be measured on the native app.
import type { Room, RoomState } from "./state";

export type Sound = "music" | "video";
const limits = {
  // `near`: nothing to do. `far`: a change of speed no longer catches up soon enough.
  music: { near: 40, far: 150, least: 0.002, most: 0.005 },
  video: { near: 40, far: 2000, least: 0.005, most: 0.03 },
};
/** A correction goes on until it is this close, so that it does not begin again at once. */
const settled = 10;
/** One jump in this time. Without a limit a slow connection would jump without end. */
export const jumpEvery = 10_000;

export type Step =
  | { do: "nothing" }
  | { do: "speed"; speed: number }
  | { do: "jump" };
/**
 * What to do about a difference. `off` is the player's place less the party's, in
 * milliseconds: above zero, the player is ahead and has to slow down.
 */
export function correct(
  sound: Sound,
  off: number,
  { correcting = false, sinceJump = Infinity }: { correcting?: boolean; sinceJump?: number } = {},
): Step {
  const { near, far, least, most } = limits[sound];
  const size = Math.abs(off);
  if (size <= (correcting ? settled : near)) return { do: "nothing" };
  if (size > far && sinceJump >= jumpEvery) return { do: "jump" };
  const part = Math.min(1, Math.max(0, (size - near) / (far - near)));
  const change = least + part * (most - least);
  return { do: "speed", speed: 1 - Math.sign(off) * change };
}

/** Where the party is at a time of the server. Below the start while it is still to begin. */
export function targetPlace(state: RoomState, now: number) {
  if (!state.playing || state.waiting) return state.place_ms;
  return state.place_ms + now - state.at;
}
/** What a player should do with the party's state. */
export type Want =
  | { do: "none" }
  | { do: "hold"; place: number }
  | { do: "start"; place: number; in: number }
  | { do: "run"; place: number };
export function wanted(state: RoomState, now: number): Want {
  // Nobody can play a locked entry. The party goes on, so the player waits for the next.
  if (!state.entry || state.locked) return { do: "none" };
  if (!state.playing || state.waiting) return { do: "hold", place: state.place_ms };
  const ahead = state.at - now;
  if (ahead > 0) return { do: "start", place: state.place_ms, in: ahead };
  const place = targetPlace(state, now);
  const length = state.item?.duration_ms ?? 0;
  // The end has come here, and the server's next state is on its way.
  if (length && place >= length) return { do: "hold", place: length };
  return { do: "run", place };
}
/** The state once the next entry has begun, when the server's own word is late. */
export function afterNext(state: RoomState, now: number): RoomState | undefined {
  const next = state.next;
  if (!state.playing || state.waiting || !next || next.at === null || now < next.at) return;
  return {
    entry: next.entry,
    item: next.item,
    locked: next.locked,
    edition: null,
    file_id: next.file_id,
    playing: true,
    place_ms: 0,
    at: next.at,
    waiting: null,
    next: null,
  };
}
/** The party's state that holds now. */
export const stateNow = (room: Room, now: number) => afterNext(room.state, now) ?? room.state;
