/** Synchronize only changes made in this session. A section is never written
 * before its first server read, and a conflict is never silently overwritten.
 * One loop follows the account's change feed; lists, playlists, Loved songs
 * and the queue change only through operations (api/profile.ts). */
import { batch, computed, effect, lifecycle, signal, untracked, wakeCount } from "nsh";
import { describe, failure, fixtures, sessionVersion, signedIn } from "./client";
import { keepEvents, onRevision } from "./events";
import {
  accountProfile,
  profile,
  profileScope,
  readChanges,
  readSection,
  type OwnedSection,
  type OwnedSectionStore,
  type ProfileEntries,
  type ProfileSection,
  type ProfileSnapshot,
} from "./profile";
import {
  audioBookmarks,
  bookmarks,
  continueQueue,
  lovedSection,
  playbackError,
  playlistSection,
  queue,
  queueIndex,
  queueSection,
  reactions,
  resumeServerQueue,
  saved,
  serverQueue,
  repeat,
  selectingAudio,
  shuffled,
  trackId,
  subscriptions,
} from "../store";
import { listsSection } from "./lists";
import { refresh as refreshHome } from "./catalog";

export { rereadProfile } from "./profile";

type Values = Record<string, unknown>;
const snapshot = (values: Values) => JSON.stringify(values);
const changes = (base: Values, values: Values) => ({
  set: Object.fromEntries(Object.entries(values).filter(([k, v]) => JSON.stringify(base[k]) !== JSON.stringify(v))),
  remove: Object.keys(base).filter((k) => !(k in values)),
});
const applyChanges = (base: Values, delta: ReturnType<typeof changes>) => {
  const result = { ...base, ...delta.set };
  for (const k of delta.remove) delete result[k];
  return result;
};
const dirty = (delta: ReturnType<typeof changes>) => !!(Object.keys(delta.set).length || delta.remove.length);

export function syncSection<K extends ProfileSection>(
  key: K,
  read: () => ProfileEntries<K>,
  apply: (v: ProfileEntries<K>) => void,
) {
  const preferences = key === "preferences";
  const sync = preferences ? accountProfile : profile;
  // Preferences belong to the account. Media entries depend on its grants.
  const owner = preferences ? sessionVersion : profileScope;
  const current = signal<{ refresh: () => void; edited: (value: Values) => void; known: () => string | undefined } | null>(
    null,
  );
  effect(() => {
    const version = owner();
    if (!signedIn()) return;
    let active = true;
    const valid = () => active && version === untracked(() => owner());
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let revision: string | undefined;
    let base: Values;
    let rejected: string | undefined;
    let acknowledgedHomeRows: string | undefined;

    // Apply the server's normalized values and keep edits made while the
    // request was running. Only a successful read or write moves the base.
    function accept(result: ProfileSnapshot<K>, before: Values) {
      const newHomeRows = preferences ? JSON.stringify((result.entries as Values).homeRows) : undefined;
      const homeChanged = preferences && revision !== undefined && newHomeRows !== acknowledgedHomeRows;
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
      if (dirty(changes(base, value))) timer = setTimeout(save, preferences ? 150 : 20);
    }

    async function refresh() {
      if (!valid() || busy || timer !== undefined) return;
      busy = true;
      try {
        const result = await sync.read(key);
        // Skip unchanged polls. A write still needs its acknowledgement
        // applied when the server normalized it to the previous revision.
        if (valid() && result.revision !== revision) accept(result, base);
      } catch (e) {
        if (valid() && revision === undefined && ![401, 404, 0].includes(failure(e).status))
          playbackError.set("Could not load your profile. " + describe(e));
      } finally {
        busy = false;
        if (valid()) edited(untracked(read));
      }
    }

    async function save() {
      timer = undefined;
      if (!valid() || busy) return;
      busy = true;
      try {
        for (let attempt = 0; ; attempt++) {
          const value = untracked(read);
          const delta = changes(base, value);
          if (!dirty(delta)) return;
          try {
            const result = await sync.change(key, {
              revision,
              set: delta.set as ProfileEntries<K>,
              remove: delta.remove,
            });
            if (valid()) accept(result, value);
            return;
          } catch (e) {
            if (!valid()) return;
            if (!preferences || attempt > 0 || failure(e).status !== 409) throw e;
            // Another device saved first. Rebase local keys on its revision
            // and retry once. A second conflict must not start a write loop.
            const latest = await sync.read(key);
            if (!valid()) return;
            accept(latest, base);
          }
        }
      } catch (e) {
        if (!valid()) return;
        rejected = snapshot(untracked(read));
        playbackError.set(
          preferences
            ? "Could not save your settings. Change a setting to retry."
            : "Could not save your profile. " + describe(e),
        );
        if (!preferences) {
          // A whole playlist or queue cannot be merged as individual settings.
          try {
            const latest = await sync.read(key);
            if (valid()) accept(latest, untracked(read));
          } catch {
            // Leave local values intact until reconnect.
          }
        }
      } finally {
        busy = false;
        if (valid()) edited(untracked(read));
      }
    }

    // The session reset clears offline values in the same tick.
    queueMicrotask(() => {
      if (!valid()) return;
      base = untracked(read);
      current.set({ refresh, edited, known: () => revision });
      void refresh();
    });
    return () => {
      active = false;
      clearTimeout(timer);
      current.set(null);
    };
  });

  effect(() => current()?.edited(read()));
  // The change feed reads the section again when another device changes it.
  legacy.set(key, (changed, force) => {
    const session = untracked(current);
    if (session && (force || session.known() !== changed)) session.refresh();
  });
}

