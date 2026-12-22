// Songs picked by rules (GET /v1/browse?view=smart): the server's automatic
// lists and the rules of the smart playlist page.
import { computed, signal, untracked } from "nsh";
import type { Playable } from "../library";
import { isLoved, playlists, playlistSection, trackId } from "../store";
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
/** An automatic list's area in Music. */
export const autoArea = (list: AutoList) => "auto/" + list.id;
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
export function loadPreview(id: string) {
  const version = untracked(sessionVersion);
  void browse({ view: "smart", list: id, limit: 8 }).then((model) => {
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
