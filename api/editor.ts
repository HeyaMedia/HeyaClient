// Corrections by hand. The server keeps them over every scan and refresh.
import { request, type Schema, upload } from "./client";

export type ItemFields = Schema["ItemFields"];
export type ItemField = Schema["Field"];
export type ItemArtwork = Schema["ItemArtwork"];

export const itemFields = (id: string) =>
  request("GET", "/v1/admin/metadata/{id}/fields", { path: { id } });
/** Null puts a field back to its scanned or catalog value. */
export const saveFields = (id: string, fields: Record<string, unknown>) =>
  request("PATCH", "/v1/admin/metadata/{id}/fields", { path: { id }, body: { fields } });
export const itemArtwork = (id: string) =>
  request("GET", "/v1/admin/metadata/{id}/artwork", { path: { id } });
export const chooseArtwork = (id: string, slot: string, picture: string) =>
  request("PUT", "/v1/admin/metadata/{id}/artwork/{slot}", {
    path: { id, slot },
    body: { picture },
  });
export const automaticArtwork = (id: string, slot: string) =>
  request("DELETE", "/v1/admin/metadata/{id}/artwork/{slot}", { path: { id, slot } });
export const uploadArtwork = (id: string, slot: string, file: Blob) =>
  upload("/v1/admin/metadata/" + id + "/artwork/" + encodeURIComponent(slot) + "/upload", file);
