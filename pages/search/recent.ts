// What was searched for on this device, newest first: the title, person or
// album that a search led to, or its words when it led nowhere.
import { signal, Storage, untracked } from "nsh";
import { later, said, t } from "../../i18n";
import { hydrate } from "../../api/catalog";
import { server as serverAddress, username } from "../../api/client";
import { cover, landscape } from "../../library";
import type { Art } from "../../model";
import {
  openAlbum,
  openAudiobook,
  openEpisode,
  openPerson,
  openTitle,
  type Route,
} from "../../store";

export interface RecentHit {
  kind: "title" | "person" | "album" | "episode" | "audiobook";
  id: string;
  title: string;
  /** What it is, such as "Artist". */
  note: string;
  image?: Art;
  round?: boolean;
}
export interface Recent {
  term: string;
  hit?: RecentHit;
}

const limit = 10;
let key = "";
let touched = false;
export const recents = signal<Recent[]>([]);
const same = (a: Recent, b: Recent) =>
  a.hit || b.hit ? a.hit?.id === b.hit?.id : a.term.toLowerCase() === b.term.toLowerCase();

const read = (value: unknown): Recent[] => {
  if (typeof value === "string") return value.trim() ? [{ term: value }] : [];
  if (!value || typeof value !== "object") return [];
  const { term, hit } = value as Partial<Recent>;
  if (typeof term !== "string") return [];
  const whole = hit && [hit.kind, hit.id, hit.title, hit.note].every((v) => typeof v === "string");
  return [whole ? { term, hit } : { term }];
};

export function loadRecents() {
  const next = "heya.recentSearches" +
    (":" + JSON.stringify([untracked(serverAddress), untracked(username)]));
  if (next === key) return;
  key = next;
  touched = false;
  recents.set([]);
  void Storage.getItem(key).catch(() => null).then((raw) => {
    if (!raw || touched || key !== next) return;
    try {
      const saved = JSON.parse(raw);
      if (Array.isArray(saved)) recents.set(saved.flatMap(read).slice(0, limit));
    } catch {
      // An unreadable list counts as empty.
    }
  });
}
function save(next: Recent[]) {
  touched = true;
  recents.set(next);
  void (next.length ? Storage.setItem(key, JSON.stringify(next)) : Storage.removeItem(key))
    .catch(() => {});
}
export function remember(term: string, hit?: RecentHit) {
  const now: Recent = { term: term.trim(), hit };
  if (!now.term) return;
  // What was opened takes the place of the words that found it.
  const rest = untracked(recents).filter((r) =>
    !same(r, now) && !(hit && !r.hit && r.term.toLowerCase() === now.term.toLowerCase())
  );
  save([now, ...rest].slice(0, limit));
}
export const forget = (gone: Recent) => save(untracked(recents).filter((r) => !same(r, gone)));
export const forgetAll = () => save([]);

export const kinds = {
  movie: later("Movie"),
  tv: later("Series"),
  anime: later("Anime"),
  artist: later("Artist"),
  book: later("Book"),
  podcast: later("Podcast"),
};
/** The page that a search led to, as an entry of the list. */
export function hitOf(route: Route): RecentHit | undefined {
  switch (route.page) {
    case "detail": {
      const item = route.title;
      return {
        kind: "title",
        id: item.id,
        title: item.title,
        note: said(kinds[item.kind]),
        image: cover(item),
        round: item.kind === "artist",
      };
    }
    case "album":
      return {
        kind: "album",
        id: route.album.id,
        title: route.album.title,
        note: t("Album"),
        image: route.album.cover,
      };
    case "episode":
      return {
        kind: "episode",
        id: route.episode.id,
        title: route.episode.title,
        note: route.series.title,
        image: route.episode.still ?? landscape(route.series),
      };
    case "audiobook":
      return {
        kind: "audiobook",
        id: route.book.id,
        title: route.book.title,
        note: t("Audiobook"),
        image: route.book.cover,
      };
  }
}

/** Opens it, if `still` holds once the server has answered. False when the library no longer has it. */
export async function openRecent(
  hit: Pick<RecentHit, "kind" | "id">,
  still = () => true,
): Promise<boolean> {
  if (hit.kind === "person") {
    openPerson(hit.id);
    return true;
  }
  const model = await hydrate([hit.id]);
  if (!still()) return true;
  if (hit.kind === "album") {
    const found = model.albumsOn("results")[0];
    if (found) openAlbum(found.artist, found.album);
    return !!found;
  }
  if (hit.kind === "episode") {
    const found = model.episodesOn("results")[0];
    if (found) openEpisode(found.series, found.episode);
    return !!found;
  }
  if (hit.kind === "audiobook") {
    const found = model.homeItemsOn("results")[0];
    if (found?.kind === "audiobook") openAudiobook(found.book);
    return found?.kind === "audiobook";
  }
  const found = model.titlesOn("results")[0];
  if (found) openTitle(found);
  return !!found;
}
