// Account-scoped podcast details, episode pages, and played changes.
// `ServerListening` plays each public audio address without the session.
// It saves the listener's place during playback, on pause, switch, and stop.
import { AudioPlayer, batch, cleanup, computed, effect, signal, untracked } from "nsh";
import { t } from "../i18n";
import {
  type ApiError,
  describe,
  failure,
  onLibraryChange,
  request,
  type Schema,
  sessionVersion,
} from "./client";
import { readFeed, search } from "./directory";
import type { Playable } from "../library";
import type { Podcast, PodcastEpisode } from "../model";
import {
  advance,
  favorites,
  native,
  paused,
  playing,
  position,
  queue,
  queueIndex,
  rate,
  repeat,
  sleep,
  stop,
  volume,
} from "../store";
import { playbackError, soundStarted, startFailed } from "../starting";
import { saveFavorite, stationRecord } from "./radio";
import { notify } from "../components/Toast";

export type PodcastShow = Schema["Podcast"];
export type EpisodeRecord = Schema["PodcastEpisode"];
// Test answers can omit this count. The UI derives it from total and watched.
export type PodcastDetail = Omit<Schema["PodcastProgressSummary"], "unplayed_count"> & {
  unplayed_count?: number;
};
/** An episode from the server: its public audio address and its show. */
export interface ServerEpisode extends PodcastEpisode {
  audio: string;
  show: string;
  /** The feed's length in seconds; 0 when the feed gives none. */
  seconds: number;
  /** Came after the show was followed, neither started nor heard. An older server does not say. */
  fresh?: boolean;
}
/** Where a listener is in an episode, in seconds, and whether they finished it. */
export interface Place {
  seconds: number;
  finished: boolean;
}

/** Episodes a page of a show reads. */
const episodePage = 30;

const records = signal<PodcastShow[]>([]);
const details = signal<Record<string, { show?: PodcastDetail; error?: ApiError }>>({});
const detailReads = new Map<string, number>();
let detailRead = 0;
const state = signal<{ session: number; loading: boolean; loaded: boolean; error?: ApiError }>({
  session: -1,
  loading: false,
  loaded: false,
});
export const podcastStatus = computed(() => {
  const s = state();
  return s.session === sessionVersion()
    ? s
    : { session: sessionVersion(), loading: false, loaded: false };
});

/** The show as the shared screens show it. Its episodes load by page (`episodesOf`). */
export function showModel(s: PodcastShow): Podcast {
  return {
    id: s.id,
    kind: "podcast",
    title: s.title,
    publisher: s.publisher,
    genres: [],
    summary: s.summary,
    cover: s.image_url ?? "",
    episodes: [],
    language: s.language ?? undefined,
  };
}
export const podcastBrowse = signal<Schema["PodcastBrowse"] | undefined>();
export const serverShows = computed(() => records().map(showModel));
export const subscribedShows = computed(() => {
  const byId = new Map(serverShows().map((show) => [show.id, show]));
  return (podcastBrowse()?.subscriptions ?? []).flatMap((id) => byId.get(id) ?? []);
});
export function podcastShelf(shelf: "continuing" | "latest") {
  const byId = new Map(serverShows().map((show) => [show.id, show]));
  return (podcastBrowse()?.[shelf] ?? []).flatMap(({ podcast_id, episode }) => {
    const show = byId.get(podcast_id);
    return show ? [episodePlayable(show, episodeModel(podcast_id, episode))] : [];
  });
}
export const showRecord = (id: string) => records().find((s) => s.id === id);

// A show that the account does not follow has no ID yet. Its page and player
// use its feed address in its place; the episodes keep the IDs the server gives
// them once the show is saved.
export const previewId = (feed: string) => "feed:" + feed;
export const previewFeed = (id: string) => (id.startsWith("feed:") ? id.slice(5) : undefined);
/** The account's show with this feed, also one it does not follow (reactive). */
export const savedShowId = (feed: string, hint?: string | null) =>
  records().find((s) => s.feed_url === feed || s.id === hint)?.id;

