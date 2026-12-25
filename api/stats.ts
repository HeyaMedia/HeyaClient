// What the signed-in account played: GET /v1/profile/stats.
import { request, type Schema } from "./client";

export type PlayStats = Schema["PlayStats"];
export type StatsGroup = Schema["StatsGroup"];

/** The last days with today, or one year. Without either, everything on record. */
export interface StatsPeriod {
  days?: number;
  year?: number;
}

/** The labels, how the songs sound, take longest. The page asks for them on their own. */
export const playStats = (
  period: StatsPeriod,
  group: StatsGroup | undefined,
  part: "numbers" | "labels",
) =>
  request("GET", "/v1/profile/stats", {
    query: { ...period, group, part, utc_offset: -new Date().getTimezoneOffset() },
  });
