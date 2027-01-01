import { computed, effect, signal } from "nsh";
import type { Art } from "../model";
import { cached, keep, wipe } from "./artworkCache";
import { onLibraryChange, passes, readArtwork, sessionVersion } from "./client";

type ImageFile = {
  users: number;
  ready: Promise<string>;
  url?: string;
  abort: AbortController;
  held?: boolean;
};
/** Enough for the pages that somebody goes back and forth between. They are small, packed files. */
const capacity = 256;
/** Pictures that holdArt keeps. They come on top of the capacity. */
let holding = 0;
const files = new Map<string, ImageFile>();
/** Counts the times that every picture was let go. */
const cleared = signal(0);
function remove(key: string, file: ImageFile) {
  if (files.get(key) === file) files.delete(key);
  file.abort.abort();
  if (file.url) {
    // A view can still be loading it.
    const url = file.url;
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    file.url = undefined;
  }
}
export function clearArtwork() {
  for (const [k, v] of files) remove(k, v);
  wipe();
  cleared.update((n) => n + 1);
}
onLibraryChange(clearArtwork);

async function load(path: string, signal: AbortSignal) {
  const saved = await cached(path);
  if (saved) return saved;
  const bytes = await readArtwork(path, signal);
  keep(path, bytes);
  return bytes;
}

function borrow(key: string, path: string) {
  const existing = files.get(key);
  if (existing) {
    files.delete(key);
    files.set(key, existing);
    existing.users++;
    return existing;
  }
  const abort = new AbortController();
  const file: ImageFile = {
    abort,
    users: 1,
    ready: load(path, abort.signal).then((bytes) => {
      if (abort.signal.aborted) return "";
      const type = bytes[0] === 137
        ? "image/png"
        : bytes[0] === 255
        ? "image/jpeg"
        : bytes[0] === 71
        ? "image/gif"
        : "image/webp";
      file.url = URL.createObjectURL(new Blob([bytes], { type }));
      return file.url;
    }),
  };
  if (files.size >= capacity + holding) {
    for (const [k, v] of files) {
      if (v.users) continue;
      remove(k, v);
      break;
    }
  }
  if (files.size < capacity + holding) files.set(key, file);
  return file;
}

const widths = [96, 160, 240, 320, 480, 640, 960, 1280, 1920];

/** Artwork that the server resizes on request. */
const served = /^\/v1\/(?:items|collections|playlists|people|pictures)\//;

/** Use the nearest server preview width, with smaller widths winning ties. */
export function sized(path: string, width: number): string;
export function sized(path: Art | null | undefined, width: number): Art | null | undefined;
export function sized(path: Art | null | undefined, width: number) {
  if (typeof path !== "string" || !served.test(path) || !Number.isFinite(width)) {
    return path;
  }
  const target = Math.min(width, 1920);
  const snapped = widths.reduce((a, b) => Math.abs(target - b) < Math.abs(target - a) ? b : a);
  return path.replace(
    /(\/artwork\/(?:poster|backdrop|logo|still|cover|portrait|cutout|clearart|banner)\?w=)\d+(?=&v=[a-f0-9]{12}(?:&pick=[a-f0-9]{12})?$|$)/,
    (_, prefix: string) => prefix + snapped,
  );
}

/** The picture if it is here. It counts as just used, because the view that asks borrows it
 * only after its first frame, and the other views of a page may need room before. */
function atHand(key: string) {
  const file = files.get(key);
  if (!file?.url) return;
  files.delete(key);
  files.set(key, file);
  return file.url;
}

/** Keeps these pictures in memory, so that they show in the first frame of a page that opens
 * often. Call it in an effect. Other pictures still have the whole capacity. */
export function holdArt(paths: readonly (Art | null | undefined)[]) {
  cleared();
  const version = sessionVersion();
  const wanted = new Set(
    paths.filter((path): path is string => typeof path === "string" && served.test(path)),
  );
  const held = [...wanted].map((path) => {
    const key = version + " " + path;
    const file = borrow(key, path);
    if (!file.held) {
      file.held = true;
      holding++;
    }
    // A view that shows the picture asks again on its own.
    file.ready.catch(() => files.get(key) === file && remove(key, file));
    return { key, file };
  });
  return () => {
    for (const { key, file } of held) {
      if (file.held) holding--;
      file.held = false;
      file.users--;
      if (!file.users && (!file.url || files.get(key) !== file)) remove(key, file);
    }
  };
}

/** Resolve relative artwork paths with bearer authentication. Assets and public provider
 * previews stay on the native image loader. No session tokens enter image URLs.
 * `missed` hears of a picture that did not load; a later try may still bring it. */
export function useArt(source: () => Art | null | undefined, missed?: (path: string) => void) {
  const local = computed(() => {
    const value = source();
    return typeof value === "string" &&
        (value.startsWith("/v1/files/") || served.test(value))
      ? value
      : undefined;
  });
  const result = signal<{ key: string; url: string } | undefined>();
  // Bumped to ask again after a failure that passes, such as a restarting server.
  const turn = signal(0);
  let failures = { path: "", count: 0 };
  effect(() => {
    turn();
    const path = local();
    if (!path) return;
    if (failures.path !== path) failures = { path, count: 0 };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const key = sessionVersion() + " " + path;
    const file = borrow(key, path);
    let active = true;
    void file.ready.then(
      (url) => {
        if (active && url) result.set({ key, url });
      },
      (e) => {
        if (files.get(key) === file) remove(key, file);
        if (active) missed?.(path);
        if (!active || !passes(e)) return;
        // Storage can be away for an hour: keep asking, less and less often.
        const wait = Math.min(60_000, 2000 * 2 ** failures.count++);
        timer = setTimeout(() => turn.update((n) => n + 1), wait);
      },
    );
    return () => {
      active = false;
      clearTimeout(timer);
      file.users--;
      if (!file.users && (!file.url || files.get(key) !== file)) remove(key, file);
    };
  });
  return computed(() => {
    const path = local();
    if (!path) return source() ?? undefined;
    const value = result();
    const key = sessionVersion() + " " + path;
    // A picture that is here already shows in the first frame.
    return value?.key === key ? value.url : atHand(key);
  });
}
