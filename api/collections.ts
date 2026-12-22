// The films of a collection that are not in the library
// (GET /v1/collections/{key}/missing).
import { effect, signal, untracked } from "nsh";
import { request, type Schema, sessionVersion } from "./client";

export type MissingParts = Schema["MissingFilms"];
export type MissingPart = MissingParts["parts"][number];

/** Waits before asking again while the metadata service reads a collection. */
const waits = [1500, 3000, 6000, 12000];

/** Follows a collection's films; none for "". The sections are extra, so a failure leaves them out. */
export function useMissingParts(collection: () => string) {
  const found = signal<{ key: string; answer: MissingParts } | undefined>(undefined);
  effect(() => {
    const key = collection();
    const session = sessionVersion();
    if (!key) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async (tries: number) => {
      try {
        const answer = await request("GET", "/v1/collections/{key}/missing", { path: { key } });
        if (gone || session !== untracked(sessionVersion)) return;
        // What is in the library shows while the rest is still being read.
        found.set({ key, answer });
        if (answer.state === "pending" && tries < waits.length) {
          timer = setTimeout(() => void read(tries + 1), waits[tries]);
        }
      } catch {
        // The library itself still works without this.
      }
    };
    // The request writes signals, which an effect must not do while it runs.
    queueMicrotask(() => void read(0));
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  });
  return () => found()?.key === collection() ? found()?.answer : undefined;
}
