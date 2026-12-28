// The account's players: what each signed-in client plays, and commands from
// one to another. The event stream (api/events.ts) delivers both.
import { computed, signal } from "nsh";
import { t } from "../i18n";
import { report, request, type Schema } from "./client";

export type PlayerCommand = Schema["Command"];
/** What reaches this player: a device's command, or a message from an administrator. */
export type Received =
  | Schema["Command"]
  | { command: "message"; text: string; from: string };
export type RemotePlayer = Schema["PlayerView"] & {
  /** When the position was right, on this device's clock. */
  at: number;
};

/** What is open here is told this often. The server forgets a playback after 30 s of silence. */
export const TELL_EVERY = 10_000;

export const players = signal<RemotePlayer[]>([]);
export const otherPlayers = computed(() => players().filter((player) => !player.this));
export type SeenCastDevice = Schema["SeenCastDevice"];
export const readCastHistory = (signal: AbortSignal) =>
  request("GET", "/v1/players", { query: { cast_history: true }, signal });

export async function readPlayerTitles(ids: string[], signal: AbortSignal) {
  const page = await request("POST", "/v1/browse/resolve", { body: { ids }, signal });
  return Object.fromEntries(page.items.map(({ id, title }) => [id, title]));
}
/** The other device that plays, or else one that is paused with something open. */
export const remotePlayer = computed(() => {
  const open = otherPlayers().filter((player) => player.item);
  return open.find((player) => !player.paused) ??
    open.find((player) => player.state === "connecting") ?? open[0];
});
/** The Chromecast that the server steers for this account, from its start to its stop. */
export const castPlayer = computed(() => {
  const open = otherPlayers().filter((player) => player.kind === "cast" && player.item);
  return open.find((player) => !player.paused) ??
    open.find((player) => player.state === "connecting") ?? open[0];
});
export const playerName = (player: RemotePlayer) => player.name || t("Another device");

/** The position now, in seconds. */
export function remotePosition(player: RemotePlayer) {
  const still = player.paused || player.state === "connecting";
  const ms = (player.position_ms ?? 0) + (still ? 0 : Date.now() - player.at);
  return Math.min(ms, player.duration_ms ?? ms) / 1000;
}

export const commandPlayer = (id: string, body: PlayerCommand) =>
  request("POST", "/v1/players/{id}/commands", { path: { id }, body });
export const reportPlayer = (body: Schema["Playing"]) => report("/v1/players/current", { body });

const receivers = new Set<(command: Received) => void>();
/** Receives the commands that other devices and administrators send to this one. */
export function onPlayerCommand(receive: (command: Received) => void) {
  receivers.add(receive);
  return () => {
    receivers.delete(receive);
  };
}
export function receiveCommand(command: Received) {
  for (const receive of [...receivers]) receive(command);
}

/** Playing audio keeps the event stream open in the background, so other devices keep control. */
export const listening = signal(false);

/** Sets the mode of the account's Autopilot, or turns it off with null. */
export const chooseDj = (dj: Schema["GuestDj"] | null) =>
  request("PUT", "/v1/queue/dj", { body: { dj } });