/** Holds the episodes of an unsaved show, so that playing one goes on to the newer ones. */
export function keepPreview(id: string, episodes: ServerEpisode[]) {
  const session = untracked(sessionVersion);
  shelves.update((all) => ({
    ...all,
    [id]: { session, items: episodes, next: null, loading: false, loaded: true },
  }));
}
export const isSubscribed = (id: string) => !!showRecord(id)?.subscribed;
export const showDetail = (id: string) => details()[id];

/** Reads the show summary and the episode selected by the server. */
export async function loadShowDetail(id: string) {
  const session = untracked(sessionVersion);
  const read = ++detailRead;
  detailReads.set(id, read);
  const current = () => session === untracked(sessionVersion) && detailReads.get(id) === read;
  try {
    const show = await request("GET", "/v1/podcasts/{id}", { path: { id } });
    if (current()) details.update((all) => ({ ...all, [id]: { show } }));
  } catch (e) {
    if (!current()) return;
    const error = failure(e);
    if (error.kind === "missing" || error.kind === "forbidden") forgetShow(id);
    details.update((all) => ({ ...all, [id]: { ...all[id], error } }));
  }
}

let showRead = 0;
export async function loadShows(refresh = false) {
  const session = untracked(sessionVersion);
  if (!refresh && untracked(state).session === session && untracked(state).loading) return;
  const read = ++showRead;
  if (untracked(state).session !== session) {
    records.set([]);
    shelves.set({});
    places.set({});
  }
  state.set({ ...untracked(podcastStatus), session, loading: true, error: undefined });
  try {
    // The account limit is 64 shows. Episodes are independent, bounded server previews.
    const page = await request("GET", "/v1/podcasts", {
      query: { limit: 100, offset: 0, browse: true },
    });
    if (session !== untracked(sessionVersion) || read !== showRead) return;
    const view = page.podcasts ?? undefined;
    batch(() => {
      records.set(page.items);
      podcastBrowse.set(view);
      places.update((all) => {
        const next = { ...all };
        for (const { episode } of [...(view?.continuing ?? []), ...(view?.latest ?? [])]) {
          if (!writing.has(episode.id)) {
            next[episode.id] = {
              seconds: (episode.progress?.position_ms ?? 0) / 1000,
              finished: !!episode.progress?.finished,
            };
          }
        }
        return next;
      });
      state.set({ session, loading: false, loaded: true });
    });
  } catch (e) {
    if (session === untracked(sessionVersion) && read === showRead) {
      state.set({ session, loading: false, loaded: untracked(state).loaded, error: failure(e) });
    }
  }
}
export function ensureShows() {
  const s = untracked(podcastStatus);
  if (!s.loaded && !s.loading && !s.error) void loadShows();
}

onLibraryChange(() => {
  showRead++;
  podcastBrowse.set(undefined);
  detailReads.clear();
  batch(() => {
    records.set([]);
    details.set({});
    shelves.set({});
    places.set({});
    state.set({ session: -1, loading: false, loaded: false });
  });
});

const replace = (show: PodcastShow) =>
  records.update((
    list,
  ) => (list.some((s) => s.id === show.id)
    ? list.map((s) => (s.id === show.id ? show : s))
    : [...list, show])
  );

/** Adds a feed (POST /v1/podcasts) as a subscription. The server reads the feed first. */
export async function addShow(feed_url: string) {
  const session = untracked(sessionVersion);
  const show = await request("POST", "/v1/podcasts", {
    body: { feed_url, subscribed: true },
    timeout: 30000,
  });
  if (session === untracked(sessionVersion) && show?.id) {
    replace(show);
    void loadShows(true);
  }
  return show;
}

