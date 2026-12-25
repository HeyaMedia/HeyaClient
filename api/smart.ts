// Songs picked by rules (GET /v1/browse?view=smart): the server's automatic
// lists and the rules of the smart playlist page.
import { computed, signal, untracked } from "nsh";
import type { Playable } from "../library";
import { isLoved, trackId } from "../store";
import { playlists, playlistSection } from "./playlists";
import { browse, type BrowseQuery, songs } from "./catalog";
import { fixtures, type Schema, sessionVersion } from "./client";

export type SmartRules = Schema["SmartRules"];
export type SmartRule = Schema["SmartRule"];
export type SmartField = Schema["SmartField"];

export interface AutoList {
  id: "recently_played" | "recently_added" | "fresh";
  name: string;
  text: string;
  mark: "clock" | "plus" | "leaf";
}
export const autoLists: AutoList[] = [
  {
    id: "fresh",
    name: "Fresh Music",
    text: "Favorites you haven't heard this month",
    mark: "leaf",
  },
  {
    id: "recently_played",
    name: "Recently Played",
    text: "The songs you heard last",
    mark: "clock",
  },
  { id: "recently_added", name: "Recently Added", text: "New songs in the library", mark: "plus" },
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
  relaxed: "Songs that sound calm",
  happy: "Songs that sound cheerful",
  sad: "Songs that sound wistful",
  aggressive: "Songs that sound intense",
  party: "Songs that sound like a party",
  acoustic: "Songs with acoustic instruments",
  electronic: "Songs with electronic instruments",
  instrumental: "Songs without a singer",
};
const moodNames: Record<string, string> = { sad: "Melancholy" };
/** The list behind a value of the mood or tempo facets. */
export function soundList(field: SoundField, value: string, label?: string): SoundList {
  const [from, to] = value.split("-").map(Number);
  const name = label ?? moodNames[value] ??
    (field === "mood"
      ? value.charAt(0).toUpperCase() + value.slice(1)
      : to >= 300
      ? from + " BPM and over"
      : from <= 30
      ? "Under " + (to + 1) + " BPM"
      : from + "–" + to + " BPM");
  return {
    id: field + "/" + value,
    name,
    text: field === "mood" ? soundText[value] ?? "Songs by mood" : "Songs by tempo",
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
export const autoAt = (area: string) => autoLists.find((list) => autoArea(list) === area);

export const smartQuery = (rules: SmartRules): BrowseQuery => ({
  view: "smart",
  rules: JSON.stringify(rules),
  limit: 60,
});

/** The sample library's version of an automatic list. */
export function sampleAuto(id: AutoList["id"]): Playable[] {
  const all = songs();
  return id === "fresh"
    ? all.filter((song) => isLoved(trackId(song)))
    : id === "recently_added"
    ? all.slice().sort((a, b) => (b.album?.year ?? 0) - (a.album?.year ?? 0)).slice(0, 50)
    : all.filter((_, i) => i % 7 === 3);
}

interface Preview {
  total: number;
  songs: Playable[];
}
const previews = signal<Record<string, Preview>>({});
let readFor = -1;
/** What a smart playlist's card shows, once it was read. */
export const smartPreview = (id: string): Preview | undefined => previews()[id];
/** What an automatic list's card shows, once `loadAutoLists` read it. */
export const autoPreview = (id: AutoList["id"]): Preview | undefined => {
  if (!fixtures()) return smartPreview(id);
  const all = sampleAuto(id);
  return { total: all.length, songs: all.slice(0, 8) };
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
  void browse(query).then((model) => {
    if (version !== untracked(sessionVersion)) return;
    previews.update((all) => ({
      ...all,
      [id]: { total: model.total ?? 0, songs: model.tracksOn("results") },
    }));
  }).catch(() => {});
}
/** Reads the counts and covers of the automatic lists and the listener's smart playlists. */
export function loadAutoLists() {
  if (untracked(fixtures)) return;
  const version = untracked(sessionVersion);
  if (readFor !== version) previews.set({});
  readFor = version;
  for (const { id } of autoLists) loadPreview(id);
  const own = untracked(playlistSection.ready) ? Promise.resolve() : playlistSection.load();
  void Promise.resolve(own).then(() => {
    if (version !== untracked(sessionVersion)) return;
    for (const list of untracked(playlists)) if (list.rules) loadPreview(list.id);
  }).catch(() => {});
}
/** Whether the cards of every automatic list have been read. */
export const autoListsRead = computed(() => autoLists.every((list) => autoPreview(list.id)));
