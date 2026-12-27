// What people get while they are not at home, and when a paused video ends.
import { request, type Schema } from "./client";

/**
 * For the whole server null is no limit. For an account null is what the server says, and 0 is no
 * limit from outside.
 */
export type OutsideLimits = Schema["Outside"];
export type StreamLimits = Schema["ServerLimits"];

const route = "/v1/admin/stream-limits";
export const readStreamLimits = () => request("GET", route);
export const setStreamLimits = (body: StreamLimits) => request("PUT", route, { body });
