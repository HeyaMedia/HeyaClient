// Who is in the picture at each moment of a movie or episode (GET /v1/items/{id}/on-screen).
import { request, type Schema } from "./client";
import { serverDetail } from "./library";

/** `seen` has [from, to, x]: milliseconds of the file, and the place from 0 (left) to 1000
 * (right). `scenes` has [from, to], and joins what a short absence splits. */
export type OnScreenPerson = Schema["OnScreenPerson"];
export type OnScreen = Schema["OnScreen"];

export const onScreen = (id: string, file_id: string) =>
  request("GET", "/v1/items/{id}/on-screen", { path: { id }, query: { file_id } });

/** Says who the person named at `at_ms` really is, or null for nobody of the cast. */
export const nameOnScreen = (
  id: string,
  body: { file_id: string; person_id: string; at_ms: number; is: string | null },
) => request("PUT", "/v1/items/{id}/on-screen/name", { path: { id }, body });

/** The billed cast of a title. */
export const castOf = async (title: string) => (await serverDetail(title)).item.details?.cast ?? [];

/** Those in the picture at `ms`, from left to right, then the others of the same scene. */
export function peopleAt(people: OnScreenPerson[], ms: number) {
  const now: { person: OnScreenPerson; x: number }[] = [];
  const near: OnScreenPerson[] = [];
  for (const person of people) {
    const seen = person.seen.find(([from, to]) => ms >= from && ms < to);
    if (seen) now.push({ person, x: seen[2] });
    else if (person.scenes.some(([from, to]) => ms >= from && ms < to)) near.push(person);
  }
  return { now: now.sort((a, b) => a.x - b.x).map(({ person }) => person), near };
}
