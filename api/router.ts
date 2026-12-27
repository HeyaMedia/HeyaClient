// The port that the router at home forwards to the server.
import { request as typed } from "./client";

export interface RouterPort {
  enabled: boolean;
  outside_port: number;
  /** Where the router sends the connections. Null means `found`. */
  inside_address?: string | null;
  inside_port?: number | null;
  /** The address and port of the server at home, as far as it knows. */
  found?: string | null;
  contained: boolean;
  /** What has to be right before the port opens. */
  missing: ("https" | "required" | "password")[];
  open?: { way: string; port: number; address?: string | null; until: string } | null;
  problem?: string | null;
}
export type SetRouterPort = Pick<
  RouterPort,
  "enabled" | "outside_port" | "inside_address" | "inside_port"
>;
// The types of the server do not have this address yet.
const request = typed as unknown as (
  method: string,
  route: string,
  options?: { body: unknown },
) => Promise<RouterPort>;
const route = "/v1/admin/network/router";
export const readRouter = () => request("GET", route);
export const setRouter = (body: SetRouterPort) => request("PUT", route, { body });
