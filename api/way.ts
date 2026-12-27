// The way to the server: when somebody typed an http address, the app finds the server's https
// address and uses it. `server` in api/client.ts stays the server's name on this device.
//
// An address gets the session token only after it proved, in the same check, that it is the
// server this app knows: it signs a new random challenge with the key that the server named
// first. The question for that carries no token and follows no redirect.
import { ServerProof } from "heya-native";
import { computed, effect, network, platform, signal, Storage, untracked, wakeCount } from "nsh";
import {
  askWay,
  dropWay,
  endForeign,
  link,
  localOnly,
  onSignIn,
  request,
  restored,
  type Schema,
  server,
  sessionVersion,
  setWay,
  signedIn,
  way,
} from "./client";
import { privateAddress } from "./network";
import { expanded, paused, playing } from "../store";

const VERSION = 1;
const PATIENCE = 5000;
/** The most addresses of a list that one check asks. */
const MOST = 4;

/** What this device knows of the server at a typed address. */
interface Known {
  id: string;
  key: string;
  /** The https address that worked last. */
  way?: Schema["Address"];
}
/**
 * Addresses that the pages can use and the players cannot. Only for this run: the server may
 * have been about to start again.
 */
const unfit = new Set<string>();
const place = "heya.server.keys";
const isKnown = (value: unknown): value is Known =>
  typeof (value as Known | null)?.id === "string" && typeof (value as Known).key === "string";
async function readAll(): Promise<Record<string, Known>> {
  try {
    const all: unknown = JSON.parse(await Storage.getItem(place) ?? "{}");
    return Object.fromEntries(Object.entries(all ?? {}).filter(([, value]) => isKnown(value)));
  } catch {
    return {};
  }
}
async function keep(address: string, known: Known | undefined) {
  const all = await readAll();
  if (known) all[address] = known;
  else delete all[address];
  await Storage.setItem(place, JSON.stringify(all)).catch(() => {});
}
// Only a new sign-in may change the key of a server.
onSignIn((address) => {
  unfit.clear();
  return keep(address, undefined);
});

/** An https address as the server writes it, and nothing beside scheme, host and port. */
export function usable(url: unknown): url is string {
  if (typeof url !== "string" || !/^https:\/\/[^\s/?#@\\]+$/.test(url)) return false;
  try {
    const { protocol, hostname, username, password } = new URL(url);
    return protocol === "https:" && !!hostname && !username && !password;
  } catch {
    return false;
  }
}

/** Whether only a home network, or a private one such as Tailscale, leads to this address. */
export function atHome(address: string) {
  const host = /^[a-z]+:\/\/(\[[^\]]*\]|[^/:]*)/i.exec(address)?.[1].toLowerCase()
    .replace(/^\[|\]$|\.$/g, "") ?? "";
  if (/^169\.254\.|^fe[89ab][0-9a-f]:/.test(host) || privateAddress(host)) return true;
  return !/[.:]/.test(host) || /\.(local|localhost|ts\.net)$/.test(host);
}
/**
 * The addresses to try, the best first. From a typed address at home, one for outside would send
 * every film through the router and back.
 */
function candidates(typed: string, list: Schema["Address"][]) {
  const at = (place: Schema["Address"]["place"]) => list.filter((one) => one.place === place);
  return (atHome(typed) ? at("home") : [...at("outside"), ...at("home")])
    .filter((one) => usable(one.url));
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Whether the server that this app knows answers at `url`. */
async function proves(url: string, { id, key }: Known): Promise<boolean> {
  const challenge = hex(crypto.getRandomValues(new Uint8Array(32)));
  const body: Schema["Challenge"] = { challenge, url };
  try {
    const answer = await fetch(url + "/v1/server/proof", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(PATIENCE),
    });
    if (answer.status !== 200) return false;
    const proof = await answer.json() as Partial<Schema["Proof"]> | null;
    if (
      proof?.version !== VERSION || proof.server_id !== id || typeof proof.signature !== "string"
    ) return false;
    const text = ["heya-server-proof-v" + VERSION, id, challenge, url].join("\n");
    return await ServerProof.verify(key, text, proof.signature) === true;
  } catch {
    return false;
  }
}

/** Nothing plays, so new connections disturb nobody. */
const quiet = computed(() => !expanded() && (!playing() || paused()));
/** A check waits for the end of what plays. */
const waiting = signal(false);
let turn = 0;

/** Finds the way to the signed-in server. A failure leaves the address as it is. */
async function find() {
  const mine = ++turn;
  const typed = untracked(server);
  const session = untracked(sessionVersion);
  const current = () => mine === turn && session === untracked(sessionVersion);
  let known: Known | undefined = (await readAll())[typed];
  if (!current()) return;

  const used = untracked(way);
  if (used !== typed) {
    const right = !!known && await proves(used, known);
    if (right || !current()) return;
    dropWay(used);
  }
  if (!untracked(quiet)) return waiting.set(true);
  waiting.set(false);

  const take = (url: string) => {
    if (!current()) return;
    // Music may have started during the check. The next quiet moment asks again.
    if (untracked(quiet)) setWay(url);
    else waiting.set(true);
  };
  const last = known?.way && candidates(typed, [known.way])[0]?.url;
  if (known && last && last !== used && await proves(last, known)) return take(last);
  if (!current()) return;

  let list: Schema["Addresses"];
  try {
    list = await request("GET", "/v1/server/addresses");
  } catch {
    // Servers before 0.1.12 have no list.
    return;
  }
  if (!current() || list?.version !== VERSION || !isKnown({ id: list.server_id, key: list.key })) {
    return;
  }
  if (known && (known.id !== list.server_id || known.key !== list.key)) return void endForeign();
  if (!known) {
    known = { id: list.server_id, key: list.key };
    await keep(typed, known);
  }
  const next = candidates(typed, list.addresses)
    .filter(({ url }) => url !== last && url !== used && !unfit.has(url)).slice(0, MOST);
  for (const { url, place: where } of next) {
    if (!current()) return;
    if (!await proves(url, known)) continue;
    const fits = await ServerProof.reaches(url) === true;
    if (!current()) return;
    if (!fits) {
      unfit.add(url);
      continue;
    }
    await keep(typed, { ...known, way: { url, place: where } });
    return take(url);
  }
}

/** Several slow answers at once ask one question. */
let doubt: { address: string; right: Promise<boolean> } | undefined;
askWay((address) => {
  if (doubt?.address !== address) {
    const asked = doubt = {
      address,
      right: (async () => {
        const known = (await readAll())[untracked(server)];
        return !!known && await proves(address, known);
      })().finally(() => {
        if (doubt === asked) doubt = undefined;
      }),
    };
  }
  return doubt!.right;
});

/**
 * Looks for the way at the start, after a sign-in, after sleep, on another network and when a
 * server that was away answers again.
 */
export function KeepWay() {
  // The browser's page belongs to the address that it came from.
  if (platform.os === "web") return null;
  // A server on this computer has no better address. A copy of it elsewhere can also run another
  // version, such as a development server that uses the database of the real one.
  const wanted = computed(() =>
    restored() && signedIn() && /^http:/i.test(server()) && !localOnly(server())
  );
  const net = computed(() => network().kind);
  const away = computed(() => link() === "offline");
  effect(() => {
    sessionVersion();
    wakeCount();
    if (!wanted() || net() === "none" || away()) return;
    queueMicrotask(() => void find());
  });
  effect(() => {
    if (wanted() && waiting() && quiet()) queueMicrotask(() => void find());
  });
  return null;
}
