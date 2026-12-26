// Which networks are home, and which proxies the server believes.
import { request, type Schema } from "./client";

export type NetworkSettings = Schema["Network"];
export const readNetwork = () => request("GET", "/v1/admin/network");
/** Sets both lists whole. The server refuses when somebody changed them since `revision`. */
export const setNetwork = (body: Schema["SetNetwork"]) =>
  request("PUT", "/v1/admin/network", { body });
/** The entries of a text with one address or network per line. */
export const entries = (text: string) => text.split(/[\s,;]+/).filter(Boolean);
