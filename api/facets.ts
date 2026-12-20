import type { Title } from "../model";
import { request } from "./client";
import { facetsOf, type FacetField, type FacetValue } from "./libraryQuery";

export interface FacetPage {
  values: FacetValue[];
  next: number | null;
}

/** One facet page from the selected, granted server library. */
export async function loadFacets(
  group: string | undefined,
  libraryId: string | undefined,
  field: FacetField,
  q: string,
  offset: number,
  limit = 60,
): Promise<FacetPage> {
  const params = [
    ["view", "facets"],
    ["group", group],
    ["library_id", libraryId],
    ["field", field],
    ["q", q.trim()],
    ["offset", offset],
    ["limit", limit],
  ].filter(([, value]) => value != null && value !== "")
    .map(([key, value]) => key + "=" + encodeURIComponent(String(value)));
  const page = await request<{ values: FacetValue[]; next_offset?: number | null }>("GET", "/v1/browse?" + params.join("&"));
  return { values: page.values, next: page.next_offset ?? null };
}

/** The same paging and search contract for the bundled sample library. */
export async function sampleFacets(
  titles: readonly Title[],
  field: FacetField,
  q: string,
  offset: number,
  limit = 60,
): Promise<FacetPage> {
  const fold = (text: string) => text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "");
  const search = fold(q.trim());
  const all = facetsOf(titles, field).filter(({ label }) => fold(label).includes(search));
  const end = offset + limit;
  return { values: all.slice(offset, end), next: end < all.length ? end : null };
}
