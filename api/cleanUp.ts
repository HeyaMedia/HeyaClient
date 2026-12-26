// The upkeep that the server does at night, and the questions that it cannot answer itself.
import { request, type Schema } from "./client";

export type CleanUp = Schema["CleanUp"];
export type CleanUpPart = Schema["CleanUpPart"];
export type CleanUpQuestion = Schema["CleanUpQuestion"];

export const readCleanUp = () => request("GET", "/v1/admin/clean-up");
/**
 * `all` does what the night does. `missing_files` also takes files that are gone since a short time,
 * and `unused_data` deletes what was counted: ask before these two.
 */
export const startCleanUp = (part: Schema["CleanUpChoice"]) =>
  request("POST", "/v1/admin/clean-up", { body: { part } });
/** Days until a missing file leaves the library. 0 is never. */
export const keepMissing = (missing_days: number) =>
  request("PATCH", "/v1/admin/clean-up", { body: { missing_days } });
export const cleanUpQuestions = () => request("GET", "/v1/admin/clean-up/questions");
/** `gone` looks at the storage once more, which can take long. */
export const answerCleanUp = (
  { id, titles }: CleanUpQuestion,
  answer: Schema["CleanUpAnswerChoice"],
) =>
  request("POST", "/v1/admin/clean-up/questions/{id}", {
    path: { id },
    body: { answer, titles },
    timeout: 300_000,
  });
