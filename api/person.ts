// What the server knows about an actor or crew member beyond their credits
// (GET /v1/people/{id}).
import { readPending } from "./pending";
import { cleanup, signal, untracked } from "nsh";
import { request, type Schema, sessionVersion } from "./client";

export type PersonDetails = Schema["Person"];
export type KnownForTitle = PersonDetails["known_for"][number];

/** Reads a person's details, with what is known so far while more is on its way. A failure
 * leaves them out: the page still has the credits. */
export function usePersonDetails(id: string) {
  const answer = signal<PersonDetails | undefined>(undefined);
  const waiting = signal(true);
  const session = untracked(sessionVersion);
  cleanup(readPending(
    () => request("GET", "/v1/people/{id}", { path: { id } }),
    (next, more) => {
      if (session !== untracked(sessionVersion)) return;
      answer.set(next);
      waiting.set(more);
    },
    () => waiting.set(false),
  ));
  return { answer, waiting };
}
