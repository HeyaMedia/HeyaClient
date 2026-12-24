// Versioned artwork kept between launches in the app's cache directory, one
// folder per server and account. The web has no cache directory and keeps to
// the browser's HTTP cache. Every failure is a miss: the caller reads the server.
import fs from "fs/promises";
import { untracked } from "nsh";
import process from "process";
import { server, username } from "./client";

type Entry = { size: number; time: number };
type Folder = { account: string; path: string; bytes: number; files: Promise<Map<string, Entry>> };
const limits = { bytes: 256 << 20, files: 4000, file: 8 << 20, touch: 86_400_000 };
let root = process.cacheDir ? process.cacheDir + "/artwork" : null;
let folder: Folder | undefined;
let clearing = 0;
let serial = 0;

/** `items-<id>-poster-320-<version>`, and the same for every other address that
 * names a version. Unversioned paths stay in memory. */
function nameOf(path: string) {
  const versioned =
    /^\/v1\/[\w/-]{1,120}\?(?:w=\d{1,4}&)?v=[a-z0-9]{1,32}(?:&(?:pick|extra)=[a-f0-9-]{1,36})?$/;
  if (!versioned.test(path)) return;
  return path.slice(4).replace("/artwork", "").replace(/\b\w+=/g, "").replace(/[/?&]/g, "-");
}

function fail(e: unknown) {
  if ((e as { code?: string } | undefined)?.code !== "ERR_ACCESS_DENIED" || !root) return;
  console.warn("Artwork stays in memory: " + (e as Error).message);
  root = null;
  folder = undefined;
}

function current() {
  if (!root || clearing) return;
  const account = untracked(server) + "\n" + untracked(username);
  if (folder?.account !== account) {
    const id = crypto.createHash("sha256").update(account).digest("hex").slice(0, 16);
    const next: Folder = {
      account,
      path: root + "/" + id,
      bytes: 0,
      files: Promise.resolve(new Map()),
    };
    next.files = scan(next, id);
    folder = next;
  }
  return folder;
}

/** Removes every account's folder except `keep`. */
async function prune(keep?: string) {
  const base = root;
  if (!base) return;
  for (const name of await fs.readdir(base).catch(() => [])) {
    if (name === keep) continue;
    const dir = base + "/" + name;
    for (const file of await fs.readdir(dir).catch(() => [])) {
      await fs.unlink(dir + "/" + file).catch(() => {});
    }
    await fs.rmdir(dir).catch(() => fs.unlink(dir)).catch(() => {});
  }
}

/** Drops other accounts and unfinished writes, then lists this folder oldest first. */
async function scan(at: Folder, id: string) {
  const files = new Map<string, Entry>();
  try {
    await prune(id);
    await fs.mkdir(at.path, { recursive: true });
    const found: [string, Entry][] = [];
    for (const name of await fs.readdir(at.path)) {
      const path = at.path + "/" + name;
      if (name.endsWith(".tmp")) await fs.unlink(path).catch(() => {});
      else {await fs.stat(path).then((s) =>
          void found.push([name, { size: s.size, time: s.mtimeMs }]), () => {});}
    }
    for (const [name, entry] of found.sort((a, b) => a[1].time - b[1].time)) {
      files.set(name, entry);
      at.bytes += entry.size;
    }
    trim(at, files);
  } catch (e) {
    fail(e);
  }
  return files;
}

/** Evicts the least recently used files over the limits. */
function trim(at: Folder, files: Map<string, Entry>) {
  for (const [name, entry] of files) {
    if (at.bytes <= limits.bytes && files.size <= limits.files) return;
    files.delete(name);
    at.bytes -= entry.size;
    void fs.unlink(at.path + "/" + name).catch(() => {});
  }
}

async function store(at: Folder, name: string, bytes: Uint8Array) {
  const files = await at.files;
  if (folder !== at) return;
  const temp = at.path + "/" + name + "." + ++serial + ".tmp";
  try {
    await fs.writeFile(temp, bytes);
    if (folder !== at) throw new Error("cleared");
    await fs.rename(temp, at.path + "/" + name);
  } catch (e) {
    fail(e);
    return void fs.unlink(temp).catch(() => {});
  }
  at.bytes += bytes.length - (files.get(name)?.size ?? 0);
  files.delete(name);
  files.set(name, { size: bytes.length, time: Date.now() });
  trim(at, files);
}

/** Read times are unreliable on disk, so a hit older than a day is written again. */
function used(at: Folder, files: Map<string, Entry>, name: string, bytes: Uint8Array) {
  const entry = files.get(name);
  if (!entry || Date.now() - entry.time > limits.touch) return void store(at, name, bytes);
  files.delete(name);
  files.set(name, entry);
}

export async function cached(path: string) {
  const name = nameOf(path);
  const at = name ? current() : undefined;
  if (!name || !at) return;
  try {
    const bytes = await fs.readFile(at.path + "/" + name);
    if (!bytes.length) return;
    void at.files.then((files) => used(at, files, name, bytes));
    return bytes;
  } catch (e) {
    fail(e);
  }
}

/** Saves fetched bytes in the background. Display never waits for the disk. */
export function keep(path: string, bytes: Uint8Array) {
  const name = nameOf(path);
  const at = name ? current() : undefined;
  if (name && at && bytes.length && bytes.length <= limits.file) void store(at, name, bytes);
}

/** Forgets every account's artwork: after sign-in, sign-out and grant changes. */
export function wipe() {
  folder = undefined;
  clearing++;
  void prune().finally(() => clearing--);
}
