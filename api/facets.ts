import { request } from "./client";
import { type FacetValue, type FilterField } from "./libraryQuery";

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
