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

/**
 * `every` returns the interval in milliseconds, or 0 to load only on
 * `refresh`. It is read after each load, so it can follow the data.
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
  const version = untracked(sessionVersion);
  const valid = () => alive && version === untracked(sessionVersion);
  function invalidate() {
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
    timer = setTimeout(tick, Math.max(150, untracked(at) + 1500 - Date.now()));
  });

  function schedule() {
    clearTimeout(timer);
    const wait = valid() ? untracked(every) : 0;
    if (wait > 0) timer = setTimeout(tick, pending ? Math.min(wait, 1500) : wait);
    pending = false;
  }
  async function tick() {
    if (!valid()) return;
    // A minimized window or a background app shows nothing: skip this turn.
    if (untracked(lifecycle) === "background") return schedule();
    busy = true;
    const mine = ++serial;
    try {
      const value = await load();
      if (!valid() || mine !== serial) return;
      data.set(value);
      error.set(undefined);
      at.set(Date.now());
    } catch (e) {
      if (!valid() || mine !== serial) return;
      const reason = failure(e);
      if ([401, 403, 404].includes(reason.status)) data.set(undefined);
      error.set(reason);
    } finally {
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
      data.set(value);
      error.set(undefined);
      loading.set(false);
      at.set(Date.now());
      schedule();
    },
  };
}
