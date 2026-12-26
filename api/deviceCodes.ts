// A television shows six digits instead of asking for a password. An account that is signed in
// looks at who asks, and allows it.
import { request, type Schema } from "./client";

export type WaitingDevice = Schema["WaitingDevice"];
/** The server's description leaves out the code in the address, so the types do not know it. */
const at = (code: string) => ({ path: { code } }) as unknown as { path?: never };
/** What someone types or pastes. A code can start with 0, so it stays text. */
export const digits = (text: string) => text.replace(/\D/g, "").slice(0, 6);
export const waitingDevice = (code: string) => request("GET", "/v1/devices/codes/{code}", at(code));
/** Signs the device in to the account that asks. A code works once. */
export const allowDevice = (code: string) => request("POST", "/v1/devices/codes/{code}", at(code));