/** Subscribes or unsubscribes (PUT …/subscription). The page changes at once and returns on failure. */
export async function setSubscribed(id: string, subscribed: boolean) {
  const session = untracked(sessionVersion);
  const old = untracked(records).find((s) => s.id === id);
  if (!old) return;
  replace({ ...old, subscribed });
  try {
    await request("PUT", "/v1/podcasts/{id}/subscription", { path: { id }, body: { subscribed } });
    if (session === untracked(sessionVersion)) void loadShows(true);
  } catch (e) {
    if (session === untracked(sessionVersion)) replace({ ...old, subscribed: old.subscribed });
    throw e;
  }
}

/** Reads the feed again (POST …/refresh) and the newest episodes. */
export async function refreshShow(id: string) {
  const session = untracked(sessionVersion);
  const show = await request("POST", "/v1/podcasts/{id}/refresh", {
    path: { id },
    timeout: 30000,
  });
  if (session !== untracked(sessionVersion)) return;
  if (show?.id) replace(show);
  await Promise.all([loadShowDetail(id), loadEpisodes(id, "reload"), loadShows(true)]);
}

/** Removes a show with its episodes and progress (DELETE /v1/podcasts/{id}). */
export async function removeShow(id: string) {
  const session = untracked(sessionVersion);
  await request("DELETE", "/v1/podcasts/{id}", { path: { id } });
  if (session !== untracked(sessionVersion)) return;
  forgetShow(id);
  void loadShows(true);
}

function forgetShow(id: string) {
  detailReads.delete(id);
  if (untracked(playing)?.podcast?.id === id) stop();
  batch(() => {
    records.update((list) => list.filter((s) => s.id !== id));
    details.update((all) => {
      const next = { ...all };
      delete next[id];
      return next;
    });
    shelves.update((all) => {
      const next = { ...all };
      delete next[id];
      return next;
    });
  });
}

// Episodes ---------------------------------------------------------------------

interface Shelf {
  session: number;
  filter?: string;
  read?: number;
  reloading?: boolean;
  items: ServerEpisode[];
  next: number | null;
  loading: boolean;
  loaded: boolean;
  error?: ApiError;
}
const shelves = signal<Record<string, Shelf>>({});
const empty: Shelf = { session: -1, items: [], next: null, loading: false, loaded: false };
let episodeRead = 0;
/** The pages of a show's episodes read so far, newest first. */
export function episodesOf(show: string): Shelf {
  const shelf = shelves()[show];
  return shelf?.session === sessionVersion() ? shelf : empty;
}

/** Listener progress by episode ID, from the server and from this device's saves. */
const places = signal<Record<string, Place>>({});
const writing = new Map<string, Promise<void>>();

export function episodeModel(show: string, r: EpisodeRecord): ServerEpisode {
  const seconds = r.duration_seconds ?? 0;
  return {
    id: r.id,
    number: 0,
    title: r.title,
    minutes: Math.round(seconds / 60),
    summary: r.summary || undefined,
    aired: r.published_at?.slice(0, 10) || undefined,
    audio: r.audio_url,
    show,
    seconds,
    fresh: r.new,
  };
}

/**
 * Reads episodes by page. A reload replaces the loaded pages together and
 * supersedes any read that began before the change.
 */
