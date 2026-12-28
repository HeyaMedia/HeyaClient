import { computed, effect, signal } from "nsh";
import { request, type Schema, sessionVersion } from "./client";
import { readPending } from "./pending";

export type Answer = Schema["ItemFacts"];
export type Link = Schema["FactLink"];
export type Awards = NonNullable<Answer["awards"]>;
export type Source = Awards["sources"][number];

/** A partial answer already has useful links. Keep them if the next request fails. */
export function useFacts(subject: () => string | undefined, person = false) {
  const id = computed(subject);
  // Undefined while loading, null for a server without this route.
  const found = signal<{ id: string; version: number; answer: Answer | null }>();
  effect(() => {
    const key = id();
    const version = sessionVersion();
    if (!key) return;
    const controller = new AbortController();
    const options = { path: { id: key }, signal: controller.signal };
    const stop = readPending(
      () =>
        person
          ? request("GET", "/v1/people/{id}/facts", options)
          : request("GET", "/v1/items/{id}/facts", options),
      (answer) => found.set({ id: key, version, answer }),
      () =>
        found.update((last) =>
          last?.id === key && last.version === version ? last : { id: key, version, answer: null }
        ),
    );
    return () => {
      stop();
      controller.abort();
    };
  });
  return computed(() => {
    const result = found();
    return result && result.id === id() && result.version === sessionVersion()
      ? result.answer
      : undefined;
  });
}

export const factPageSize = 20;

/** A fact can lead to more than one page of library items. Only the server knows which ones. */
export async function relatedItems(fact: string, offset: number, signal: AbortSignal) {
  const rows = await request("GET", "/v1/items", {
    query: { fact, offset, limit: factPageSize },
    signal,
  });
  return rows.map((row): Link => ({
    item: row.id,
    people: [],
    kind: row.kind,
    name: row.title,
    note: row.creator,
    year: row.year,
  }));
}
