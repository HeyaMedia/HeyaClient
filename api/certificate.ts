// The certificate that an administrator gives the server for https.
import { request, type Schema } from "./client";
import { originOf } from "./addresses";

export type Certificate = Schema["Certificate"];
export const readCertificate = () => request("GET", "/v1/admin/network/certificate");
export const removeCertificate = () => request("DELETE", "/v1/admin/network/certificate");
/** Sends both as PEM text. A key that is in the file of the certificate too stays here. */
export const setCertificate = (chain: string, key: string) =>
  request("PUT", "/v1/admin/network/certificate", {
    body: { chain: chain.replace(ownKey, "").trim(), key: key.trim() },
  });
/** The server stores the certificate as it is, and only the key sealed. */
const ownKey = /-----BEGIN ([A-Z ]*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/g;

/** Whether a certificate with these names is for this https address. */
export function covers(names: string[], url: string) {
  const host = /^https:\/\/(.+?)(?::\d+)?$/.exec(originOf(url) ?? "")?.[1].replace(/^\[|\]$/g, "");
  return !!host && names.some((name) => {
    const plain = name.toLowerCase();
    // A star stands for one part of the name.
    return plain === host || (plain.startsWith("*.") && host.replace(/^[^.]+/, "*") === plain);
  });
}
