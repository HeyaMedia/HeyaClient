// The episodes that arrived in followed shows since they were followed: their
// number, and a note when one arrives while the app is open.
import { cleanup, effect, Notifications, signal, untracked } from "nsh";
import { focusedWindow, isAvailable } from "nsh/desktop";
import { plural, t } from "../i18n";
import { request, type Schema, sessionVersion, signedIn } from "./client";
import { type ArrivedShow, podcastNews, podcastSync } from "./events";
import { noticesFor, podcastNotices, quietShows } from "./podcastNotices";
import { podcastBrowse, serverShows } from "./podcasts";
import { notify } from "../components/Toast";
import { openSection, openTitle } from "../store";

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
  if (count === 1) {
    return t("New episode of {show}: {episode}", {
      show: first.title,
      episode: first.episodes[0]?.title ?? "",
    });
  }
  return (shows.length === 1
    ? plural(count, "{n} new episodes of {title}.", "{n} new episodes of {title}.", {
      title: first.title,
    })
    : plural(
      count,
      "{n} new episodes of {shows} podcasts.",
      "{n} new episodes of {shows} podcasts.",
      { shows: shows.length },
    ));
}

/** Opens a followed show's page. */
export function openShow(show: { id: string; title: string; image_url?: string | null }) {
  openTitle(
    untracked(serverShows).find((known) => known.id === show.id) ?? {
      id: show.id,
      kind: "podcast",
      title: show.title,
      publisher: "",
      genres: [],
      summary: "",
      cover: show.image_url ?? "",
      episodes: [],
    },
  );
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
    if (!signedIn()) return;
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
  // What a press on a system notification opens.
  const sent = new Map<string, Parameters<typeof openShow>[0]>();
  if (isAvailable) {
    cleanup(Notifications.on("press", ({ id }) => {
      const show = sent.get(id);
      if (show) openShow(show);
    }));
  }
  effect(() => {
    const news = podcastNews();
    if (!news) return;
    // A toast writes signals, so it is shown after this effect.
    queueMicrotask(() => {
      const text = arrivalText(news.shows);
      if (!text) return;
      notify(text, {
        action: { label: t("Show"), run: () => openSection("Podcasts", "New episodes") },
      });
      if (!isAvailable || !untracked(podcastNotices) || focusedWindow()) return;
      for (const show of news.shows) sent.set("podcast:" + show.id, show);
      for (const notice of noticesFor(news.shows, untracked(quietShows))) {
        void Notifications.show(notice).catch(() => {});
      }
    });
  });
  return null;
}