// The account's change feed (GET /v1/profile/changes). It checks every five
// seconds while the app shows, at once on returning to the foreground or
// waking, and less often after failures, at a different pace on each device.
// The first answer holds every section; later ones hold those that changed.
const owned: Record<OwnedSection, OwnedSectionStore<any>> = {
  lists: listsSection,
  playlists: playlistSection,
  loved: lovedSection,
  queue: queueSection,
};
const legacy = new Map<string, (revision: string, force: boolean) => void>();
type FeedState = {
  scope: ReturnType<typeof profileScope>;
  cursor?: string;
  read: boolean;
  failures: number;
  /** When the last check started, to space checks on focus and wake. */
  last: number;
  running?: Promise<void>;
};
export const feedInterval = 5000;
const settle = 2000;

async function pull(feed: FeedState) {
  const valid = () => feed.scope === untracked(profileScope);
  feed.last = Date.now();
  const since = feed.cursor;
  const changes = await readChanges(since);
  if (!valid()) return;
  for (const [name, page] of Object.entries(changes.sections)) {
    const store = owned[name as OwnedSection];
    if (store) {
      // A section this device already shows at that revision, after its own
      // edit, needs no second read. A full read takes every section again.
      if (since && store.latest()?.revision === page.revision) continue;
      // A section is replaced only after all its pages have arrived.
      const state = await readSection(store.section, page);
      if (!valid()) return;
      store.adopt(state);
    }
    // The other sections read themselves on start. Later changes, and a full
    // read after a stale cursor, read them again.
    else if (feed.read) legacy.get(name)?.(page.revision, !since);
  }
  feed.cursor = changes.cursor;
  feed.read = true;
}

/** Reads every section again, whatever revision this device holds. */
function readAll(feed: FeedState) {
  feed.cursor = undefined;
  for (const store of Object.values(owned)) store.forget();
}

function followChanges() {
  keepEvents();
  // Focus moves between windows often; only leaving for the background, and
  // coming back, changes the checks.
  const foreground = computed(() => lifecycle() !== "background");
  let latest: FeedState | undefined;
  effect(() => {
    const scope = profileScope();
    if (!signedIn() || fixtures()) return;
    if (!foreground()) return;
    wakeCount();
    // The catalog clears the music profile on grant changes. Start a full
    // read in the new scope without waiting for the old poll to finish.
    if (latest?.scope !== scope)
      latest = { scope, read: latest?.scope.session === scope.session && latest.read, failures: 0, last: 0 };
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
      let delay = feedInterval;
      const turn = (feed.running ?? Promise.resolve()).then(() => (valid() ? pull(feed) : undefined));
      feed.running = turn.catch(() => undefined);
      try {
        await turn;
        feed.failures = 0;
      } catch (e) {
        if (!valid() || failure(e).status === 401) return;
        if (failure(e).status === 410) {
          // The cursor expired or the scope changed: discard what this
          // device holds and read every section again.
          readAll(feed);
          delay = 0;
        } else {
          feed.failures = Math.min(feed.failures + 1, 6);
          delay = Math.min(60_000, feedInterval * 2 ** feed.failures) * (0.75 + Math.random() * 0.5);
        }
      }
      checking = false;
      if (valid()) timer = setTimeout(check, pending && !feed.failures ? Math.min(delay, 250) : delay);
    }
    // Returning or waking checks at once, unless a check just ran.
    const wait = settle - (Date.now() - feed.last);
    if (wait > 0) timer = setTimeout(check, wait);
    else void check();
    return () => {
      unsubscribe();
      active = false;
      clearTimeout(timer);
    };
  });
}

const flags = (ids: string[]): Record<string, true> => Object.fromEntries(ids.map((id) => [id, true]));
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
  // A music queue continues with the server's next page as it nears its end.
  let requestedPage = "";
  effect(() => {
    const items = queue();
    const index = queueIndex();
    const saved = serverQueue();
    const current = items[index];
    if (!signedIn() || selectingAudio() || !saved || !current?.serverAudio || saved.items[saved.index] !== trackId(current)) return;
    if (current.serverAudio.kind === "track") shuffled.set(!!saved.shuffled);
    if (repeat() === "one" || !saved.has_more_songs || saved.items.length - saved.index > 6) return;
    const revision = queueSection.revision();
    const version = sessionVersion();
    // Let queue selection finish before requesting the next server page.
    queueMicrotask(() => {
      const key = version + "/" + revision;
      if (requestedPage !== key && version === untracked(sessionVersion) && items === untracked(queue)
          && saved === untracked(serverQueue) && index === untracked(queueIndex) && !queueSection.busy()
          && !untracked(selectingAudio) && untracked(repeat) !== "one") {
        requestedPage = key;
        continueQueue(revision, trackId(current));
      }
    });
  });
}
