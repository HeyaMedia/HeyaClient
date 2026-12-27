import { failure, request } from "./client";
import type { Schema } from "./client";

export type ReviewAction = Schema["ReviewAction"];
export type ReviewRow = Schema["ReviewRow"];
export type MatchAssessment = Schema["MatchAssessment"];
export type ReviewMatch = Schema["ReviewMatch"];
export const matches = (id: string, q: string) =>
  request("GET", "/v1/admin/metadata/{id}/matches", { path: { id }, query: { q } });
export const assessment = (id: string) =>
  request("GET", "/v1/admin/metadata/{id}/match", { path: { id } });
export type ReviewPage = Schema["ReviewPage"];
export const pageSize = 25;

// A server without the staged schema still supports the existing lookup list.
async function optional<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    if (failure(error).kind === "missing") return null;
    throw error;
  }
}

/** With `counts_pending` the rows came before their counts: `reviewCounts` has those. */
export const review = (id: string, scope: string, offset: number, q?: string) =>
  optional(() =>
    request("GET", "/v1/admin/libraries/{id}/review", {
      path: { id },
      query: { scope, offset, limit: pageSize, q: q || undefined, later: true },
    })
  );
export const reviewCounts = async (
  id: string,
  of: { scope: string; kind?: string; group?: string },
) =>
  (await request("GET", "/v1/admin/libraries/{id}/review", {
    path: { id },
    query: { part: "counts", ...of },
  })).counts ?? undefined;
export const decide = (library: string, item: ReviewRow, action: ReviewAction, value?: string) =>
  request("POST", "/v1/admin/metadata/{id}/review", {
    path: { id: item.id },
    body: {
      library_id: library,
      version: item.version,
      action,
      value: action === "match" ? undefined : value,
      entity_id: action === "match" ? value : undefined,
    },
  });
