// The domain for which the server gets a certificate from Let's Encrypt by itself.
import { request, type Schema } from "./client";

export type Domain = Schema["Domain"];
export type Cloudflare = Schema["Cloudflare"];
export type DomainAnswer = Schema["ServerDomain"];
/** Replaces the whole setting. Without a token the stored one stays. */
export type SetCloudflare = Schema["SetCloudflare"];
export type DomainReach = Schema["Reach"];

const route = "/v1/admin/network/domain";
export const TERMS = "https://letsencrypt.org/repository/";
export const readDomain = () => request("GET", route);
export const removeDomain = () => request("DELETE", route);
/** The same name again tries at once. */
export const setDomain = (name: string) =>
  request("PUT", route, { body: { name, terms_agreed: true } });

export const setCloudflare = (body: SetCloudflare) =>
  request("PUT", "/v1/admin/network/domain/cloudflare", { body });
export const removeCloudflare = () => request("DELETE", "/v1/admin/network/domain/cloudflare");

/** heya.media calls the domain at this port, for up to 9 seconds. */
export const tryDomain = (port: number) =>
  request("POST", "/v1/admin/network/reach", {
    body: { port, domain: true },
    timeout: 15_000,
  });

/** The bare name of what somebody types or pastes, such as an address with https. */
export const domainOf = (text: string) =>
  text.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "").replace(/\.$/, "");
