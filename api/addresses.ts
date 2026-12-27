// The addresses at which other devices reach this server.
import { request, type Schema } from "./client";

export type Address = Schema["Address"];
export type Reach = Schema["Reach"];
export const readAddresses = () => request("GET", "/v1/admin/network/addresses");
/** Sets the own addresses whole. The server refuses when somebody changed them since `revision`. */
export const setAddresses = (body: Schema["SetServerAddresses"]) =>
  request("PUT", "/v1/admin/network/addresses", { body });
/** heya.media calls the port from outside, for up to 9 seconds. */
export const tryPort = (port: number) =>
  request("POST", "/v1/admin/network/reach", { body: { port }, timeout: 15_000 });

/** Scheme, host and port as the server keeps them, or nothing for anything else. */
export function originOf(text: string) {
  try {
    const { protocol, origin } = new URL(text.trim());
    // A star is for the names of a certificate.
    return /^https?:$/.test(protocol) && !origin.includes("*") ? origin : undefined;
  } catch {
    return undefined;
  }
}
/** The port of an address, also when it does not name one. */
export function portOf(url: string) {
  try {
    const { port, protocol } = new URL(url);
    return Number(port) || (protocol === "https:" ? 443 : 80);
  } catch {
    return undefined;
  }
}
/** The ports that can be tried: those of the web, and the ones that any program may use. */
export const canTry = (port: number) =>
  Number.isInteger(port) && (port === 80 || port === 443 || (port >= 1024 && port <= 65535));
