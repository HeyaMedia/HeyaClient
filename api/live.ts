// A server read that a visible panel keeps current. Call `live` while a
// panel renders: it loads at once, polls while the panel is mounted and the
// app is in front, and stops when the panel goes away. A failed refresh keeps
// the last good data unless the record is gone or access was denied.
import { type Accessor, cleanup, computed, effect, lifecycle, signal, untracked } from "nsh";
import { type ApiError, failure, onLibraryChange, readingOf, sessionVersion } from "./client";
import { adminActivity, eventStreamLive, look, onRevision, onWritten, sendsLooks } from "./events";

export interface Live<T> {
  data: Accessor<T | undefined>;
  error: Accessor<ApiError | undefined>;
  /** True until the first answer, good or bad. */
  loading: Accessor<boolean>;
  /** When the data last loaded, in milliseconds since the epoch. */
  at: Accessor<number>;
  /** Loads now and restarts the polling interval. */
  refresh: () => Promise<void>;
  /** Replaces the data, as after a change the panel made itself. */
  set: (value: T) => void;
}

interface Kept {
  value: unknown;
  at: number;
  version: number;
}
/** The last answer of each polled read, by its function or its name. */
let kept = new WeakMap<() => unknown, Kept>();
const named = new Map<string, Kept>();
/** Forgets the last answers, as when the account may no longer see all of them. */
export function forgetAnswers() {
  kept = new WeakMap();
  named.clear();
}

/** How often a read without a timer asks while the connection that tells of news is closed. */
const CLOSED = 30_000;
/**
 * For what changes only when somebody changes it. The page reads it when it opens, after its own
 * changes, and once when the connection is back. It has no timer while the connection is open.
 */
export const onNews = () => Infinity;
/** For counts that only the server's work moves: `ms` while something runs, `onNews` otherwise. */
export const whileWork = (ms: number) => () => adminActivity().length ? ms : Infinity;

/** What the server can send while a page shows it. Figures are read when their page opens. */
const lookable =
  /^\/v1\/admin\/(?:work|queues|jobs|runs|scans|libraries(?:\/[^/?]+\/(?:missing(?:\/held)?|unread))?|playback|sessions|conversions|video-cache|hardware|overview|previews|markers|library-cards|sonic|music-analysis|logs(?:\/summary)?)(?:\?|$)/;
export const canBeSent = (path: string) => lookable.test(path);
/** Whether a write to `of` can change the answer of `path`. */
function touches(of: string, path: string) {
  const own = path.split("?")[0];
  const written = of.split("?")[0];
  return own === written || own.startsWith(written + "/") || written.startsWith(own + "/");
}

/**
 * `every` returns the interval in milliseconds, or 0 to load only on
 * `refresh`. It is read after each load, so it can follow the data. News from
 * the server shortens the wait by half at most.
 *
 * A polled read shows its last answer while it loads again, so a page that
 * opens a second time does not start empty. Reads without an interval can fill
 * a form, which must start from fresh data.
 *
 * A `load` written in place is a new function each time. Give it a `name` that
 * says what it reads, with the filter or ID it uses.
 */
