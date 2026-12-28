// Devices around this app that the server can play on: Chromecasts and AirPlay receivers. The app
// finds them, because the server often stands in another network, and tells the server. From there
// they come back in the list of players (api/players.ts).
import { Nearby, type NearbyPlayer, NearbyScan } from "heya-native";
import { signal, Storage, untracked } from "nsh";
import { failure, request, type Schema, server, sessionVersion, way } from "./client";

const AGAIN = 5 * 60_000;
/** Set once this app has found a device. Only then it looks without being asked: the first search
 * can make the system ask whether Heya may use the local network. */
const KEY = "heya.devices.nearby";

export const finder: {
  available: () => boolean;
  players: () => Promise<NearbyPlayer[]>;
  scan?: () => Pick<NearbyScan, "next" | "dispose">;
} = {
  available: () => Nearby.available(),
  players: () => Nearby.players(),
  scan: () => new NearbyScan(),
};
export const canLook = () => finder.available();
/** While a search that somebody waits for is under way. */
export const looking = signal(false);
const deniedAt = signal<number>();
export const localNetworkDenied = () => deniedAt() === sessionVersion();

let last: { session: number; text: string; at: number } | undefined;
/** The sign-in whose server is older and does not know devices. */
let older = -1;
/** A server that can take a report but cannot check remembered receivers. */
let olderReport = -1;
let search: Promise<void> | undefined;
let searching = false;

/** Without `search` it reports nothing found. The server answers with devices that somebody typed. */
async function find(search: boolean) {
  const session = untracked(sessionVersion);
  if (!untracked(server) || older === session) return;
  let denied = false;
  const found: NearbyPlayer[] = search
    ? await finder.players().catch((error) => {
      denied = (error instanceof Error ? error.message : error) === "local_network_denied";
      return [];
    })
    : [];
  if (session !== untracked(sessionVersion)) return;
  if (search) deniedAt.set(denied ? session : undefined);
  await tell(found, session);
}

async function tell(
  found: NearbyPlayer[],
  session: number,
  checkKnown = false,
  signal?: AbortSignal,
) {
  if (session !== untracked(sessionVersion) || older === session || signal?.aborted) return;
  const devices = found.flatMap((device): Schema["NearbyDevice"][] => {
    const kind = device.kind;
    return kind === "cast" || kind === "airplay" ? [{ ...device, kind }] : [];
  });
  if (devices.length) void Storage.setItem(KEY, "1");
  const check = checkKnown && olderReport !== session;
  const body = { server: untracked(way), devices, ...(check ? { check_known: true } : {}) };
  const text = JSON.stringify(body);
  const known = last?.session === session ? last : undefined;
  if (!check && known?.text === text && Date.now() - known.at < AGAIN - 1000) return;
  try {
    await request("PUT", "/v1/players/nearby", { body, signal });
    if (!signal?.aborted && session === untracked(sessionVersion)) {
      last = { session, text, at: Date.now() };
    }
  } catch (e) {
    if (signal?.aborted || session !== untracked(sessionVersion)) return;
    const status = failure(e).status;
    if ([404, 405].includes(status)) older = session;
    if (check && [400, 422].includes(status)) {
      olderReport = session;
      await tell(found, session, false, signal);
    }
  }
}

let watchers = 0;

/** Reports incremental discovery results while the picker is open. */
export function watchForDevices(first: () => void) {
  const close = new AbortController();
  const version = untracked(sessionVersion);
  if (!untracked(server) || older === version || !canLook() || !finder.scan) {
    void lookForDevices(true).then(() => !close.signal.aborted && first());
    return () => close.abort();
  }
  const scan = finder.scan();
  let ready = false;
  let found: NearbyPlayer[] = [];
  let denied = false;
  watchers++;
  queueMicrotask(() => {
    if (!close.signal.aborted) looking.set(true);
  });
  const here = () => !close.signal.aborted && version === untracked(sessionVersion);
  const refresh = () => tell(found, version, ready && !denied, close.signal);
  const timer = setInterval(() => {
    if (here()) void refresh();
  }, AGAIN);
  const finish = () => {
    if (ready || !here()) return;
    ready = true;
    looking.set(false);
    first();
  };
  void (async () => {
    await search;
    while (here()) {
      const update = await scan.next();
      if (!here() || !update) break;
      found = update.devices;
      denied = update.denied;
      if (update.ready) deniedAt.set(denied ? version : undefined);
      await tell(found, version, update.ready && !denied, close.signal);
      if (update.ready) finish();
    }
  })().catch(() => undefined).finally(finish);
  return () => {
    close.abort();
    clearInterval(timer);
    scan.dispose();
    watchers--;
    if (!watchers) looking.set(false);
  };
}

/** Looks for devices and tells the server. `asked` when somebody waits for the answer. */
export async function lookForDevices(asked = false) {
  if (watchers && !asked) return;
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
