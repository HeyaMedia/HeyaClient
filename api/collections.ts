// What a collection holds: its viewing orders (GET /v1/collections/{key}/orders)
// and its films that are not in the library (GET /v1/collections/{key}/missing).
import { readPending } from "./pending";
import { effect, signal, Storage, untracked } from "nsh";
import { request, type Schema, sessionVersion } from "./client";

/** A movie, a show or a season at its place in an order. Without an item, no library has it. */
export type OrderItem = Schema["CollectionOrderItem"];
export type CollectionOrders = Schema["CollectionOrders"];
export const readOrders = (key: string) =>
  request("GET", "/v1/collections/{key}/orders", { path: { key } });

const choicesKey = "heya.collectionOrders";
/** The order this device chose for a collection, by its name. */
const choices = signal<Record<string, string>>({});
void Storage.getItem(choicesKey).then((saved) => {
  const old = JSON.parse(saved ?? "{}");
  if (old && typeof old === "object") choices.set({ ...old, ...untracked(choices) });
}).catch(() => {});
export const chosenOrder = (key: string) => choices()[key];
export function chooseOrder(key: string, name: string) {
  const { [key]: _old, ...rest } = untracked(choices);
  // The latest 200 collections are enough.
  const next = Object.fromEntries([...Object.entries(rest).slice(-199), [key, name]]);
  choices.set(next);
  void Storage.setItem(choicesKey, JSON.stringify(next)).catch(() => {});
}

export type MissingParts = Schema["MissingFilms"];
export type MissingPart = MissingParts["parts"][number];

/** Follows a collection's films; none for "". The sections are extra, so a failure leaves them out. */
export function useMissingParts(collection: () => string) {
  const found = signal<{ key: string; answer: MissingParts } | undefined>(undefined);
  effect(() => {
    const key = collection();
    const session = sessionVersion();
    if (!key) return;
    let end: (() => void) | undefined;
    let gone = false;
    // The request writes signals, which an effect must not do while it runs.
    queueMicrotask(() => {
      if (gone) return;
      end = readPending(
        () => request("GET", "/v1/collections/{key}/missing", { path: { key } }),
        // What is in the library shows while the rest is still being read.
        (answer) => {
          if (session === untracked(sessionVersion)) found.set({ key, answer });
        },
      );
    });
    return () => {
      gone = true;
      end?.();
    };
  });
  return () => found()?.key === collection() ? found()?.answer : undefined;
}
