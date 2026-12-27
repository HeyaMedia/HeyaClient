/** Synchronize only changes made in this session. A section is never written
 * before its first server read, and a conflict is never silently overwritten.
 * One loop follows the account's change feed; lists, playlists, Loved songs
 * and the queue change only through operations (api/profile.ts). */
import { batch, computed, effect, lifecycle, signal, untracked, wakeCount } from "nsh";
import { later, t } from "../i18n";
import { describe, failure, passes, sessionVersion, signedIn } from "./client";
import { eventStreamLive, keepEvents, onRevision, profileEventsLive } from "./events";
import { remotePlayer } from "./players";
import {
  accountProfile,
  newer,
  type OwnedSection,
  type OwnedSectionStore,
  profile,
  type ProfileEntries,
  profileScope,
  type ProfileSection,
  type ProfileSnapshot,
  readChanges,
  readSection,
  type SectionPage,
} from "./profile";
import {
  continueQueue,
  fillingQueue,
  lovedAlbumsSection,
  lovedArtistsSection,
  lovedSection,
  parked,
  parkServerQueue,
  paused,
  playbackError,
  playing,
  position,
  queue,
  queueIndex,
  queueSection,
  reactions,
  repeat,
  resumeServerQueue,
  saved,
  selectingAudio,
  serverQueue,
  shuffled,
  startParked,
  stop,
  subscriptions,
  trackId,
  unlearnedSection,
} from "../store";
import { audioBookmarks, bookmarks } from "../reading";
import { playlistSection } from "./playlists";
import { listsSection } from "./lists";
import { refresh as refreshHome } from "./catalog";
import { activeAudio } from "./music";
import { keepSongPlace } from "./songPlace";

export { rereadProfile } from "./profile";

type Values = Record<string, unknown>;
const snapshot = (values: Values) => JSON.stringify(values);
const changes = (base: Values, values: Values) => ({
  set: Object.fromEntries(
    Object.entries(values).filter(([k, v]) => JSON.stringify(base[k]) !== JSON.stringify(v)),
  ),
  remove: Object.keys(base).filter((k) => !(k in values)),
});
const applyChanges = (base: Values, delta: ReturnType<typeof changes>) => {
  const result = { ...base, ...delta.set };
  for (const k of delta.remove) delete result[k];
  return result;
};
/** How long saving may fail, as while the server restarts, before the listener hears of it. */
const patience = 60_000;
/** How long a section waits for the first answer of the feed. */
const feedLate = 4000;
const unsaved = {
  settings: later("Could not save your settings yet. Heya keeps trying."),
  profile: later("Could not save your profile yet. Heya keeps trying."),
};
const dirty = (delta: ReturnType<typeof changes>) =>
  !!(Object.keys(delta.set).length || delta.remove.length);

