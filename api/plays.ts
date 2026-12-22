// Every play of the signed-in account: /v1/profile/plays.
import { request, type Schema } from "./client";

export type Play = Schema["Play"];
export type PlayKind = Schema["PlayKind"];

export const plays = (kind: PlayKind, q: string, before?: string) =>
  request("GET", "/v1/profile/plays", {
    query: { kind, q: q.trim() || undefined, before, limit: 50 },
  });
export const removePlay = (id: string) =>
  request("DELETE", "/v1/profile/plays/{id}", { path: { id } });
/** Everything, or only what started before `before`. */
export const clearPlays = (before?: string) =>
  request("DELETE", "/v1/profile/plays", { query: { before } });
