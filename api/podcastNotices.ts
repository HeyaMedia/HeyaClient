// This device's choices for system notifications about new episodes.
import { signal } from "nsh";
import { plural } from "../i18n";
import type { ArrivedShow } from "./events";

/** Off until the user turns them on in Settings. */
export const podcastNotices = signal(false);
/** The shows that stay quiet while the notifications are on. */
export const quietShows = signal<string[]>([]);

export function setShowNotices(id: string, on: boolean) {
  quietShows.update((ids) => [...ids.filter((known) => known !== id), ...(on ? [] : [id])]);
}

/** The system's notifications for what arrived, one for each show that is not quiet. */
export function noticesFor(shows: ArrivedShow[], quiet: string[]) {
  return shows.filter((show) => !quiet.includes(show.id)).map((show) => ({
    id: "podcast:" + show.id,
    title: show.title,
    body: show.count === 1
      ? show.episodes[0]?.title ?? ""
      : plural(show.count, "{n} new episodes", "{n} new episodes"),
  }));
}
