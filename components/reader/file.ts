import { cleanup, signal, untracked } from "nsh";
import { t } from "../../i18n";
import { BookFile, type OpenedBook } from "heya-native";
import { readDocument } from "../../api/client";
import type { ReadingLocator } from "../../api/library";
import type { Book } from "../../model";
import { type Place, places } from "../../reading";

export type { OpenedBook };
export type ReaderPlace = Omit<Place, "time"> & { locator?: ReadingLocator };
export const bookByteLimit = 256 * 1024 * 1024;

/** Restores a server page (one-based) or the sample reader's page index. */
export function pageStart(book: Book, count: number) {
  const record = book.server;
  const at = record
    ? record.unit === "page" ? (record.position ?? 0) - 1 : 0
    : untracked(places)[book.id]?.at ?? 0;
  return at >= 0 && at < count ? Math.floor(at) : 0;
}

/** Resolves the resource first so an edited spine can still restore the same place. */
export function epubStart(book: Book, file: OpenedBook) {
  const record = book.server;
  if (!record) {
    const at = untracked(places)[book.id]?.at ?? 0;
    return at >= 0 && at < file.chapters.length
      ? { index: Math.floor(at), progression: at % 1 }
      : { index: 0, progression: 0 };
  }
  const locator = record.locator;
  const fromHref = locator
    ? file.chapters.findIndex((chapter) => chapter.href === locator.href)
    : -1;
  const index = fromHref >= 0 ? fromHref : record.unit === "chapter" ? record.position ?? 0 : 0;
  return index >= 0 && index < file.chapters.length
    ? { index, progression: Math.min(1, Math.max(0, locator?.progression ?? 0)) }
    : { index: 0, progression: 0 };
}

/** A book file the reader cannot show here, with the reason to give. */
export class Unavailable extends Error {}

/**
 * Reads a book's file and opens it with the native reader module, which parses
 * EPUB and CBZ archives and draws PDF pages. Rejects with `Unavailable` where
 * this build cannot show the format.
 */
export async function openFile(book: Book, abort?: AbortSignal): Promise<OpenedBook> {
  if ((!book.file && !book.serverFile) || !book.format || book.format === "text") {
    throw new Unavailable(t("This book has no file."));
  }
  if (book.format === "pdf" && !BookFile.drawsPdf()) {
    throw new Unavailable(t("PDF pages show in the macOS app."));
  }
  let bytes: Uint8Array;
  if (book.serverFile) {
    bytes = await readDocument(book.serverFile, abort);
  } else {
    const response = await fetch(book.file!, { signal: abort });
    if (!response.ok) {
      throw new Error(
        t("The file could not be read (HTTP {status}).", { status: response.status }),
      );
    }
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  if (bytes.byteLength > bookByteLimit) {
    throw new Unavailable(t("This book exceeds the 256 MiB reader limit."));
  }
  const opened = await BookFile.open(bytes, book.format);
  if (abort?.aborted) {
    BookFile.close(opened.id);
    throw new Error(t("The reader closed."));
  }
  return opened;
}

export function closeFile(file: OpenedBook) {
  BookFile.close(file.id);
}

export function chapterHtml(file: OpenedBook, index: number) {
  return BookFile.chapter(file.id, index);
}

function imageType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return "image/gif";
  return "image/webp";
}

/** What the reader keeps of page images: this many bytes, and always the pages asked for last. */
const imageBytes = 96 * 1024 * 1024;
const imagesKept = 40;

/**
 * The page images of an open comic or PDF as `blob:` URLs, made once per page and
 * width when first asked for, and released with the component that made them or
 * when they take too much memory. A released page is made again when asked for.
 * `width` is in pixels. A comic's page comes as it is in the archive at 0.
 */
export function pageImages(file: OpenedBook) {
  const urls = signal<Record<string, string>>({});
  const asked = new Set<string>();
  const failed = signal<Record<string, string>>({});
  // The sizes of the images, the one asked for last at the end.
  const held = new Map<string, number>();
  function touch(key: string) {
    const size = held.get(key);
    if (size === undefined) return;
    held.delete(key);
    held.set(key, size);
  }
  function trim(all: Record<string, string>) {
    let total = 0;
    for (const size of held.values()) total += size;
    for (const [key, size] of held) {
      if (total <= imageBytes || held.size <= imagesKept) break;
      URL.revokeObjectURL(all[key]);
      delete all[key];
      held.delete(key);
      asked.delete(key);
      total -= size;
    }
    return all;
  }
  let open = true;
  function load(index: number, width: number) {
    const key = index + "@" + width;
    if (asked.has(key) || index < 0 || index >= file.pages.length) return;
    asked.add(key);
    BookFile.page(file.id, index, width).then(
      (bytes) => {
        if (!open) return;
        const url = URL.createObjectURL(new Blob([bytes], { type: imageType(bytes) }));
        held.set(key, bytes.length);
        urls.update((all) => trim({ ...all, [key]: url }));
      },
      (error: unknown) => {
        if (open) {
          failed.update((all) => ({ ...all, [key]: String((error as Error)?.message ?? error) }));
        }
      },
    );
  }
  cleanup(() => {
    open = false;
    for (const url of Object.values(untracked(urls))) URL.revokeObjectURL(url);
  });
  return {
    /** Starts loading page `index` at `width` (a neighbor ahead of time). */
    load,
    /** Page `index` at `width`, else the sharpest copy already loaded, else nothing yet. */
    url(index: number, width = 0) {
      queueMicrotask(() => load(index, width));
      const all = urls();
      const exact = all[index + "@" + width];
      if (exact) {
        touch(index + "@" + width);
        return exact;
      }
      let best: string | undefined;
      let bestWidth = -1;
      for (const key in all) {
        const [i, w] = key.split("@").map(Number);
        if (i === index && w > bestWidth) [best, bestWidth] = [all[key], w];
      }
      return best;
    },
    error(index: number, width = 0) {
      return failed()[index + "@" + width];
    },
  };
}
