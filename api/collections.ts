// The films of a collection that are not in the library
// (GET /v1/collections/{key}/missing).
import { cleanup, signal, untracked } from "nsh";
import { request, type Schema, sessionVersion } from "./client";

export type MissingParts = Schema["MissingFilms"];
export type MissingPart = MissingParts["parts"][number];

/** Waits before asking again while the metadata service reads a collection. */
const waits = [1500, 3000, 6000, 12000];

/** Reads a collection's missing films. The section is extra, so a failure leaves it out. */
export function useMissingParts(key: string) {
  const answer = signal<MissingParts | undefined>(undefined);
  const session = untracked(sessionVersion);
  let gone = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async (tries: number) => {
    try {
      const next = await request("GET", "/v1/collections/{key}/missing", { path: { key } });
      if (gone || session !== untracked(sessionVersion)) return;
      if (next.state === "pending" && tries < waits.length) {
        timer = setTimeout(() => void read(tries + 1), waits[tries]);
      } else answer.set(next);
    } catch {
      // The library itself still works without this section.
    }
  };
  void read(0);
  cleanup(() => {
    gone = true;
    clearTimeout(timer);
  });
  return answer;
}
