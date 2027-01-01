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
/** `read_only` is left out for a server that does not know it. */
export const createToken = (name: string, days?: number, read_only?: boolean) =>
  request("POST", "/v1/account/tokens", { body: { name, days, read_only } });
export const revokeToken = (id: string) =>
  request("DELETE", "/v1/account/tokens/{id}", { path: { id } });

/** Makes a password for one music app. The answer holds it, and no later request does. */
export const createAppPassword = (name: string) =>
  request("POST", "/v1/account/app-passwords", { body: { name } });

export type Service = "listenbrainz" | "lastfm";
/** Copies the plays that the service knows into this server's history. */
export const importListens = (service: Service) =>
  service === "lastfm"
    ? request("POST", "/v1/account/scrobbling/lastfm/import")
    : request("POST", "/v1/account/scrobbling/listenbrainz/import");
export const listenImport = (service: Service) =>
  service === "lastfm"
    ? request("GET", "/v1/account/scrobbling/lastfm/import")
    : request("GET", "/v1/account/scrobbling/listenbrainz/import");
/** Whether loved and unloved songs are sent as well. */
export const sendLoves = (service: Service, loves: boolean) =>
  service === "lastfm"
    ? request("PATCH", "/v1/account/scrobbling/lastfm", { body: { loves } })
    : request("PATCH", "/v1/account/scrobbling/listenbrainz", { body: { loves } });
/** Queues every song that the account loves now. */
export const sendAllLoves = (service: Service) =>
  service === "lastfm"
    ? request("POST", "/v1/account/scrobbling/lastfm/loves")
    : request("POST", "/v1/account/scrobbling/listenbrainz/loves");
/** Starts a Last.fm connection: a page to open, and the token to send back afterwards. */
export const authorizeLastFm = () => request("POST", "/v1/account/scrobbling/lastfm/authorize");
export const connectLastFm = (token: string) =>
  request("PUT", "/v1/account/scrobbling/lastfm", { body: { token } });
export const disconnectService = (service: Service) =>
  service === "lastfm"
    ? request("DELETE", "/v1/account/scrobbling/lastfm")
    : request("DELETE", "/v1/account/scrobbling/listenbrainz");
/** The server's own Last.fm application, for administrators. */
export const readLastFmKeys = () => request("GET", "/v1/admin/lastfm");
export const setLastFmKeys = (body: Schema["LastFmKeys"]) =>
  request("PUT", "/v1/admin/lastfm", { body });
export const removeLastFmKeys = () => request("DELETE", "/v1/admin/lastfm");
/** The account's connections to services that keep a listening history. */
export const scrobbling = () => request("GET", "/v1/account/scrobbling");
export const connectListenBrainz = (token: string) =>
  request("PUT", "/v1/account/scrobbling/listenbrainz", { body: { token } });

/** Two-step sign-in: a code of an authenticator app after the password. */
export type TwoStep = Schema["TwoStepStatus"];
export const twoStep = () => request("GET", "/v1/account/two-step");
/** Starts the setup. Nothing changes for sign-ins until `confirmTwoStep`. */
export const startTwoStep = (password: string) =>
  request("POST", "/v1/account/two-step", { body: { password } });
/** Turns it on. The answer holds the recovery codes, which no later request returns. */
export const confirmTwoStep = (code: string) =>
  request("POST", "/v1/account/two-step/confirm", { body: { code } });
export const newRecoveryCodes = (password: string, code: string) =>
  request("POST", "/v1/account/two-step/recovery-codes", { body: { password, code } });
export const endTwoStep = (password: string, code: string) =>
  request("POST", "/v1/account/two-step/off", { body: { password, code } });

export const changeUsername = (username: string, password: string) =>
  request("PUT", "/v1/account/username", { body: { username, password } });
