// A server read that a visible panel keeps current. Call `live` while a
// panel renders: it loads at once, polls while the panel is mounted and the
// app is in front, and stops when the panel goes away. A failed refresh keeps
// the last good data unless the record is gone or access was denied.
import { type Accessor, cleanup, lifecycle, signal, untracked } from "nsh";
import { type ApiError, failure, onLibraryChange, sessionVersion } from "./client";
import { onRevision } from "./events";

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

/** The last answer of each polled read, by its function. */
const kept = new WeakMap<() => unknown, { value: unknown; at: number; version: number }>();

/**
 * `every` returns the interval in milliseconds, or 0 to load only on
 * `refresh`. It is read after each load, so it can follow the data. News from
 * the server shortens the wait by half at most.
 *
 * A polled read shows its last answer while it loads again, so a page that
 * opens a second time does not start empty. Reads without an interval can fill
 * a form, which must start from fresh data.
 */
export function live<T>(load: () => Promise<T>, every: () => number = () => 0): Live<T> {
  const data = signal<T | undefined>(undefined);
  const error = signal<ApiError | undefined>(undefined);
  const loading = signal(true);
  const at = signal(0);
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let serial = 0;
  let busy = false;
  let pending = false;
  /** How long the last answer took. */
  let took = 0;
  const version = untracked(sessionVersion);
  const valid = () => alive && version === untracked(sessionVersion);
  const last = kept.get(load);
  if (last?.version === version && untracked(every) > 0) {
    data.set(last.value as T);
    at.set(last.at);
  }
  function keep(value: T) {
    data.set(value);
    error.set(undefined);
    at.set(Date.now());
    kept.set(load, { value, at: untracked(at), version });
  }
  function invalidate() {
    kept.delete(load);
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
  /** A slow answer costs the server much, so it rests at least five times as long. */
  const pause = () => {
    const wait = untracked(every);
    return wait > 0 ? Math.max(wait, took * 5) : 0;
  };
  /** The pause after news. Jobs that end one after the other would keep every panel busy. */
  const soon = () => Math.max(1500, pause() / 2);

  function schedule() {
    clearTimeout(timer);
    const wait = valid() ? pause() : 0;
    if (wait > 0) timer = setTimeout(tick, pending ? Math.min(wait, soon()) : wait);
    pending = false;
  }
  async function tick() {
    if (!valid()) return;
    // A minimized window or a background app shows nothing: skip this turn.
    if (untracked(lifecycle) === "background") return schedule();
    busy = true;
    const mine = ++serial;
    const asked = Date.now();
    try {
      const value = await load();
      if (!valid() || mine !== serial) return;
      keep(value);
    } catch (e) {
      if (!valid() || mine !== serial) return;
      const reason = failure(e);
      if ([401, 403, 404].includes(reason.status)) {
        data.set(undefined);
        kept.delete(load);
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
  cleanup(() => {
    alive = false;
    offEvents();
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
