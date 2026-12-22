// Contributors and works: composers, conductors, performers and the pieces
// they appear on, whether or not the library has them as artists.
import { batch, computed, effect, signal, untracked } from "nsh";
import type { Album, Artist } from "../model";
import type { Playable } from "../library";
import { hydrate } from "./catalog";
import { describe, request, type Schema, sessionVersion } from "./client";

export type MusicRole = Schema["MusicRole"];
export type PersonSummary = Schema["MusicPersonSummary"];
export type WorkSummary = Schema["MusicWorkSummary"];
export type Person = Schema["MusicPerson"];
export type Work = Schema["MusicWorkDetail"];
export type PeopleSort = "name" | "tracks";

const step = 60;
/** The roles that have anyone, and the number of works. */
export const creditTotals = () => request("GET", "/v1/music/credits");
export const listPeople = (role: MusicRole, sort: PeopleSort, q: string, offset = 0) =>
  request("GET", "/v1/music/people", {
    query: { role, sort, q: q || undefined, offset, limit: step },
  });
export const listWorks = (q: string, offset = 0) =>
  request("GET", "/v1/music/works", { query: { q: q || undefined, offset, limit: step } });
export const readPerson = (key: string, role?: MusicRole, offset = 0, limit = step) =>
  request("GET", "/v1/music/person", { query: { key, role, offset, limit } });
/** Every track of a person, up to a thousand, to play. */
export async function personTracks(key: string, role?: MusicRole) {
  const ids: string[] = [];
  let next: number | null | undefined = 0;
  while (next != null && ids.length < 1000) {
    const answer: Person = await readPerson(key, role, next, 200);
    ids.push(...answer.track_ids);
    next = answer.next;
  }
  return resolveTracks(ids);
}
export const readWork = (key: string) => request("GET", "/v1/music/work", { query: { key } });

/** Reads an answer again when what it depends on changes, and drops late answers. */
export function useAnswer<T>(ask: () => string, read: () => Promise<T>) {
  const state = signal<{ value?: T; problem?: string }>({});
  const again = signal(0);
  effect(() => {
    ask();
    sessionVersion();
    again();
    let live = true;
    void untracked(read).then(
      (value) => live && state.set({ value }),
      (error) => live && state.set({ problem: describe(error) }),
    );
    return () => {
      live = false;
    };
  });
  return {
    value: () => state().value,
    problem: computed(() => state().problem ?? ""),
    retry: () => {
      state.set({});
      again.update((n) => n + 1);
    },
  };
}

/** A list that grows a page at a time and starts over when its question changes. */
export function usePages<T, A extends { next?: number | null }>(p: {
  ask: () => string;
  read: (offset: number) => Promise<A>;
  rows: (answer: A, fresh: boolean) => T[] | Promise<T[]>;
}) {
  const rows = signal<T[]>([]);
  const first = signal<A>();
  const next = signal<number | null>(0);
  const loading = signal(false);
  const problem = signal("");
  let run = 0;
  async function load(fresh: boolean) {
    if (!fresh && (untracked(loading) || untracked(next) == null)) return;
    const turn = fresh ? ++run : run;
    const version = untracked(sessionVersion);
    const live = () => turn === run && version === untracked(sessionVersion);
    batch(() => {
      loading.set(true);
      problem.set("");
    });
    try {
      const answer = await p.read(fresh ? 0 : untracked(next)!);
      const found = await p.rows(answer, fresh);
      if (!live()) return;
      batch(() => {
        if (fresh) first.set(answer);
        rows.update((shown) => fresh ? found : [...shown, ...found]);
        next.set(answer.next ?? null);
      });
    } catch (error) {
      if (live()) problem.set(describe(error));
    } finally {
      if (live()) loading.set(false);
    }
  }
  effect(() => {
    p.ask();
    sessionVersion();
    // Not inside the effect's own run, which must not write signals.
    const timer = setTimeout(() => void load(true), 0);
    return () => {
      clearTimeout(timer);
      run++;
    };
  });
  return {
    rows,
    first,
    loading,
    problem,
    more: computed(() => next() != null && !!first()),
    load: () => void load(!untracked(first)),
  };
}

const chunk = 100;
/** The albums in the server's order. Each request resolves at most a hundred. */
export async function resolveAlbums(ids: string[]) {
  const found: { artist: Artist; album: Album }[] = [];
  for (let i = 0; i < ids.length; i += chunk) {
    found.push(...(await hydrate(ids.slice(i, i + chunk))).albumsOn("results"));
  }
  return found;
}
export async function resolveTracks(ids: string[]) {
  const found: Playable[] = [];
  for (let i = 0; i < ids.length; i += chunk) {
    found.push(...(await hydrate(ids.slice(i, i + chunk))).tracksOn("results"));
  }
  return found;
}
