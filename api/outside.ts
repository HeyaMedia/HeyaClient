// What people get while they are not at home, and when a paused video ends.
import { request as typed } from "./client";

/**
 * For the whole server null is no limit. For an account null is what the server says, and 0 is no
 * limit from outside.
 */
export interface OutsideLimits {
  /** Players of one account at once. */
  max_streams?: number | null;
  max_video_height?: number | null;
  max_video_kbps?: number | null;
  max_music_kbps?: number | null;
}
export interface StreamLimits {
  outside: OutsideLimits;
  pause_minutes?: number | null;
}
// The types of the server do not have this address yet.
const request = typed as unknown as (
  method: string,
  route: string,
  options?: { body: StreamLimits },
) => Promise<StreamLimits>;
const route = "/v1/admin/stream-limits";
export const readStreamLimits = () => request("GET", route);
export const setStreamLimits = (body: StreamLimits) => request("PUT", route, { body });