export function live<T>(
  load: () => Promise<T>,
  every: () => number = () => 0,
  name?: () => string,
): Live<T> {
  const data = signal<T | undefined>(undefined);
  const error = signal<ApiError | undefined>(undefined);
  const loading = signal(true);
  const at = signal(0);
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let serial = 0;
  let busy = false;
  let pending = false;
  /** The addresses of the last read, and when it began. */
  let paths: string[] = [];
  let began = 0;
  /** The address that the server sends by itself while this panel is open. */
  const looksAt = signal("");
  let unlook = () => {};
  let refused = "";
  const sent = computed(() => !!looksAt() && sendsLooks());
  /** How long the last answer took. */
  let took = 0;
  const version = untracked(sessionVersion);
  const valid = () => alive && version === untracked(sessionVersion);
  const key = () => untracked(name!);
  const forget = () => void (name ? named.delete(key()) : kept.delete(load));
  const last = name ? named.get(key()) : kept.get(load);
  if (last?.version === version && untracked(every) > 0) {
    data.set(last.value as T);
    at.set(last.at);
  }
  function keep(value: T) {
    data.set(value);
    error.set(undefined);
    at.set(Date.now());
    const answer = { value, at: untracked(at), version };
    if (name) named.set(key(), answer);
    else kept.set(load, answer);
  }
  function invalidate() {
    forget();
    serial++;
    busy = false;
    pending = false;
    clearTimeout(timer);
    data.set(undefined);
    at.set(0);
    loading.set(false);
  }
  const offSession = onLibraryChange(invalidate);
  const offEvents = onRevision(({ admin, jobs, gap, scope, demoted }) => {
    if (!valid()) return;
    if (demoted) {
      alive = false;
      unlook();
      invalidate();
      return;
    }
    // Leave panels with unsaved forms and no polling interval under manual control.
    if ((!admin && !jobs && !gap && !scope) || untracked(every) <= 0) return;
    if (busy) {
      pending = true;
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(
      tick,
      Math.max(150, untracked(at) + (gap || scope ? 1500 : soon()) - Date.now()),
    );
  });
  const rate = () => {
    const wait = every();
    if (sent() && wait > 0) return Infinity;
    return wait === Infinity && !eventStreamLive() ? CLOSED : wait;
  };
  /** A slow answer costs the server much, so it rests at least five times as long. */
  const pause = () => {
    const wait = untracked(rate);
    return wait > 0 ? Math.max(wait, took * 5) : 0;
  };
  /** The pause after news. Jobs that end one after the other would keep every panel busy. */
  const soon = () => {
    const wait = pause();
    return wait === Infinity ? 1500 : Math.max(1500, wait / 2);
  };

  function schedule() {
    clearTimeout(timer);
    const wait = valid() ? pause() : 0;
    const next = pending ? Math.min(wait, soon()) : wait;
    if (next > 0 && next < Infinity) timer = setTimeout(tick, next);
    pending = false;
  }
  /** A write tells of itself while the page that made it already reads again. */
  const offWritten = onWritten((of) => {
    if (!valid() || untracked(every) <= 0 || untracked(sent)) return;
    if (!of.some((written) => paths.some((path) => touches(written, path)))) return;
    const heard = Date.now();
    if (busy) {
      pending = true;
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => began >= heard ? schedule() : void tick(), 300);
  });
  /** Lets the server send the answer, when the panel shows it as it is. */
  function watch(path: string) {
    if (path === untracked(looksAt) || path === refused) return;
    unlook();
    unlook = path
      ? look(path, ({ status, value }) => {
        if (!valid()) return;
        if (status !== 200) {
          refused = path;
          unlook();
          unlook = () => {};
          looksAt.set("");
          if (!busy) void tick();
          else pending = true;
        } else if (busy) pending = true;
        else {
          keep(value as T);
          loading.set(false);
        }
      })
      : () => {};
    looksAt.set(path);
  }
  async function tick() {
    if (!valid()) return;
    // A minimized window or a background app shows nothing: skip this turn. The
    // first answer still comes, or a page without an interval would stay empty.
    if (!untracked(loading) && untracked(lifecycle) === "background") return schedule();
    busy = true;
    const mine = ++serial;
    const asked = began = Date.now();
    try {
      const read = readingOf(load);
      if (read.asked.length) paths = read.asked.map((one) => one.path);
      const value = await read.answer;
      if (!valid() || mine !== serial) return;
      keep(value);
      const [only] = read.asked;
      const plain = read.asked.length === 1 && canBeSent(only.path) && every !== onNews &&
        untracked(every) > 0 && value === await only.answer;
      if (!valid() || mine !== serial) return;
      watch(plain ? only.path : "");
    } catch (e) {
      if (!valid() || mine !== serial) return;
      const reason = failure(e);
      if ([401, 403, 404].includes(reason.status)) {
        data.set(undefined);
        forget();
      }
      error.set(reason);
    } finally {
      took = Date.now() - asked;
      if (valid() && mine === serial) {
        busy = false;
        loading.set(false);
        schedule();
      }
    }
  }
  let planned: number | undefined;
  effect(() => {
    // The interval may depend on the first answer.
    if (loading()) return;
    const next = rate();
    const before = planned;
    planned = next;
    if (before === undefined || next === before) return;
    untracked(() => {
      if (!valid() || busy) return;
      // The work ended, or the connection is back: one more read has the last state.
      // What the server sends by itself comes without asking.
      if (sent()) clearTimeout(timer);
      else if (next === Infinity) {
        clearTimeout(timer);
        timer = setTimeout(tick, 1500);
      } else schedule();
    });
  });
  cleanup(() => {
    alive = false;
    offEvents();
    offWritten();
    unlook();
    offSession();
    clearTimeout(timer);
  });
  void tick();
  return {
    data,
    error,
    loading,
    at,
    refresh: () => {
      clearTimeout(timer);
      return tick();
    },
    set: (value: T) => {
      if (!valid()) return;
      serial++;
      busy = false;
      pending = false;
      keep(value);
      loading.set(false);
      schedule();
    },
  };
}
