// What the server knows about an actor or crew member beyond their credits
// (GET /v1/people/{id}).
import { cleanup, signal, untracked } from "nsh";
import { request, type Schema, sessionVersion } from "./client";

export type PersonDetails = Schema["Person"];
export type KnownForTitle = PersonDetails["known_for"][number];

/** Waits before asking again while the metadata service reads a person. */
const waits = [250, 500, 1000, 1000, 2000, 3000, 5000, 8000, 15000];

/** Reads a person's details, with what is known so far while more is on its way. A failure
 * leaves them out: the page still has the credits. */
export function usePersonDetails(id: string) {
  const answer = signal<PersonDetails | undefined>(undefined);
  const waiting = signal(true);
  const session = untracked(sessionVersion);
  let gone = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async (tries: number) => {
    try {
      const next = await request("GET", "/v1/people/{id}", { path: { id } });
      if (gone || session !== untracked(sessionVersion)) return;
      answer.set(next);
      if (next.state === "pending" && tries < waits.length) {
        timer = setTimeout(() => void read(tries + 1), waits[tries]);
      } else waiting.set(false);
    } catch {
      if (!gone) waiting.set(false);
    }
  };
  void read(0);
  cleanup(() => {
    gone = true;
    clearTimeout(timer);
  });
  return { answer, waiting };
}