export function syncSection<K extends ProfileSection>(
  key: K,
  read: () => ProfileEntries<K>,
  apply: (v: ProfileEntries<K>) => void,
) {
  const preferences = key === "preferences";
  const sync = preferences ? accountProfile : profile;
  // Preferences belong to the account. Media entries depend on its grants.
  const owner = preferences ? sessionVersion : profileScope;
  const current = signal<
    { refresh: (first?: SectionPage) => Promise<void>; edited: (value: Values) => void } | null
  >(
    null,
  );
  effect(() => {
    const version = owner();
    if (!signedIn()) return;
    let active = true;
    const valid = () => active && version === untracked(() => owner());
    let timer: ReturnType<typeof setTimeout> | undefined;
    let late: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let pendingPage: SectionPage | undefined;
    let revision: string | undefined;
    let base: Values;
    let rejected: string | undefined;
    let acknowledgedHomeRows: string | undefined;
    /** Failures in a row that can pass, and when the first came. */
    let failures = 0;
    let since = 0;
    /** Values that the server refuses, by setting. They stay here and hold nothing else back. */
    const refused = new Map<string, string | undefined>();
    /** After a refusal each setting goes by itself, to find the one that is refused. */
    let single = false;
    const unsent = (value: Values) => {
      const delta = changes(base, value);
      const fresh = (k: string) => !refused.has(k) || refused.get(k) !== JSON.stringify(value[k]);
      return {
        set: Object.fromEntries(Object.entries(delta.set).filter(([k]) => fresh(k))),
        remove: delta.remove.filter(fresh),
      };
    };
    const first = (delta: ReturnType<typeof changes>) => {
      const [entry] = Object.entries(delta.set);
      return entry
        ? { set: Object.fromEntries([entry]), remove: [] }
        : { set: {}, remove: delta.remove.slice(0, 1) };
    };

    // Apply the server's normalized values and keep edits made while the
    // request was running. Only a successful read or write moves the base.
    function accept(result: ProfileSnapshot<K>, before: Values) {
      const newHomeRows = preferences
        ? JSON.stringify([
          (result.entries as Values).homeRows,
          (result.entries as Values).homeBanner,
        ])
        : undefined;
      const homeChanged = preferences && revision !== undefined &&
        newHomeRows !== acknowledgedHomeRows;
      acknowledgedHomeRows = newHomeRows;
      const displayed = untracked(read);
      const keepRejected = rejected !== undefined && rejected === snapshot(displayed);
      const local = changes(before, displayed);
      batch(() => {
        apply(result.entries);
        base = untracked(read);
        if (dirty(local)) apply(applyChanges(base, local) as ProfileEntries<K>);
      });
      if (keepRejected) rejected = snapshot(untracked(read));
      revision = result.revision;
      if (homeChanged) void refreshHome();
    }

    function edited(value: Values) {
      if (!valid() || busy || revision === undefined) return;
      if (rejected !== undefined && rejected === snapshot(value)) return;
      rejected = undefined;
      clearTimeout(timer);
      timer = undefined;
      const wait = failures ? Math.min(30_000, 1000 * 2 ** (failures - 1)) : preferences ? 150 : 20;
      if (dirty(unsent(value))) timer = setTimeout(save, wait);
    }

    const needsPage = (page: SectionPage) =>
      revision === undefined || newer(page.revision, revision);

    function settled() {
      busy = false;
      if (!valid()) return;
      const first = pendingPage;
      pendingPage = undefined;
      if (first && needsPage(first)) void refresh(first);
      else edited(untracked(read));
    }

    async function refresh(first?: SectionPage) {
      if (!valid() || (first && !needsPage(first))) return;
      if (busy || timer !== undefined) {
        if (first && (!pendingPage || newer(first.revision, pendingPage.revision))) {
          pendingPage = first;
        }
        return;
      }
      busy = true;
      try {
        const result = await sync.read(key, first);
        if (valid() && result.revision !== revision) accept(result, base);
      } catch (e) {
        if (valid() && revision === undefined && ![401, 404, 0].includes(failure(e).status)) {
          playbackError.set(
            t("Could not load your profile. {describe}", { describe: describe(e) }),
          );
        }
      } finally {
        settled();
      }
    }

    async function save() {
      timer = undefined;
      if (!valid() || busy) return;
      busy = true;
      try {
        for (let attempt = 0;; attempt++) {
          const value = untracked(read);
          const all = unsent(value);
          if (!dirty(all)) return;
          const delta = single ? first(all) : all;
          try {
            const result = await sync.change(key, {
              revision,
              set: delta.set as ProfileEntries<K>,
              remove: delta.remove,
            });
            if (!valid()) return;
            accept(result, applyChanges(base, delta));
            failures = 0;
            if (single) single = dirty(unsent(untracked(read)));
            const notice = preferences ? unsaved.settings : unsaved.profile;
            if (untracked(playbackError) === notice) playbackError.set("");
            return;
          } catch (e) {
            if (!valid()) return;
            if (passes(e) || (preferences && failure(e).status >= 500)) {
              failures += 1;
              if (failures === 1) since = Date.now();
              else if (Date.now() - since >= patience) {
                playbackError.set(preferences ? unsaved.settings : unsaved.profile);
              }
              return;
            }
            if (preferences && failure(e).kind === "invalid") {
              failures = 0;
              const keys = [...Object.keys(delta.set), ...delta.remove];
              single = true;
              if (keys.length > 1) return;
              refused.set(keys[0], JSON.stringify((value as Values)[keys[0]]));
              playbackError.set(
                t("The server does not take one of your settings. The others are saved."),
              );
              return;
            }
            const changed = failure(e).status === 409;
            if (changed || !preferences) {
              const latest = await sync.read(key).catch(() => undefined);
              if (!valid()) return;
              if (latest) {
                // The revision covers the whole account, so a queue change can refuse
                // a bookmark. Send an edit again unless its own entries changed too.
                const entries = latest.entries as Values;
                const apart = !preferences && changed && attempt < 3 &&
                  [...Object.keys(delta.set), ...delta.remove].every((k) =>
                    JSON.stringify(entries[k]) === JSON.stringify(base[k])
                  );
                accept(latest, preferences || apart ? base : value);
                // Rebase changed settings once.
                if (apart || (preferences && changed && attempt === 0)) continue;
              }
            }
            throw e;
          }
        }
      } catch (e) {
        if (!valid()) return;
        rejected = snapshot(untracked(read));
        playbackError.set(
          preferences
            ? t("Could not save your settings. Change a setting to retry.")
            : t("Could not save your profile. {describe}", { describe: describe(e) }),
        );
      } finally {
        settled();
      }
    }

    // The session reset clears offline values in the same tick.
    queueMicrotask(() => {
      if (!valid()) return;
      base = untracked(read);
      current.set({ refresh, edited });
      // The settings decide how the app looks, so they come first. The rest comes
      // with the feed's first answer, and is read here only when that fails.
      if (preferences) void refresh();
      else late = setTimeout(() => revision === undefined && void refresh(), feedLate);
    });
    return () => {
      active = false;
      clearTimeout(late);
      clearTimeout(timer);
      current.set(null);
    };
  });

  effect(() => current()?.edited(read()));
  patchSections.set(key, (page) => untracked(current)?.refresh(page));
}