export async function loadEpisodes(
  show: string,
  mode: "first" | "more" | "reload" = "first",
  selected?: string,
) {
  const session = untracked(sessionVersion);
  const now = untracked(() => episodesOf(show));
  const filter = selected ?? now.filter ?? "All";
  const changed = filter !== (now.filter ?? "All");
  const more = !changed && mode === "more";
  const reloading = mode === "reload";
  // A show keeps 500 episodes; the server reads offsets up to 500.
  if (
    (now.loading && !reloading && !changed) ||
    (more && (!now.loaded || now.next === null || now.next > 500))
  ) return;
  const read = ++episodeRead;
  const current = () => untracked(() => episodesOf(show).read) === read;
  const set = (shelf: Partial<Shelf>) =>
    shelves.update((all) => ({
      ...all,
      [show]: { ...(all[show]?.session === session ? all[show] : { ...empty, session }), ...shelf },
    }));
  set({
    ...(changed ? { items: [], loaded: false, next: null } : {}),
    filter,
    read,
    reloading,
    loading: true,
    error: undefined,
  });
  try {
    const rows = new Map<string, EpisodeRecord>();
    const queryFilter = filter.toLowerCase().replace(" ", "_");
    if (
      queryFilter !== "all" && queryFilter !== "unplayed" && queryFilter !== "in_progress" &&
      queryFilter !== "played"
    ) throw new Error("Invalid podcast episode filter.");
    let offset = more ? now.next! : 0;
    let next: number | null;
    do {
      const page = await request("GET", "/v1/podcasts/{id}/episodes", {
        path: { id: show },
        query: { limit: episodePage, offset, filter: queryFilter },
      });
      if (!current()) return;
      for (const row of page.items) rows.set(row.id, row);
      next = page.next_offset ?? null;
      if (next === null || next <= offset || next > 500) break;
      offset = next;
    } while (reloading && rows.size < now.items.length);
    const items = Array.from(rows.values(), (row) => episodeModel(show, row));
    batch(() => {
      notePlaces(rows.values());
      const kept = more ? now.items.filter((e) => !rows.has(e.id)) : [];
      set({ items: [...kept, ...items], next, reloading: false, loading: false, loaded: true });
    });
  } catch (e) {
    if (current()) set({ loading: false, error: failure(e) });
  }
}

/** Takes the server's saved places of the rows, except those being written. */
function notePlaces(rows: Iterable<EpisodeRecord>) {
  places.update((all) => {
    const saved = { ...all };
    for (const r of rows) {
      if (writing.has(r.id)) continue;
      saved[r.id] = {
        seconds: (r.progress?.position_ms ?? 0) / 1000,
        finished: !!r.progress?.finished,
      };
    }
    return saved;
  });
}

/** The episodes of one show that hold the words, searched by the server. */
export const showEpisodeSearch = (show: string) =>
  search(
    { q: "", filter: "all" as Schema["EpisodeFilter"] },
    (e: EpisodeRecord) => e.id,
    async (query, offset) => {
      const page = await request("GET", "/v1/podcasts/{id}/episodes", {
        path: { id: show },
        query: { q: query.q.trim(), filter: query.filter, limit: episodePage, offset },
      });
      notePlaces(page.items);
      return {
        items: page.items,
        next: page.next_offset ?? undefined,
        total: page.total ?? undefined,
      };
    },
  );

/** A show that the account does not follow: what its feed says, and its episodes by page. */
export function previewPages(feed: string) {
  const about = signal<Schema["PodcastPreviewFeed"] | undefined>(undefined);
  const episodes = search(
    { q: "" },
    (e: EpisodeRecord) => e.id,
    async (_, offset) => {
      const page = await readFeed(feed, offset);
      about.set(page);
      return { items: page.episodes, next: page.next_offset ?? undefined, total: page.total };
    },
  );
  episodes.ensure();
  return { about, episodes };
}

/** The new or started episodes of every show that the account follows, by page. */
export const allEpisodes = (filter: Schema["EpisodeFilter"]) =>
  search(
    { q: "" },
    (e: Schema["PodcastListedEpisode"]) => e.id,
    async (query, offset) => {
      const page = await request("GET", "/v1/podcasts/episodes", {
        query: {
          filter,
          limit: episodePage,
          offset,
          ...(query.q.trim() ? { q: query.q.trim() } : {}),
        },
      });
      notePlaces(page.items);
      return {
        items: page.items,
        next: page.next_offset ?? undefined,
        total: page.total ?? undefined,
      };
    },
  );

