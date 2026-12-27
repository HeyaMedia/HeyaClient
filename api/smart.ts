// Songs picked by rules (GET /v1/browse?view=smart): the server's automatic
// lists and the rules of the smart playlist page.
import { computed, signal, untracked } from "nsh";
import { later, said, t } from "../i18n";
import { fromServer } from "../i18n/server";
import type { Playable } from "../library";
import { playlists, playlistSection } from "./playlists";
import { browse, type BrowseQuery } from "./catalog";
import { onOwnWrite, type Schema, sessionVersion } from "./client";
import { eventStreamLive, onRevision } from "./events";

export type SmartRules = Schema["SmartRules"];
export type SmartRule = Schema["SmartRule"];
export type SmartField = Schema["SmartField"];

export interface AutoList {
  id: "recently_played" | "recently_added" | "fresh";
  name: string;
  text: string;
  mark: "clock" | "plus" | "leaf";
}
export const autoLists = (): AutoList[] => [
  {
    id: "fresh",
    name: t("Fresh Music"),
    text: t("Favorites you haven't heard this month"),
    mark: "leaf",
  },
  {
    id: "recently_played",
    name: t("Recently Played"),
    text: t("The songs you heard last"),
    mark: "clock",
  },
  {
    id: "recently_added",
    name: t("Recently Added"),
    text: t("New songs in the library"),
    mark: "plus",
  },
];
export type SoundField = "mood" | "tempo";
/** The songs of one mood or tempo band, picked by a rule. */
export interface SoundList {
  id: string;
  name: string;
  text: string;
  rules: SmartRules;
  mark?: undefined;
}
const soundText: Record<string, string> = {
  relaxed: later("Songs that sound calm"),
  happy: later("Songs that sound cheerful"),
  sad: later("Songs that sound wistful"),
  aggressive: later("Songs that sound intense"),
  party: later("Songs that sound like a party"),
  acoustic: later("Songs with acoustic instruments"),
  electronic: later("Songs with electronic instruments"),
  instrumental: later("Songs without a singer"),
};
const moodNames: Record<string, string> = { sad: later("Melancholy") };
/** The list behind a value of the mood or tempo facets. */
export function soundList(field: SoundField, value: string, label?: string): SoundList {
  const [from, to] = value.split("-").map(Number);
  const name = fromServer(label) ?? said(moodNames[value]) ??
    (field === "mood"
      ? value.charAt(0).toUpperCase() + value.slice(1)
      : to >= 300
      ? t("{from} BPM and over", { from })
      : from <= 30
      ? t("Under {to} BPM", { to: to + 1 })
      : from + "–" + to + " BPM");
  return {
    id: field + "/" + value,
    name,
    text: field === "mood" ? said(soundText[value]) ?? t("Songs by mood") : t("Songs by tempo"),
    rules: {
      match: "all",
      rules: [field === "mood" ? { field, text: value } : { field, from, to }],
      sort: "random",
      limit: 500,
    },
  };
}
/** An automatic list's area in Music. */
export const autoArea = (list: AutoList | SoundList) => "auto/" + list.id;
/** The mood or tempo list at an area in Music. */
export function soundAt(area: string): SoundList | undefined {
  const [, field, value] = /^auto\/(mood|tempo)\/([a-z0-9-]+)$/.exec(area) ?? [];
  return field ? soundList(field as SoundField, value) : undefined;
}
export const autoAt = (area: string) => autoLists().find((list) => autoArea(list) === area);

export const smartQuery = (rules: SmartRules): BrowseQuery => ({
  view: "smart",
  rules: JSON.stringify(rules),
  limit: 60,
});

interface Preview {
  total: number;
  songs: Playable[];
}
const previews = signal<Record<string, Preview>>({});
let readFor = -1;
/** When each card was read. It holds until the library, a play or the profile changes. */
const readAt = new Map<string, number>();
/** Lists such as "added this month" also change with the clock. */
const HOLDS = 60 * 60_000;
onRevision(({ library, profile, history, gap }) => {
  if (library || profile || history || gap) readAt.clear();
});
// The server's word about an own change can come after the page is open again.
onOwnWrite((path) => {
  if (/^\/v1\/(profile|listens|items|libraries|admin)\b/.test(path)) readAt.clear();
});
const holds = (id: string) =>
  untracked(eventStreamLive) && Date.now() - (readAt.get(id) ?? 0) < HOLDS;
/** What a smart playlist's card shows, once it was read. */
export const smartPreview = (id: string): Preview | undefined => previews()[id];
/** What an automatic list's card shows, once `loadAutoLists` read it. */
export const autoPreview = (id: AutoList["id"]): Preview | undefined => {
  return smartPreview(id);
};
/** Reads one card's count and covers. */
export const loadPreview = (id: string) => readPreview(id, { view: "smart", list: id, limit: 8 });
/** Reads the covers of a mood or tempo card once. */
export function loadRules(list: SoundList) {
  if (!untracked(previews)[list.id]) {
    readPreview(list.id, { ...smartQuery(list.rules), limit: 8 });
  }
}
function readPreview(id: string, query: BrowseQuery) {
  const version = untracked(sessionVersion);
  // A change during the read takes this away again, so that the next visit reads.
  const asked = Date.now();
  readAt.set(id, asked);
  void browse(query).then((model) => {
    if (version !== untracked(sessionVersion)) return;
    previews.update((all) => ({
      ...all,
      [id]: { total: model.total ?? 0, songs: model.tracksOn("results") },
    }));
  }).catch(() => {
    if (readAt.get(id) === asked) readAt.delete(id);
  });
}
/** Reads the counts and covers of the automatic lists and the listener's smart playlists. */
export function loadAutoLists() {
  const version = untracked(sessionVersion);
  if (readFor !== version) {
    previews.set({});
    readAt.clear();
  }
  readFor = version;
  for (const { id } of autoLists()) if (!holds(id)) loadPreview(id);
  const own = untracked(playlistSection.ready) ? Promise.resolve() : playlistSection.load();
  void Promise.resolve(own).then(() => {
    if (version !== untracked(sessionVersion)) return;
    for (const list of untracked(playlists)) {
      if (list.rules && !holds(list.id)) loadPreview(list.id);
    }
  }).catch(() => {});
}
/** Whether the cards of every automatic list have been read. */
export const autoListsRead = computed(() => autoLists().every((list) => autoPreview(list.id)));