// Read current account state after a profile event, on foreground or wake,
// and every five seconds while visible. Failures back off between reads.
const owned: Record<OwnedSection, OwnedSectionStore<any>> = {
  lists: listsSection,
  playlists: playlistSection,
  loved: lovedSection,
  loved_albums: lovedAlbumsSection,
  loved_artists: lovedArtistsSection,
  unlearned: unlearnedSection,
  queue: queueSection,
};
const patchSections = new Map<string, (page: SectionPage) => Promise<void> | undefined>();
type FeedState = {
  scope: ReturnType<typeof profileScope>;
  failures: number;
  /** When the last check started, to space checks on focus and wake. */
  last: number;
  running?: Promise<void>;
  /** The last answer that was taken over whole, and when everything was last read. */
  cursor?: string;
  whole: number;
};
const feedInterval = 5000;
/** While the event stream is open it tells of each change, so a check only catches what it missed. */
const quietInterval = 15_000;
/** The same while the stream tells of every part of the profile. */
const toldInterval = 600_000;
const settle = 2000;
/** A page that came during an edit can be passed over, so now and then everything is read. */
const wholeInterval = 120_000;

async function pull(feed: FeedState) {
  const valid = () => feed.scope === untracked(profileScope);
  feed.last = Date.now();
  const since =
    feed.last - feed.whole < (untracked(profileEventsLive) ? toldInterval : wholeInterval)
      ? feed.cursor
      : undefined;
  // Until this answer is taken over, the next check asks for everything.
  feed.cursor = undefined;
  const { sections, cursor } = await readChanges(since);
  if (!valid()) return;
  if (!since) feed.whole = feed.last;
  const results = await Promise.allSettled(
    Object.entries(sections).map(async ([name, page]) => {
      if (!Object.hasOwn(owned, name)) return patchSections.get(name)?.(page);
      const store = owned[name as OwnedSection];
      const latest = store.latest();
      if (latest && !newer(page.revision, latest.revision)) return;
      const state = await readSection(store.section, page);
      if (valid()) store.adopt(state);
    }),
  );
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
  feed.cursor = cursor;
}