/** An episode of the list of all shows, as the player and the rows take it. */
export function listedPlayable(row: Schema["PodcastListedEpisode"]) {
  const record = untracked(() => showRecord(row.podcast.id));
  const show: Podcast = record ? showModel(record) : {
    id: row.podcast.id,
    kind: "podcast",
    title: row.podcast.title,
    publisher: "",
    genres: [],
    summary: "",
    cover: row.podcast.image_url ?? "",
    episodes: [],
  };
  return episodePlayable(show, episodeModel(row.podcast.id, row));
}

/** An episode as the player and the episode rows take it, as `episodeItem` makes one. */
export function episodePlayable(show: Podcast, e: ServerEpisode): Playable {
  return {
    id: e.id,
    title: e.title,
    subtitle: show.title,
    image: show.cover,
    duration: e.seconds,
    episode: e,
    podcast: show,
  };
}
/** A server episode: one `ServerListening` plays and saves. */
export const isServerEpisode = (p?: Playable): p is Playable & { episode: ServerEpisode } =>
  !!p?.podcast && typeof (p.episode as ServerEpisode | undefined)?.audio === "string";

/** Seconds heard of a server episode: the live position while it plays. */
export function episodeHeard(item: Playable) {
  return playing()?.id === item.id ? position() : (places()[item.id]?.seconds ?? 0);
}
export function episodeFinished(item: Playable) {
  if (playing()?.id === item.id && item.duration > 0 && position() >= item.duration) return true;
  return !!places()[item.id]?.finished;
}
/** The saved place to start an episode from. The store starts one heard to its end from the beginning. */
export const resumeAt = (item: Playable) => untracked(places)[item.id]?.seconds ?? 0;

/** Saves a place (PUT …/progress), one write after another per episode. */
function write(item: Playable & { episode: ServerEpisode }, place: Place): Promise<void> {
  const session = untracked(sessionVersion);
  const id = item.id;
  const before = untracked(places)[id];
  const membershipChanged = !!before?.finished !== place.finished ||
    !!before?.seconds !== !!place.seconds;
  places.update((all) => ({ ...all, [id]: place }));
  // A preview's place stays on this device until the show is saved.
  const feed = previewFeed(item.episode.show);
  const showId = feed ? untracked(() => savedShowId(feed)) : item.episode.show;
  if (!showId) return Promise.resolve();
  const body = {
    position_ms: Math.min(604800000, Math.round(Math.max(0, place.seconds) * 1000)),
    finished: place.finished,
  };
  // A failed save does not hold back the next one.
  const pending: Promise<void> = (writing.get(id) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      if (session !== untracked(sessionVersion)) return;
      await request("PUT", "/v1/podcasts/{id}/episodes/{episode_id}/progress", {
        path: { id: showId, episode_id: id },
        body,
      });
      if (session !== untracked(sessionVersion)) return;
      // A new place alone changes none of the show's counts.
      if (membershipChanged) {
        if (detailReads.has(showId)) void loadShowDetail(showId);
        void loadShows(true);
        const shelf = untracked(() => episodesOf(showId));
        if (shelf.loaded && shelf.filter && shelf.filter !== "All") {
          void loadEpisodes(showId, "reload");
        }
      }
    })
    .finally(() => {
      if (writing.get(id) === pending) writing.delete(id);
    });
  writing.set(id, pending);
  return pending;
}

function includesShow(show: Partial<PodcastDetail>): show is PodcastDetail {
  return show.id !== undefined && show.feed_url !== undefined && show.title !== undefined &&
    show.publisher !== undefined && show.summary !== undefined && show.subscribed !== undefined &&
    show.total_count !== undefined && show.watched_count !== undefined &&
    show.started_count !== undefined && show.watch_state !== undefined;
}

