// The signed-in account's own sessions: GET /v1/sessions lists every
// unexpired sign-in, DELETE /v1/sessions/{id} ends one and its file links.
// Ending the current session goes through `signOut` in api/client.ts.
import { request } from "./client";

export interface DeviceSession {
  id: string;
  /** The name the client gave at sign-in, such as "Heya Desktop". */
  client_name: string | null;
  /** The session this device uses. */
  current: boolean;
  created_at: string;
  expires_at: string;
  /** Unexpired file links (tickets) the session opened. */
  valid_tickets: number;
}

export const listSessions = () => request<DeviceSession[]>("GET", "/v1/sessions");
export const revokeSession = (id: string) => request<void>("DELETE", "/v1/sessions/" + encodeURIComponent(id));
