// A television shows six digits instead of asking for a password. An account that is signed in
// looks at who asks, and allows it.
import { request, type Schema } from "./client";

export type WaitingDevice = Schema["WaitingDevice"];
/** What someone types or pastes. A code can start with 0, so it stays text. */
export const digits = (text: string) => text.replace(/\D/g, "").slice(0, 6);
export const waitingDevice = (code: string) =>
  request("GET", "/v1/devices/codes/{code}", { path: { code } });
/** Signs the device in to the account that asks. A code works once. */
export const allowDevice = (code: string) =>
  request("POST", "/v1/devices/codes/{code}", { path: { code } });