/** Marks the show in one write and reloads the episode pages already read. */
export async function markShowPlayed(id: string, finished: boolean) {
  const session = untracked(sessionVersion);
  const before = detailReads.get(id);
  const { changed, undo, ...show } = await request("PUT", "/v1/podcasts/{id}/played", {
    path: { id },
    query: { return_item: true },
    body: { finished },
  });
  if (session !== untracked(sessionVersion)) return;
  const readDuringWrite = detailReads.get(id) !== before;
  detailReads.set(id, ++detailRead);
  const hasShow = includesShow(show);
  if (hasShow) details.update((all) => ({ ...all, [id]: { show } }));
  await Promise.all([
    loadEpisodes(id, "reload"),
    loadShows(true),
    readDuringWrite || !hasShow ? loadShowDetail(id) : undefined,
  ]);
  if (session === untracked(sessionVersion)) return { changed, undo: undo ?? null };
}

/** Restores the positions the server saved for this bulk change. */
export async function undoShowPlayed(id: string, undo: string) {
  const session = untracked(sessionVersion);
  const result = await request("POST", "/v1/podcasts/{id}/played/undo", {
    path: { id },
    body: { undo },
  });
  if (session !== untracked(sessionVersion)) return;
  await Promise.all([loadShowDetail(id), loadEpisodes(id, "reload"), loadShows(true)]);
  if (session === untracked(sessionVersion)) return result;
}

/** Marks an episode played or unplayed. Either way, the next play starts from the beginning. */
export async function markPlayed(item: Playable, finished: boolean) {
  if (!isServerEpisode(item)) return;
  const old = untracked(places)[item.id];
  try {
    if (untracked(playing)?.id === item.id && !finished && untracked(position) >= item.duration) {
      position.set(0);
    }
    await write(item, { seconds: 0, finished });
  } catch (e) {
    places.update((all) => {
      const next = { ...all };
      if (old) next[item.id] = old;
      else delete next[item.id];
      return next;
    });
    throw e;
  }
}

/**
 * Saves where the listener is unless the server has it already. A played
 * episode stays played until it is marked unplayed. A failure shows near
 * the player.
 */
function keep(item: Playable & { episode: ServerEpisode }, seconds: number, ended = false) {
  const old = untracked(places)[item.id];
  const finished = ended || !!old?.finished || (item.duration > 0 && seconds >= item.duration);
  if (old && old.finished === finished && Math.abs(old.seconds - seconds) < 1) return;
  const session = untracked(sessionVersion);
  write(item, { seconds, finished }).catch((e) => {
    if (session !== untracked(sessionVersion) || failure(e).kind === "unauthorized") return;
    playbackError.set(
      t("Could not save your place in {title}. {describe}", {
        title: item.title,
        describe: describe(e),
      }),
    );
  });
}

/**
 * Plays server episodes and saves their progress while it is mounted
 * beside the server audio engine; it shows nothing. The episode's public
 * address plays in a player of its own. Where no player opens (headless,
 * no output), the playbar's clock keeps time instead. Also saves a heart
 * the playbar gives the playing server station.
 */
