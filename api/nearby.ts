// Devices around this app that the server can play on: Chromecasts and AirPlay speakers. The app
// finds them, because the server often stands in another network, and tells the server. From there
// they come back in the list of players (api/players.ts).
import { Nearby, type NearbyPlayer } from "heya-native";
import { signal, Storage, untracked } from "nsh";
import { failure, request, server, sessionVersion, way } from "./client";

const AGAIN = 5 * 60_000;
/** Set once this app has found a device. Only then it looks without being asked: the first search
 * can make the system ask whether Heya may use the local network. */
const KEY = "heya.devices.nearby";

export const finder = {
  available: () => Nearby.available(),
  players: () => Nearby.players(),
};
export const canLook = () => finder.available();
/** While a search that somebody waits for is under way. */
export const looking = signal(false);

let last: { session: number; text: string; at: number } | undefined;
/** The sign-in whose server is older and does not know devices. */
let older = -1;
let search: Promise<void> | undefined;
let searching = false;

/** Without `search` it reports nothing found. The server answers with devices that somebody typed. */
async function find(search: boolean) {
  const session = untracked(sessionVersion);
  if (!untracked(server) || older === session) return;
  const found: NearbyPlayer[] = search ? await finder.players().catch(() => []) : [];
  const devices = found.map((device) => ({ ...device, kind: device.kind as "cast" | "airplay" }));
  if (session !== untracked(sessionVersion)) return;
  if (devices.length) void Storage.setItem(KEY, "1");
  const body = { server: untracked(way), devices };
  const text = JSON.stringify(body);
  const known = last?.session === session ? last : undefined;
  if (known?.text === text && Date.now() - known.at < AGAIN - 1000) return;
  try {
    await request("PUT", "/v1/players/nearby", { body });
    last = { session, text, at: Date.now() };
  } catch (e) {
    if ([404, 405].includes(failure(e).status)) older = session;
  }
}

/** Looks for devices and tells the server. `asked` when somebody waits for the answer. */
export async function lookForDevices(asked = false) {
  const may = canLook() && (asked || !!(await Storage.getItem(KEY).catch(() => null)));
  // A report without a search does not answer somebody who waits for one.
  if (may && search && !searching) await search;
  if (asked && may) queueMicrotask(() => looking.set(!!search));
  if (!search) searching = may;
  search ??= find(may).catch(() => undefined).finally(() => {
    search = undefined;
    looking.set(false);
  });
  return search;
}

/** Looks again from time to time, while the server listens. */
export function keepLooking() {
  void lookForDevices();
  const timer = setInterval(() => void lookForDevices(), AGAIN);
  return () => clearInterval(timer);
}
