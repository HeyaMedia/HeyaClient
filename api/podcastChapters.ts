// The chapters of the podcast episode that plays, for the time line and the list.
import { computed, effect, signal, untracked } from "nsh";
import { playing, position } from "../store";
import { request, type Schema, sessionVersion } from "./client";
import { isServerEpisode, previewFeed, savedShowId } from "./podcasts";

type Chapter = Schema["PodcastChapter"];

const read = signal<{ id: string; session: number; items: Chapter[] }>({
  id: "",
  session: -1,
  items: [],
});

/** Empty while they load, and for an episode without chapters. */
export const episodeChapters = computed(() => {
  const all = read();
  return all.id === playing()?.id && all.session === sessionVersion() ? all.items : [];
});

/** The place in the list of the chapter that plays, or -1 before the first one. */
export const chapterNow = computed(() => {
  const at = position() * 1000;
  return episodeChapters().findLastIndex((chapter) => chapter.start_ms <= at);
});

const wanted = computed(() => {
  const item = playing();
  if (!isServerEpisode(item)) return "";
  const feed = previewFeed(item.episode.show);
  // The server knows only the episodes of a saved show.
  const show = feed ? savedShowId(feed) : item.episode.show;
  return show ? show + "/" + item.id : "";
});

/** Reads the chapters of each episode that starts, while mounted. */
export function PodcastChapters() {
  effect(() => {
    const [show, id] = wanted().split("/");
    const session = sessionVersion();
    if (!show) return;
    const before = untracked(read);
    if (before.id === id && before.session === session) return;
    void request("GET", "/v1/podcasts/{id}/episodes/{episode_id}/chapters", {
      path: { id: show, episode_id: id },
    })
      .then(({ items }) => {
        if (session === untracked(sessionVersion)) read.set({ id, session, items });
      })
      // The episode plays as well without them.
      .catch(() => {});
  });
  return null;
}