export function ServerListening() {
  // The playing episode, where it is, where it was saved, and whether it played to its end.
  let last: {
    item: Playable & { episode: ServerEpisode };
    seconds: number;
    saved: number;
    done: boolean;
  } | undefined;
  effect(() => {
    const p = playing();
    untracked(() => {
      if (last && last.item.id !== p?.id) keep(last.item, last.seconds, last.done);
      last = isServerEpisode(p)
        ? { item: p, seconds: position(), saved: position(), done: false }
        : undefined;
    });
  });
  effect(() => {
    const seconds = position();
    untracked(() => {
      if (!last || playing()?.id !== last.item.id) return;
      last.seconds = seconds;
      // Every 20 seconds of listening, or a seek of as much.
      if (!paused() && Math.abs(seconds - last.saved) >= 20) {
        last.saved = seconds;
        keep(last.item, seconds);
      }
    });
  });
  effect(() => {
    if (!paused()) return;
    untracked(() => {
      if (!last || playing()?.id !== last.item.id) return;
      last.saved = last.seconds;
      keep(last.item, last.seconds, last.done);
    });
  });
  cleanup(() => {
    if (last) keep(last.item, last.seconds, last.done);
  });

  // The playbar's heart for a playing server station.
  effect(() => {
    const liked = favorites();
    const station = untracked(playing)?.station;
    const record = station && stationRecord(station.id);
    if (!record || liked.includes(record.id) === record.favorite) return;
    const on = liked.includes(record.id);
    void saveFavorite(record.id, on).catch((e) =>
      playbackError.set(t("Could not save the favorite. {describe}", { describe: describe(e) }))
    );
  });

  // One player per episode start. It owns the position once it loaded.
  let player: AudioPlayer | undefined;
  let owner = "";
  /** The position the player last reported or was sent to. */
  let heard = 0;
  effect(() => {
    const p = playing();
    if (!isServerEpisode(p)) return;
    let made: AudioPlayer;
    try {
      made = new AudioPlayer(p.episode.audio, {
        volume: untracked(volume) ** 3,
        rate: clampSpokenRate(untracked(rate)),
      });
    } catch {
      queueMicrotask(soundStarted);
      return;
    }
    player = made;
    const mine = () => player === made && untracked(playing) === p;
    const own = (length: number) => {
      if (owner === p.id) return;
      owner = p.id;
      native.set({
        id: p.id,
        length: Number.isFinite(length) && length > 0 ? length : p.duration,
        seek: (seconds) => {
          heard = seconds;
          made.seek(seconds);
        },
      });
    };
    made.on("load", (e) => {
      if (!mine()) return;
      heard = untracked(position);
      if (heard > 0) made.seek(heard);
      own(e.duration);
    });
    made.on("progress", (e) => {
      if (!mine()) return;
      own(e.duration);
      soundStarted();
      heard = e.currentTime;
      position.set(e.currentTime);
    });
    made.on("end", () => {
      if (!mine()) return;
      const end = Math.max(untracked(position), p.duration);
      if (last?.item === p) last = { ...last, seconds: end, saved: end, done: true };
      keep(p, end, true);
      if (sleep()?.kind === "track") {
        batch(() => {
          sleep.set(null);
          paused.set(true);
        });
      } else if (queue()[queueIndex() + 1] || (repeat() === "all" && queue().length > 1)) {
        advance(1);
      } else paused.set(true);
    });
    made.on("error", (e) => {
      if (!mine()) return;
      paused.set(true);
      const message = e.message || t("The episode's audio is unavailable.");
      if (!startFailed(message)) {
        playbackError.set(t("Could not play {title}. {message}", { title: p.title, message }));
      }
    });
    heard = untracked(position);
    if (heard > 0) made.seek(heard);
    if (!untracked(paused)) made.play().catch(() => {});
    return () => {
      if (player === made) player = undefined;
      if (owner === p.id) owner = "";
      if (untracked(native)?.id === p.id) native.set(null);
      made.dispose();
    };
  });
  effect(() => {
    const stopped = paused();
    if (!player) return;
    if (stopped) player.pause();
    else player.play().catch(() => {});
  });
  // A start or seek that moved the place: the player follows.
  effect(() => {
    const seconds = position();
    if (player && owner && Math.abs(seconds - heard) > 2) {
      heard = seconds;
      player.seek(seconds);
    }
  });
  effect(() => {
    const level = volume() ** 3;
    if (player) player.volume = level;
  });
  effect(() => {
    const r = clampSpokenRate(rate());
    if (player) player.rate = r;
  });
  return null;
}
const MAX_RATE = 2;
/** The players' range of speeds (native audio and AudioPlayer both cap at 2×). */
const speed = (r: number) => Math.min(MAX_RATE, Math.max(0.5, r));
function clampSpokenRate(requested: number) {
  if (requested > MAX_RATE) {
    queueMicrotask(() => {
      if (rate() > MAX_RATE) {
        rate.set(MAX_RATE);
        notify(t("Playback speed is capped at 2.0× on this player."));
      }
    });
  }
  return speed(requested);
}
