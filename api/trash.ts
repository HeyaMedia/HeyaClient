// The trash of the server: unwanted files that left the library and can come back.
import { request, type Schema } from "./client";

export type TrashPreview = Schema["TrashPreview"];
export type TrashRemoval = Schema["TrashRemoval"];
export type TrashResult = Schema["TrashResult"];
export const removalPage = 50;
/** The most items that one removal takes. */
export const mostItems = 1000;
const slow = { timeout: 120_000 };

export const removals = (offset = 0) =>
  request("GET", "/v1/admin/trash", { query: { limit: removalPage, offset } });
/** Shows what a removal would move, and who uses it. Changes nothing. */
export const previewTrash = (items: string[]) =>
  request("POST", "/v1/admin/trash/preview", { body: { items }, ...slow });
/** Moves what the preview showed. The server refuses when it has changed since then. */
export const moveToTrash = (items: string[], seen: TrashPreview) =>
  request("POST", "/v1/admin/trash", {
    body: { items, count: seen.count, size_bytes: seen.size_bytes },
    ...slow,
  });
export const putBack = (id: string) =>
  request("POST", "/v1/admin/trash/{id}/restore", { path: { id }, ...slow });
