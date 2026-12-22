// Matches that a person decides: which record an item is, and which title a
// file belongs to (/v1/admin/libraries/{id}/review and /files).
import { request, type Schema } from "./client";

export type Candidate = Schema["Candidate"];
export type LooseFile = Schema["FileRow"];
export type FileChoice = Schema["FileChoice"];
export type MatchPart = Schema["MatchPart"];

const slow = { timeout: 60_000 };
/** Items with candidates, where none was certain enough. */
export const undecided = (library: string, offset = 0, limit = 25) =>
  request("GET", "/v1/admin/libraries/{id}/review", {
    path: { id: library },
    query: { scope: "ambiguous", offset, limit },
    ...slow,
  });
/** Accepts every item whose only candidate fits. A dry run says which they are. */
export const approveCertain = (library: string, dry_run: boolean, ids?: string[]) =>
  request("POST", "/v1/admin/libraries/{id}/review/approve", {
    path: { id: library },
    body: { dry_run, ids, limit: 200 },
    ...slow,
  });
export const files = (
  library: string,
  state: "unrecognized" | "assigned",
  q: string,
  limit: number,
) =>
  request("GET", "/v1/admin/libraries/{id}/files", {
    path: { id: library },
    query: { state, q: q || undefined, limit },
  });
export const findTitles = (library: string, q: string, artist?: string) =>
  request("GET", "/v1/admin/libraries/{id}/files/matches", {
    path: { id: library },
    query: { q, artist: artist || undefined },
    ...slow,
  });
export const parts = (library: string, record: string) =>
  request("GET", "/v1/admin/libraries/{id}/files/matches/{record}/parts", {
    path: { id: library, record },
    ...slow,
  });
export const assign = (library: string, provider_id: string, files: FileChoice[]) =>
  request("POST", "/v1/admin/libraries/{id}/files/assign", {
    path: { id: library },
    body: { target: { provider_id }, files },
    ...slow,
  });
export const unassign = (library: string, file_ids: string[]) =>
  request("POST", "/v1/admin/libraries/{id}/files/unassign", {
    path: { id: library },
    body: { file_ids },
    ...slow,
  });
