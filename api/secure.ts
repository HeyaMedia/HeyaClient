// Who has to use https to reach this server.
import { request as typed } from "./client";

export type Secure = "off" | "preferred" | "required";
export interface SecureConnections {
  secure: Secure;
  /** The server has a certificate or a trusted proxy. */
  possible: boolean;
  /** This device would still get through when https is required. */
  you: boolean;
}
// The types of the server do not have this address yet.
const request = typed as unknown as (
  method: string,
  route: string,
  options?: { body: unknown },
) => Promise<SecureConnections>;
const route = "/v1/admin/network/secure";
export const readSecure = () => request("GET", route);
export const setSecure = (secure: Secure) => request("PUT", route, { body: { secure } });
