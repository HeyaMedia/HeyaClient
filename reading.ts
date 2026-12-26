// Places and bookmarks in books, audiobooks and podcast episodes.
import { signal } from "nsh";
import { t } from "./i18n";
import * as catalog from "./api/catalog";
import { type Playable } from "./library";
import type { Book } from "./model";

/** Where a book was left: the reader's place, how far through the book that is, and how to say it. */
export interface Place {
  /** An EPUB's chapter plus the part of it read (3.4); a PDF's or comic's page index; a text's page. */
  at: number;
  /** How far through the book, from 0 to 1. */
  fraction: number;
  /** "Page 4 of 9", "38% · Chapter 6 of 15". */
  label: string;
  /** When it was saved, for the order of "Continue reading". */
  time: number;
}
export interface Bookmark {
  at: number;
  label: string;
}
/** Places in books that no server keeps. */
export const places = signal<Record<string, Place>>({});
export function savePlace(id: string, place: Omit<Place, "time">) {
  places.update((all) => ({ ...all, [id]: { ...place, time: Date.now() } }));
}
/** Where a book is, as Continue shows it: the server's position and fraction. */
export function readingPlace(book: Book): { label: string; fraction: number } {
  const r = catalog.latest(book.server);
  if (!r) return places()[book.id] ?? { label: "", fraction: 0 };
  const label = r.unit === "chapter" && r.position != null
    ? t("Chapter {position}", { position: r.position + 1 })
    : r.unit === "page" && r.position
    ? t("Page {position}", { position: r.position })
    : "";
  return {
    label: r.watch_state === "unwatched" ? "" : label,
    fraction: r.progress_fraction ?? 0,
  };
}
/** Each book's bookmarks by book ID, in reading order. */
export const bookmarks = signal<Record<string, Bookmark[]>>({});
export function toggleBookmark(id: string, mark: Bookmark) {
  bookmarks.update((all) => {
    const list = all[id] ?? [];
    const next = list.some((m) => m.at === mark.at)
      ? list.filter((m) => m.at !== mark.at)
      : [...list, mark].sort((a, b) => a.at - b.at);
    return { ...all, [id]: next };
  });
}
/** A saved place in an audiobook chapter or podcast episode. */
export interface AudioBookmark {
  id: string;
  /** The audiobook or show. */
  parent: string;
  item: string;
  title: string;
  at: number;
}
export const audioBookmarks = signal<AudioBookmark[]>([]);
export function addAudioBookmark(item: Playable, at: number) {
  const parent = item.audiobook?.id ?? item.podcast?.id;
  if (!parent) return;
  const id = item.id + "@" + Math.floor(at);
  audioBookmarks.update((list) =>
    list.some((b) => b.id === id)
      ? list
      : [{ id, parent, item: item.id, title: item.title, at: Math.floor(at) }, ...list]
  );
}
export function removeAudioBookmark(id: string) {
  audioBookmarks.update((list) => list.filter((b) => b.id !== id));
}
