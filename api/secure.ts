// Who has to use https to reach this server.
import { request, type Schema } from "./client";

export type Secure = Schema["Secure"];
export type SecureConnections = Schema["SecureConnections"];

const route = "/v1/admin/network/secure";
export const readSecure = () => request("GET", route);
export const setSecure = (secure: Secure) => request("PUT", route, { body: { secure } });
