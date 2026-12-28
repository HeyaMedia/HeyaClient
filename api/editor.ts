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

/** One kind of picture, the one in use first, then those with the most votes. */
export const itemArtwork = (
  id: string,
  query: { slot?: string; language?: string; limit?: number } = {},
) => request("GET", "/v1/admin/metadata/{id}/artwork", { path: { id }, query });

export type TreeRow = Schema["TreeRow"];
export type FoundRow = Schema["FoundRow"];
export type PathStep = Schema["PathStep"];
export type TitleFiles = Schema["TitleFiles"];
export type ItemFile = Schema["ItemFile"];
/** One level of a library: its titles, or what a title or a season holds. */
export const treeLevel = (library: string, parent?: string, after?: string) =>
  request("GET", "/v1/admin/libraries/{id}/metadata/tree", {
    path: { id: library },
    query: { parent, after, limit: 100 },
  });
export interface TreeFilter {
  q: string;
  /** "edited", "missing_picture" or a match state. */
  only: string;
}
export const searchTree = (library: string, filter: TreeFilter, after?: string) =>
  request("GET", "/v1/admin/libraries/{id}/metadata/search", {
    path: { id: library },
    query: {
      q: filter.q || undefined,
      edited: filter.only === "edited" || undefined,
      missing_picture: filter.only === "missing_picture" || undefined,
      state: filter.only === "none" || filter.only === "review" ? filter.only : undefined,
      after,
      limit: 100,
      count: !after || undefined,
    },
  });
/** The way from the top of the library to an item, and its row in the tree. */
export const itemPath = (id: string) =>
  request("GET", "/v1/admin/metadata/{id}/path", { path: { id } });
export const titleFiles = (id: string, offset = 0) =>
  request("GET", "/v1/admin/metadata/{id}/files", { path: { id }, query: { offset, limit: 100 } });
export const chooseArtwork = (id: string, slot: string, picture: string) =>
  request("PUT", "/v1/admin/metadata/{id}/artwork/{slot}", {
    path: { id, slot },
    body: { picture },
  });
/** The backdrops that take turns, in this order. "upload" stands for one's own picture. */
export const chooseBackdrops = (id: string, pictures: string[]) =>
  request("PUT", "/v1/admin/metadata/{id}/artwork/{slot}", {
    path: { id, slot: "backdrop" },
    body: { pictures } as unknown as Schema["PictureChoice"],
  });
export const automaticArtwork = (id: string, slot: string) =>
  request("DELETE", "/v1/admin/metadata/{id}/artwork/{slot}", { path: { id, slot } });
export const uploadArtwork = (id: string, slot: string, file: Blob) =>
  upload("/v1/admin/metadata/" + id + "/artwork/" + encodeURIComponent(slot) + "/upload", file);
