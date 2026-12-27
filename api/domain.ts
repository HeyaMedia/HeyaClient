// The domain for which the server gets a certificate from Let's Encrypt by itself.
import { request as typed, type Schema } from "./client";

export interface Domain {
  name: string;
  /** The certificate works. That can be so while a renewal fails. */
  ready: boolean;
  problem?: string | null;
  /** The words of Let's Encrypt, in English. */
  detail?: string | null;
  next_at?: string | null;
}
/** What Heya looks after at Cloudflare for the domain. */
export interface Cloudflare {
  zone: string;
  /** The public address that the domain leads to. */
  address?: string | null;
  home_name?: string | null;
  home_address?: string | null;
  proxied: boolean;
  records: { name: string; content: string }[];
  problem?: string | null;
  detail?: string | null;
  next_at?: string | null;
}
export interface DomainAnswer {
  domain?: Domain | null;
  /** Undefined for a server that cannot do it. */
  cloudflare?: Cloudflare | null;
  /** Records that Heya could not delete at Cloudflare. */
  left?: string[];
}
/** Replaces the whole setting. Without a token the stored one stays. */
export interface SetCloudflare {
  token?: string;
  take_over?: boolean;
  home_address: string | null;
  proxied: boolean;
}
// The types of the server do not have these addresses yet.
const request = typed as unknown as <T = DomainAnswer>(
  method: string,
  route: string,
  options?: { body: unknown; timeout?: number },
) => Promise<T>;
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

/** What heya.media found on the way to the domain. Null is what nobody can tell from there. */
export type DomainReach = Schema["Reach"] & {
  leads_here?: boolean | null;
  secure?: boolean | null;
};
/** heya.media calls the domain at this port, for up to 9 seconds. */
export const tryDomain = (port: number) =>
  request<DomainReach>("POST", "/v1/admin/network/reach", {
    body: { port, domain: true },
    timeout: 15_000,
  });

/** The bare name of what somebody types or pastes, such as an address with https. */
export const domainOf = (text: string) =>
  text.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "").replace(/\.$/, "");