function followChanges() {
  keepEvents();
  // Focus moves between windows often; only leaving for the background, and
  // coming back, changes the checks.
  const foreground = computed(() => lifecycle() !== "background");
  let latest: FeedState | undefined;
  effect(() => {
    const scope = profileScope();
    if (!signedIn()) return;
    if (!foreground()) return;
    wakeCount();
    // The catalog clears the music profile on grant changes. Start a full
    // read in the new scope without waiting for the old poll to finish.
    if (latest?.scope !== scope) {
      latest = {
        scope,
        failures: 0,
        last: 0,
        whole: 0,
      };
    }
    const feed = latest;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const valid = () => active && scope === untracked(profileScope);
    let checking = false;
    let pending = false;
    const unsubscribe = onRevision(({ profile }) => {
      if (!profile || !valid() || feed.failures > 0) return;
      if (checking) {
        pending = true;
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(check, 250);
    });
    async function check() {
      timer = undefined;
      if (!valid() || checking) return;
      checking = true;
      pending = false;
      let delay = untracked(profileEventsLive)
        ? toldInterval
        : untracked(eventStreamLive)
        ? quietInterval
        : feedInterval;
      const turn = (feed.running ?? Promise.resolve()).then(
        () => (valid() ? pull(feed) : undefined),
      );
      feed.running = turn.catch(() => undefined);
      try {
        await turn;
        feed.failures = 0;
      } catch (e) {
        if (!valid() || failure(e).status === 401) return;
        feed.failures = Math.min(feed.failures + 1, 6);
        delay = Math.min(60_000, feedInterval * 2 ** feed.failures) *
          (0.75 + Math.random() * 0.5);
      }
      checking = false;
      if (valid()) {
        timer = setTimeout(check, pending && !feed.failures ? Math.min(delay, 250) : delay);
      }
    }
    // Returning or waking checks at once, unless a check just ran.
    const wait = settle - (Date.now() - feed.last);
    if (wait > 0) timer = setTimeout(check, wait);
    else void check();
    // Without the stream, the next check comes soon again. A new stream checks by itself.
    effect(() => {
      if (eventStreamLive() || timer === undefined || feed.failures) return;
      clearTimeout(timer);
      timer = setTimeout(check, feedInterval);
    });
    return () => {
      unsubscribe();
      active = false;
      clearTimeout(timer);
    };
  });
}

const flags = (ids: string[]): Record<string, true> =>
  Object.fromEntries(ids.map((id) => [id, true]));
export const hasQueue = () => !!serverQueue()?.items.length;
export async function resumeQueue() {
  const version = untracked(sessionVersion);
  try {
    await resumeServerQueue();
  } catch (e) {
    if (version === untracked(sessionVersion)) playbackError.set(describe(e));
  }
}

export function keepProfile() {
  syncSection(
    "saved",
    () => flags(saved()),
    (v) => saved.set(Object.keys(v)),
  );
  syncSection("reactions", reactions, (v) => reactions.set(v));
  syncSection(
    "subscriptions",
    () => flags(subscriptions()),
    (v) => subscriptions.set(Object.keys(v)),
  );
  syncSection(
    "book_bookmarks",
    () => Object.fromEntries(Object.entries(bookmarks()).filter(([, v]) => v.length)),
    (v) => bookmarks.set(v),
  );
  syncSection(
    "audio_bookmarks",
    () => Object.fromEntries(audioBookmarks().map(({ id, ...entry }) => [id, entry])),
    (v) => audioBookmarks.set(Object.entries(v).map(([id, a]) => ({ ...a, id }))),
  );
  followChanges();
  effect(() => {
    const saved = serverQueue();
    const item = playing();
    const audio = activeAudio();
    // While a song opens, its position is not known yet.
    if (!signedIn() || parked() || !saved || !item || audio?.item.kind !== "track") return;
    const song = trackId(item);
    if (audio.item.id !== song || saved.items[saved.index] !== song) return;
    keepSongPlace({ song, index: saved.index, seconds: position(), playing: !paused() });
  });
  // The saved queue waits in the player, paused, unless another device has something open.
  let offered = -1;
  effect(() => {
    const version = sessionVersion();
    const saved = signedIn() ? serverQueue() : undefined;
    const elsewhere = !!remotePlayer();
    const item = playing();
    const waiting = parked();
    const resumed = !!waiting && !paused();
    queueMicrotask(() => {
      if (version !== untracked(sessionVersion) || waiting !== untracked(parked)) return;
      if (waiting) {
        if (item !== waiting) parked.set(null);
        else if (resumed) startParked();
        else if (elsewhere || !saved) {
          offered = -1;
          stop();
        }
      } else if (item) offered = version;
      else if (saved && !elsewhere && offered !== version) {
        offered = version;
        // After a failed read, Play in the bar reads the queue again.
        void parkServerQueue().catch(() => {});
      }
    });
  });
  // A music queue continues with the server's next page as it nears its end.
  let requestedPage = "";
  effect(() => {
    const items = queue();
    const index = queueIndex();
    const saved = serverQueue();
    const current = items[index];
    if (!signedIn() || !current?.serverAudio) {
      requestedPage = "";
      return;
    }
    if (selectingAudio() || !saved || saved.items[saved.index] !== trackId(current)) return;
    const mixed = !!saved.shuffled;
    if (current.serverAudio.kind === "track" && untracked(shuffled) !== mixed) shuffled.set(mixed);
    if (parked()) return;
    if (!saved.has_more_songs || (repeat() === "one" && !fillingQueue())) return;
    if (!fillingQueue() && saved.items.length - saved.index > 6) return;
    const revision = queueSection.revision();
    const version = sessionVersion();
    // Let queue selection finish before requesting the next server page.
    queueMicrotask(() => {
      const key = version + "/" + revision;
      if (
        requestedPage !== key && version === untracked(sessionVersion) &&
        items === untracked(queue) &&
        saved === untracked(serverQueue) && index === untracked(queueIndex) &&
        !queueSection.busy() &&
        !untracked(selectingAudio) && (untracked(repeat) !== "one" || untracked(fillingQueue))
      ) {
        requestedPage = key;
        continueQueue(revision, trackId(current));
      }
    });
  });
}
