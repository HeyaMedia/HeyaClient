// What people ask for that the library lacks. The server passes a request on to HeyArr.
// Each page that shows the states reads them, and the server tells when one changes.
import { computed, signal, untracked } from "nsh";
import { onLibraryChange, request, type Schema, sessionVersion, signedIn } from "./client";
import { onWritten } from "./events";

export type Requests = Schema["Requests"];
export type Wish = Schema["Request"];
export type Wanted = Schema["NewRequest"];
/** A title that no library of this account has. One of its numbers is there. */
export type Outside = Schema["RequestableTitle"];
export const wantedOf = (one: Outside): Wanted => ({
  kind: one.kind,
  record: one.record ?? undefined,
  tmdb_id: one.tmdb_id ?? undefined,
  release_group: one.release_group ?? undefined,
});

const held = signal<{ session: number; answer: Requests } | undefined>(undefined);
onLibraryChange(() => held.set(undefined));
/** Undefined until the server answered for this session. */
export const requests = computed(() =>
  held()?.session === sessionVersion() ? held()!.answer : undefined
);
/** HeyArr answers, and the account may ask. Otherwise nothing of it shows. */
export const mayRequest = computed(() => requests()?.state === "ready" && !!requests()?.allowed);

let reading: Promise<void> | undefined;
/** Reads the own requests. A failure keeps what was known: the button is an extra. */
export function readRequests(): Promise<void> {
  if (!untracked(signedIn)) return Promise.resolve();
  const session = untracked(sessionVersion);
  return reading ??= request("GET", "/v1/requests")
    .then((answer) => {
      if (session === untracked(sessionVersion)) held.set({ session, answer });
    })
    .catch(() => {})
    .finally(() => (reading = undefined));
}
/** Looks for titles outside the library. The words go to heya.media, so only a press does this. */
export const searchOutside = (q: string) => request("GET", "/v1/requests/search", { query: { q } });
/** The server tells the account of a change. Read only where the states were shown before. */
export const requestsChanged = signal(0);
onWritten((of) => {
  if (!of.some((path) => path.startsWith("/v1/requests")) || !untracked(requests)) return;
  requestsChanged.update((n) => n + 1);
  void readRequests();
});
/** Those of everybody, for an administrator. */
export const readAllRequests = () => request("GET", "/v1/requests", { query: { all: true } });

/** The request for this title, if the account made one. A search names a record, which the list
 * does not have. There the name and the day of release decide. */
export const wishFor = (wanted: Wanted, like?: Pick<Outside, "title" | "released">) =>
  requests()?.requests.find((r) =>
    r.kind === wanted.kind && (
      wanted.release_group
        ? r.release_group === wanted.release_group
        : wanted.item_id
        ? r.item_id === wanted.item_id && covers(r.seasons, wanted.seasons)
        : wanted.tmdb_id
        ? r.tmdb_id === wanted.tmdb_id
        : !!like && r.title === like.title && r.released === like.released
    )
  );
/** No seasons stands for the whole series. */
const covers = (asked: number[], wanted?: number[] | null) =>
  !asked.length || (!!wanted?.length && wanted.every((n) => asked.includes(n)));

export async function ask(wanted: Wanted): Promise<Wish> {
  const wish = await request("POST", "/v1/requests", { body: wanted });
  await readRequests();
  return wish;
}
export async function withdraw(id: number) {
  // The description of the server leaves out the number of the request.
  await request("DELETE", "/v1/requests/{id}", { path: { id } } as never);
  await readRequests();
}

export const readConnection = () => request("GET", "/v1/admin/requests");
export const connect = (body: { address: string; key: string }) =>
  request("PUT", "/v1/admin/requests", { body });
export const disconnect = () => request("DELETE", "/v1/admin/requests");
