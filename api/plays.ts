// Every play of the signed-in account: /v1/profile/plays.
import { request, type Schema } from "./client";

export type Play = Schema["Play"];
export type PlayKind = Schema["PlayKind"];

export type PlaySource = Play["source"];
export interface PlayFilter {
  kind: PlayKind;
  q: string;
  /** Only the plays that this service recorded. */
  source?: PlaySource;
}

const filtered = ({ kind, q, source }: PlayFilter) => ({ kind, source, q: q.trim() || undefined });
/** `until` starts the list at the newest play before that time; `before` is the next page. */
export const plays = (filter: PlayFilter, at: { until?: string; before?: string } = {}) =>
  request("GET", "/v1/profile/plays", { query: { ...filtered(filter), ...at, limit: 50 } });
/** How many plays each month and each source has. */
export const playMonths = (filter: PlayFilter) =>
  request("GET", "/v1/profile/plays/months", {
    query: { ...filtered(filter), utc_offset: -new Date().getTimezoneOffset() },
  });
export const removePlay = (id: string) =>
  request("DELETE", "/v1/profile/plays/{id}", { path: { id } });
/** Everything, or only what started before `before`. */
export const clearPlays = (before?: string) =>
  request("DELETE", "/v1/profile/plays", { query: { before } });
