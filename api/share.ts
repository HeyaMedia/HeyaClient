// The public pages of a title at heya.media, which somebody without a server can open. The server
// is asked when a menu opens, not for each row of a list.
import { signal, untracked } from "nsh";
import { request } from "./client";
import type { components } from "./openapi";

/** The title itself, then what it belongs to: a song its album and artists, an episode its series. */
export type Shared = components["schemas"]["Shared"];

const known = signal<Record<string, Shared[]>>({});
const asked = new Set<string>();

/** Undefined until the server has answered. */
export const shareLinks = (id: string): Shared[] | undefined => known()[id];

/** Asks once. One with a missing page is asked for again, since a match may come later. */
export async function loadShareLinks(id: string) {
  if (asked.has(id) || untracked(known)[id]?.every((link) => link.url)) return;
  asked.add(id);
  try {
    const { links } = await request("GET", "/v1/items/{id}/share", { path: { id } });
    if (links) known.update((all) => ({ ...all, [id]: links }));
  } catch {
    // The menu goes without it.
  } finally {
    asked.delete(id);
  }
}
