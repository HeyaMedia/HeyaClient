// Which networks are home, and which proxies the server believes.
import { request, type Schema } from "./client";

export const readNetwork = () => request("GET", "/v1/admin/network");
/** Sets both lists whole. The server refuses when somebody changed them since `revision`. */
export const setNetwork = (body: Schema["SetNetwork"]) =>
  request("PUT", "/v1/admin/network", { body });
/** Where a Chromecast fetches from. Without an address the server chooses. */
export const readCasting = () => request("GET", "/v1/admin/network/casting");
export const setCasting = (address: string | null) =>
  request("PUT", "/v1/admin/network/casting", { body: { address } });

export type CastDevice = Schema["CastDevice"];
/** The Chromecasts that apps reported or somebody typed. */
export const castDevices = () => request("GET", "/v1/admin/devices");
/** The server asks the device for its name first, which takes up to five seconds. */
export const addCastDevice = (body: Schema["AddDevice"]) =>
  request("POST", "/v1/admin/devices", { body });
/** Administrators always may use it. */
export const limitCastDevice = (id: string, body: Schema["DeviceAccess"]) =>
  request("PUT", "/v1/admin/devices/{id}", { path: { id }, body });
export const removeCastDevice = (id: string) =>
  request("DELETE", "/v1/admin/devices/{id}", { path: { id } });

/** The entries of a text with one address or network per line. */
export const entries = (text: string) => text.split(/[\s,;]+/).filter(Boolean);
/**
 * Whether an address can only belong to a private network. Anybody on the internet can send
 * forwarding headers, so a public sender must never be offered as a proxy to trust.
 */
export function privateAddress(address: string) {
  const text = address.toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  const parts = text.split(".");
  if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) < 256)) {
    const [a, b] = parts.map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128);
  }
  return text === "::1" || /^f[cd][0-9a-f]{2}:[0-9a-f:]*$/.test(text);
}
