// The trash of the server: unwanted files that left the library and can come back.
import { request, type Schema } from "./client";

export type TrashPreview = Schema["TrashPreview"];
export type TrashRemoval = Schema["TrashRemoval"];
export type TrashResult = Schema["TrashResult"];
export type DeleteChoice = Schema["DeleteChoice"];
export type TrashDeletePreview = Schema["TrashDeletePreview"];
export type TrashDeleted = Schema["TrashDeleted"];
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
/** Shows what would be deleted from the trash for good. Changes nothing. */
export const previewDelete = (body: DeleteChoice) =>
  request("POST", "/v1/admin/trash/delete/preview", { body, ...slow });
/** Deletes what the preview showed. It cannot be undone, and the server refuses other files. */
export const deleteForGood = ({ removals, count, size_bytes }: TrashDeletePreview) =>
  request("POST", "/v1/admin/trash/delete", { body: { removals, count, size_bytes }, ...slow });
