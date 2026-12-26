// What was heard of an episode or a book, and playing on from there.
import { t } from "../../i18n";
import {
  episodeFinished,
  episodeHeard,
  episodePlayable,
  episodesOf,
  isServerEpisode,
  markPlayed,
  resumeAt,
} from "../../api/podcasts";
import { listenProblem } from "../../api/radio";
import { notify } from "../../components/Toast";
import { chapterQueue, episodeQueue, type Playable } from "../../library";
import { type Podcast } from "../../model";
import {
  heard as storeHeard,
  isPlayed as storePlayed,
  playing,
  positions,
  rate,
  setPlayed as storeSetPlayed,
  start,
} from "../../store";

// A server episode keeps its place in api/podcasts.ts, which saves it to the
// server. Sample episodes and audiobook chapters keep theirs in the store.
export const heard = (
  item: Playable,
) => (isServerEpisode(item) ? episodeHeard(item) : storeHeard(item));

export const isPlayed = (
  item: Playable,
) => (isServerEpisode(item) ? episodeFinished(item) : storePlayed(item));

/** Marks items played or unplayed. Either way, the next play starts from the beginning. */
export function setPlayed(items: Playable[], value: boolean) {
  const local = items.filter((i) => !isServerEpisode(i));
  if (local.length) storeSetPlayed(local, value);
  for (const item of items.filter(isServerEpisode)) {
    void markPlayed(item, value).catch((e) =>
      notify(
        value
          ? t("Could not mark {title} as played. {listenProblem}", {
            title: item.title,
            listenProblem: listenProblem(e),
          })
          : t("Could not mark {title} as unplayed. {listenProblem}", {
            title: item.title,
            listenProblem: listenProblem(e),
          }),
        {
          tone: "poor",
          action: { label: t("Retry"), run: () => setPlayed([item], value) },
        },
      )
    );
  }
}

/** Minutes left of an item at the chosen speed. */
export const minutesLeft = (item: Playable) =>
  Math.max(1, Math.ceil((item.duration - heard(item)) / 60 / rate()));

export const started = (item: Playable) => heard(item) > 0 && !isPlayed(item);

export const unplayed = (p: Podcast) => episodeQueue(p).filter((e) => !isPlayed(e));

/** What plays when a listener resumes an item: the rest of its show or book. */
function resumeQueue(item: Playable): [Playable[], number] {
  if (item.audiobook) {
    const all = chapterQueue(item.audiobook);
    return [
      all,
      Math.max(
        0,
        all.findIndex((c) => c.id === item.id),
      ),
    ];
  }
  if (isServerEpisode(item)) {
    // Pages list the newest first; the queue goes on to the newer episodes in order.
    const list = episodesOf(item.episode.show).items;
    const at = list.findIndex((e) => e.id === item.id);
    const newer = at > 0
      ? list.slice(0, at).reverse().map((e) => episodePlayable(item.podcast!, e))
      : [];
    return [[item, ...newer.filter((e) => !isPlayed(e))], 0];
  }
  if (item.podcast) {
    const all = episodeQueue(item.podcast);
    const at = all.findIndex((e) => e.id === item.id);
    return [[item, ...all.slice(at + 1).filter((e) => !isPlayed(e))], 0];
  }
  return [[item], 0];
}

export function resume(item: Playable, fromStart = false, savedPosition?: number) {
  const [items, index] = resumeQueue(item);
  // The store starts an item at its saved place; a server episode's comes from the server.
  if (isServerEpisode(item) && playing()?.id !== item.id) {
    positions.update((all) => ({ ...all, [item.id]: savedPosition ?? resumeAt(item) }));
  }
  start(items, index, fromStart);
}
