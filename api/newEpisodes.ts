// The episodes that arrived in followed shows since they were followed: their
// number, and a note when one arrives while the app is open.
import { effect, signal, untracked } from "nsh";
import { fixtures, request, type Schema, sessionVersion, signedIn } from "./client";
import { type ArrivedShow, podcastNews, podcastSync } from "./events";
import { podcastBrowse } from "./podcasts";
import { notify } from "../components/Toast";
import { openSection } from "../store";

/** How many there are; undefined until the server answered, or when it cannot say. */
export const newCount = signal<number | undefined>(undefined);

/** The newest of them, for Home. */
export const newRows = signal<Schema["PodcastListedEpisode"][]>([]);

/** The filter of the server's lists that holds exactly these episodes. */
export const newFilter: Schema["EpisodeFilter"] = "new";

let turn = 0;
async function read() {
  const session = untracked(sessionVersion);
  const mine = ++turn;
  try {
    const page = await request("GET", "/v1/podcasts/episodes", {
      query: { filter: newFilter, limit: 12 },
    });
    if (mine !== turn || session !== untracked(sessionVersion)) return;
    newCount.set(page.total ?? 0);
    newRows.set(page.items);
  } catch {
    // An older server has no such filter. The number then stays away.
  }
}

/** What arrived, in one line. */
export function arrivalText(shows: ArrivedShow[]) {
  const count = shows.reduce((sum, show) => sum + show.count, 0);
  const [first] = shows;
  if (!first) return "";
  if (count === 1) return "New episode of " + first.title + ": " + (first.episodes[0]?.title ?? "");
  return count + " new episodes of " +
    (shows.length === 1 ? first.title + "." : shows.length + " podcasts.");
}

/** Keeps the number current while the app is open; it shows nothing itself. */
export function NewEpisodes() {
  let session = -1;
  effect(() => {
    const now = sessionVersion();
    // Read again when an episode arrives, after a reconnect and after a change here.
    podcastSync();
    podcastNews();
    podcastBrowse();
    if (fixtures() || !signedIn()) return;
    // The read writes signals, so it runs after this effect.
    queueMicrotask(() => {
      if (now !== session) {
        newCount.set(undefined);
        newRows.set([]);
      }
      session = now;
      void read();
    });
  });
  effect(() => {
    const news = podcastNews();
    if (!news) return;
    untracked(() => {
      const text = arrivalText(news.shows);
      if (text) {
        notify(text, {
          action: { label: "Show", run: () => openSection("Podcasts", "New episodes") },
        });
      }
    });
  });
  return null;
}
