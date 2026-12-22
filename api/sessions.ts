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
/** Ends the account's other sessions too, and its API tokens when asked. */
export const changePassword = (
  current_password: string,
  password: string,
  revoke_api_tokens = false,
) =>
  request("PUT", "/v1/account/password", {
    body: { current_password, password, revoke_api_tokens },
  });

export type ApiToken = Schema["ApiToken"];
export const listTokens = () => request("GET", "/v1/account/tokens");
/** The answer holds the secret, which no later request returns. */
export const createToken = (name: string, days?: number) =>
  request("POST", "/v1/account/tokens", { body: { name, days } });
export const revokeToken = (id: string) =>
  request("DELETE", "/v1/account/tokens/{id}", { path: { id } });

/** Copies the plays that ListenBrainz knows into this server's history. */
export const importListens = () => request("POST", "/v1/account/scrobbling/listenbrainz/import");
export const listenImport = () => request("GET", "/v1/account/scrobbling/listenbrainz/import");
/** Whether loved and unloved songs are sent as well. */
export const sendLoves = (loves: boolean) =>
  request("PATCH", "/v1/account/scrobbling/listenbrainz", { body: { loves } });
/** The account's connections to services that keep a listening history. */
export const scrobbling = () => request("GET", "/v1/account/scrobbling");
export const connectListenBrainz = (token: string) =>
  request("PUT", "/v1/account/scrobbling/listenbrainz", { body: { token } });
export const disconnectListenBrainz = () =>
  request("DELETE", "/v1/account/scrobbling/listenbrainz");
