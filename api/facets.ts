import type { Title } from "../model";
import { request } from "./client";
import { type FacetField, facetsOf, type FacetValue, type FilterField } from "./libraryQuery";

export interface FacetPage {
  values: FacetValue[];
  next: number | null;
}

/** One facet page from the selected, granted server library. */
export async function loadFacets(
  group: string | undefined,
  libraryId: string | undefined,
  field: FilterField,
  q: string,
  offset: number,
  limit = 60,
  sort?: "count",
): Promise<FacetPage> {
  const page = await request("GET", "/v1/browse", {
    query: {
      view: "facets",
      group,
      library_id: libraryId,
      field,
      q: q.trim(),
      offset,
      limit,
      sort,
    },
  });
  if (!("values" in page)) throw new Error("Expected a facet page");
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
  const fold = (text: string) =>
    text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "");
  const search = fold(q.trim());
  const all = facetsOf(titles, field).filter(({ label }) => fold(label).includes(search));
  const end = offset + limit;
  return { values: all.slice(offset, end), next: end < all.length ? end : null };
}
