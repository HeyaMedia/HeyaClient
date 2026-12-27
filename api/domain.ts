// The domain for which the server gets a certificate from Let's Encrypt by itself.
import { request as typed } from "./client";

export interface Domain {
  name: string;
  /** The certificate works. That can be so while a renewal fails. */
  ready: boolean;
  problem?: string | null;
  /** The words of Let's Encrypt, in English. */
  detail?: string | null;
  next_at?: string | null;
}
type Answer = { domain?: Domain | null };
// The types of the server do not have these addresses yet.
const request = typed as unknown as (
  method: string,
  route: string,
  options?: { body: unknown },
) => Promise<Answer>;
const route = "/v1/admin/network/domain";

export const TERMS = "https://letsencrypt.org/repository/";
export const readDomain = () => request("GET", route);
export const removeDomain = () => request("DELETE", route);
/** The same name again tries at once. */
export const setDomain = (name: string) =>
  request("PUT", route, { body: { name, terms_agreed: true } });

/** The bare name of what somebody types or pastes, such as an address with https. */
export const domainOf = (text: string) =>
  text.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "").replace(/\.$/, "");
