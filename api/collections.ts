// What a collection holds: its viewing orders (GET /v1/collections/{key}/orders)
// and its films that are not in the library (GET /v1/collections/{key}/missing).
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
