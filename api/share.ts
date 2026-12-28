// The public page of a song at heya.media, which somebody without a server can open. The server
// is asked when a menu opens, not for each row of a list.
import { signal, untracked } from "nsh";
import { request } from "./client";

/** The address of the page. Null when nothing is known that it could show. */
const links = signal<Record<string, string | null>>({});
const asked = new Set<string>();

/** Undefined until the server has answered. */
export const shareLink = (id: string) => links()[id];

/** Asks once. A song without a page is asked for again, since a match may come later. */
export async function loadShareLink(id: string): Promise<string | null | undefined> {
  const known = untracked(links)[id];
  if (known || asked.has(id)) return known;
  asked.add(id);
  try {
    const { url } = await request("GET", "/v1/items/{id}/share", { path: { id } });
    links.update((all) => ({ ...all, [id]: url ?? null }));
    return url ?? null;
  } catch {
    return undefined;
  } finally {
    asked.delete(id);
  }
}
