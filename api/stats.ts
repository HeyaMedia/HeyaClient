// What the signed-in account played: GET /v1/profile/stats.
import { request, type Schema } from "./client";

export type PlayStats = Schema["PlayStats"];
export type StatsGroup = Schema["StatsGroup"];

/** `days` counts today; without it, everything on record. */
export const playStats = (days?: number, group?: StatsGroup) =>
  request("GET", "/v1/profile/stats", {
    query: { days, group, utc_offset: -new Date().getTimezoneOffset() },
  });
