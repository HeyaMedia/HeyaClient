// Coming and missed episodes of the running series (GET /v1/upcoming), with
// each series' title record for its artwork and page.
import { batch, computed, signal, untracked } from "nsh";
import type { Title } from "../model";
import { hydrate } from "./catalog";
import {
  type ApiError,
  failure,
  onLibraryChange,
  request,
  type Schema,
  sessionVersion,
} from "./client";

export type Airing = Schema["Airing"] & { title_record?: Title };

const coming = signal<Airing[]>([]);
const missing = signal<Airing[]>([]);
const loaded = signal(false);
const loading = signal(false);
const error = signal<ApiError | undefined>(undefined);
export const upcoming = { coming, missing, loaded, loading, error };

const fresh = 10 * 60_000;
let read = 0;
let at = 0;

/** Loads the schedule, unless one from the last ten minutes is shown. */
export async function loadUpcoming(force = false) {
  if (untracked(loading) || (!force && untracked(loaded) && Date.now() - at < fresh)) return;
  const session = untracked(sessionVersion);
  const mine = ++read;
  const valid = () => mine === read && session === untracked(sessionVersion);
  batch(() => {
    loading.set(true);
    error.set(undefined);
  });
  try {
    const answer = await request("GET", "/v1/upcoming");
    const ids = [...new Set([...answer.coming, ...answer.missing].map((a) => a.series_id))];
    const pages = await Promise.all(
      Array.from(
        { length: Math.ceil(ids.length / 100) },
        (_, n) => hydrate(ids.slice(n * 100, n * 100 + 100)),
      ),
    );
    if (!valid()) return;
    const titles = new Map<string, Title>();
    for (const model of pages) {
      for (const id of ids) {
        const item = model.homeItem(id);
        if (item?.kind === "title") titles.set(id, item.title);
      }
    }
    const shown = (list: Schema["Airing"][]) =>
      list.map((a) => ({ ...a, title_record: titles.get(a.series_id) }));
    batch(() => {
      coming.set(shown(answer.coming));
      missing.set(shown(answer.missing));
      loaded.set(true);
      loading.set(false);
    });
    at = Date.now();
  } catch (e) {
    if (!valid()) return;
    batch(() => {
      error.set(failure(e));
      loading.set(false);
    });
  }
}

const pad = (n: number) => String(n).padStart(2, "0");
/** A local calendar day as YYYY-MM-DD. */
export const dayKey = (d: Date) =>
  d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
/** The viewer's day of an episode: from its exact time, else the day it first airs. */
export const airDay = (a: Airing) => a.airs_at ? dayKey(new Date(a.airs_at)) : a.date;
export const airTime = (a: Airing) => {
  if (!a.airs_at) return "";
  const d = new Date(a.airs_at);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
};
export const localDay = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};
/** Whole days from today to a day; negative in the past. */
export const daysUntil = (key: string) =>
  Math.round((localDay(key).getTime() - localDay(dayKey(new Date())).getTime()) / 86_400_000);

/** The next two weeks, for the TV dashboard's shelf. */
export const soon = computed(() => coming().filter((a) => daysUntil(airDay(a)) <= 14).slice(0, 18));

onLibraryChange(() => {
  read++;
  at = 0;
  batch(() => {
    coming.set([]);
    missing.set([]);
    loaded.set(false);
    loading.set(false);
    error.set(undefined);
  });
});
