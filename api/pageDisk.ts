// The last answers of the front pages, kept between launches in the app's cache
// directory: one folder per server and account, one file per page. The web has no
// cache directory and keeps none. Every failure is a miss: the page reads the server.
import fs from "fs/promises";
import { untracked } from "nsh";
import process from "process";
import { beforeSignOut, onLibraryChange, server, username } from "./client";

export interface KeptPage<P> {
  key: string;
  page: P;
}
export interface Revision {
  grants: string;
  content: string;
  /** The account does not see every title of its libraries. */
  age_limited?: boolean;
}
/** A title can get a higher age while the app is closed, so an account with an age limit keeps
 * no pages. A server that does not say so counts as one with a limit. */
export const mayKeep = (revision: Revision) => revision.age_limited === false;

const format = 1;
const limits = { file: 2 << 20, files: 24, wait: 2000 };
const root = process.cacheDir ? process.cacheDir + "/pages" : null;
const digest = (text: string) =>
  crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
const accountFolder = () => digest(untracked(server) + "\n" + untracked(username));
const nameOf = (key: string) => digest(key) + ".json";

// Reads, writes and removals take turns, so a removal also removes what was just written.
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = turn.then(work);
  turn = next.catch(() => {});
  return next;
}

let generation = 0;
const waiting = new Map<string, unknown>();
const written = new Map<string, string>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Keeps an answer for the next launch. It is written a little later, in the background. */
export function keepPage(key: string, page: { revision?: Revision | null }) {
  if (!root || !page.revision) return;
  if (!mayKeep(page.revision)) {
    // Pages from before the limit go at once.
    if (written.size) void wipePages();
    return;
  }
  const { grants, content } = page.revision;
  const mark = grants + " " + content;
  if (written.get(key) === mark || (!written.has(key) && written.size >= limits.files)) return;
  written.set(key, mark);
  waiting.set(key, page);
  timer ??= setTimeout(write, limits.wait);
}

function write() {
  timer = undefined;
  const mine = generation;
  const dir = root + "/" + accountFolder();
  for (const [key, page] of waiting) {
    void inTurn(async () => {
      if (mine !== generation) return;
      const bytes = new TextEncoder().encode(JSON.stringify({ format, key, page }));
      if (bytes.length > limits.file) return;
      const path = dir + "/" + nameOf(key);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path + ".tmp", bytes);
      await fs.rename(path + ".tmp", path);
    }).catch(() => {});
  }
  waiting.clear();
}

async function read<P>(path: string): Promise<KeptPage<P> | undefined> {
  try {
    const kept = JSON.parse(new TextDecoder().decode(new Uint8Array(await fs.readFile(path))));
    return kept?.format === format && kept.page ? kept : undefined;
  } catch {
    return;
  }
}

/** The page kept under this key for the signed-in account. */
export async function keptPage<P>(key: string): Promise<P | undefined> {
  if (!root) return;
  const path = root + "/" + accountFolder() + "/" + nameOf(key);
  return (await inTurn(() => read<P>(path)))?.page;
}

/** All other pages kept for the signed-in account. Folders of other accounts go. */
export async function keptPages<P>(except: string): Promise<KeptPage<P>[]> {
  if (!root) return [];
  const folder = accountFolder();
  return await inTurn(async () => {
    await remove(folder);
    const dir = root + "/" + folder;
    const pages: KeptPage<P>[] = [];
    for (const name of await fs.readdir(dir).catch(() => [])) {
      if (name === nameOf(except)) continue;
      const kept = name.endsWith(".json") ? await read<P>(dir + "/" + name) : undefined;
      if (kept) pages.push(kept);
      else await fs.unlink(dir + "/" + name).catch(() => {});
    }
    return pages;
  });
}

async function remove(keep?: string) {
  for (const name of await fs.readdir(root!).catch(() => [])) {
    if (name === keep) continue;
    const dir = root + "/" + name;
    for (const file of await fs.readdir(dir).catch(() => [])) {
      await fs.unlink(dir + "/" + file).catch(() => {});
    }
    await fs.rmdir(dir).catch(() => {});
  }
}

/** Removes the kept pages of every account. */
export function wipePages(): Promise<void> {
  generation++;
  clearTimeout(timer);
  timer = undefined;
  waiting.clear();
  written.clear();
  return root ? inTurn(() => remove()) : Promise.resolve();
}

beforeSignOut(wipePages);
onLibraryChange(() => void wipePages());
