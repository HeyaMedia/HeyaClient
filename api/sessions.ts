// The signed-in account's own sessions: GET /v1/sessions lists every
// unexpired sign-in, DELETE /v1/sessions/{id} ends one and its file links.
// Ending the current session goes through `signOut` in api/client.ts.
import { request } from "./client";
import type { Schema } from "./client";

export type DeviceSession = Schema["DeviceSession"];

export const listSessions = () => request("GET", "/v1/sessions");
export const revokeSession = (id: string) =>
  request("DELETE", "/v1/sessions/{id}", { path: { id } });
export const signOutOthers = () => request("DELETE", "/v1/sessions/others");
/** Ends the account's other sessions too. */
export const changePassword = (current_password: string, password: string) =>
  request("PUT", "/v1/account/password", { body: { current_password, password } });
