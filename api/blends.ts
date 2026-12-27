// Mixes that two accounts share (GET /v1/music/blends). Both have to agree first.
import { request, type Schema } from "./client";

export type Blend = Schema["MusicBlend"];

export const blends = () => request("GET", "/v1/music/blends");
/** Asks somebody. When they have asked before, it agrees. */
export const askBlend = (account_id: string) =>
  request("POST", "/v1/music/blends", { body: { account_id } });
export const agreeBlend = (id: string) =>
  request("POST", "/v1/music/blends/{id}/agree", { path: { id } });
/** Declines, takes the question back or ends the mix, for both at once. */
export const endBlend = (id: string) =>
  request("DELETE", "/v1/music/blends/{id}", { path: { id } });
