// The port that the router at home forwards to the server.
import { request, type Schema } from "./client";

export type RouterPort = Schema["RouterPort"];
export type SetRouterPort = Schema["SetRouterPort"];

const route = "/v1/admin/network/router";
export const readRouter = () => request("GET", route);
export const setRouter = (body: SetRouterPort) => request("PUT", route, { body });
