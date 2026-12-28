// A server read that a visible panel keeps current. Call `live` while a panel renders: it shows the
// last answer at once, asks when that is old, and stops when the panel goes away. Parts that read
// the same share one request and one answer. A failed refresh keeps the last good data unless the
// record is gone or access was denied. The answers are kept by @tanstack/query-core.
import { type Accessor, cleanup, computed, effect, lifecycle, signal, untracked } from "nsh";
import {
  environmentManager,
  focusManager,
  notifyManager,
  QueryClient,
  QueryObserver,
} from "./vendor/query-core/index.js";
import {
  type ApiError,
  failure,
  onLibraryChange,
  onOwnWrite,
  readingOf,
  sessionVersion,
} from "./client";
import {
  adminActivity,
  eventStreamLive,
  look,
  onRevision,
  onWritten,
  sendsLooks,
  tellsChanges,
  willCatchUp,
} from "./events";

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

// Native Shell has no `window`, which the library takes for a server without timers.
environmentManager.setIsServer(() => false);
notifyManager.setScheduler(queueMicrotask);
const client = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 10 * 60_000,
      retry: false,
      networkMode: "always",
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});
/** Forgets the last answers, as when the account may no longer see all of them. */
export const forgetAnswers = () => client.removeQueries({ type: "inactive" });

/** What each answer was read from, by its key. */
const readFrom = new Map<
  string,
  { paths: string[]; plain: boolean; sent: boolean; took: number }
>();
client.getQueryCache().subscribe((event) => {
  if (event.type === "removed") readFrom.delete(event.query.queryHash);
});
let reads = 0;
const ids = new WeakMap<() => unknown, number>();
function idOf(load: () => unknown) {
  let id = ids.get(load);
  if (!id) ids.set(load, id = ++reads);
  return id;
}
/** Marks answers as old. An open panel asks at its own pace, the others when they open. */
const outdate = (which?: (paths: string[]) => boolean) =>
  void client.invalidateQueries({
    refetchType: "none",
    predicate: (query) => !which || which(readFrom.get(query.queryHash)?.paths ?? []),
  });
// Nobody sees a minimized window or an app in the background: the intervals rest. The connection
// closes then, and tells what it missed when it is back. Without one, all may be old.
let away = false;
effect(() => {
  const back = lifecycle() !== "background";
  if (back && away && !willCatchUp()) outdate();
  away = !back;
  focusManager.setFocused(back);
});
onRevision(({ admin, jobs, gap, scope, demoted }) => {
  if (demoted) client.removeQueries({ type: "inactive" });
  else if (admin || jobs || gap || scope) outdate();
});
// A change of the server shows on many pages, so all of them read again when they open.
const wrote = (written: string) =>
  written.startsWith("/v1/admin")
    ? outdate()
    : outdate((paths) => paths.some((path) => touches(written, path)));
onWritten((of) => of.forEach(wrote));
onOwnWrite(wrote);
onLibraryChange(() => client.removeQueries({ type: "inactive" }));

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
/** The server reads these on a timer for whoever looks, so a page looks only while work runs. */
const atWork =
  /^\/v1\/admin\/(?:database|database\/indexes|discovery|libraries\/[^/?]+\/review\/fix)$/;
export const canBeSent = (path: string) => lookable.test(path) || atWork.test(path);
/** Whether a write to `of` can change the answer of `path`. */
function touches(of: string, path: string) {
  const own = path.split("?")[0];
  const written = of.split("?")[0];
  return own === written || own.startsWith(written + "/") || written.startsWith(own + "/");
}

const never = () => 0;
/** An answer that nobody would tell us about is old after this time. */
const FRESH = 30_000;
/** Figures that change all the time, without a word from the server. */
const unsaid =
  /^\/v1\/admin\/(?:traffic|load|resources|diagnostics|logs|queries|database|indexes|playback|conversions|hardware|video-cache|sessions|storage|disks|system|discovery)\b/;
/** The server says when one of these is old, so they never are by the clock. */
const told = (paths: string[]) =>
  untracked(tellsChanges) && !!paths.length &&
  paths.every((path) => path.startsWith("/v1/admin/") && !unsaid.test(path));

/**
 * `every` returns the interval in milliseconds, or 0 to load only on `refresh`. News from the
 * server shortens the wait by half at most.
 *
 * A read without an interval can fill a form, so it starts empty, from fresh data, and nothing
 * changes it later.
 *
 * A `load` written in place is a new function each time. Give it a `name` that says what it reads,
 * with the filter or ID it uses, or its last answer is not found again.
 */
export function live<T>(
  load: () => Promise<T>,
  every: () => number = never,
  name?: () => string,
): Live<T> {
  const version = untracked(sessionVersion);
  const form = every === never;
  const queryKey = [version, form ? ++reads : name ? untracked(name) : idOf(load)];
  const hash = JSON.stringify(queryKey);
  /** The account changed, or it is no administrator any more. */
  const over = signal(false);
  /** `every` may ask for the answer of this very read, so it waits until that has a name. */
  const ready = signal(false);
  queueMicrotask(() => ready.set(true));
  /** The address that the server sends by itself while this panel is open. */
  const looksAt = signal("");
  let refused = "";
  const sent = computed(() => !!looksAt() && sendsLooks());
  const rate = () => {
    const wait = every();
    if (sent() && wait > 0) return Infinity;
    return wait === Infinity && !eventStreamLive() ? CLOSED : wait;
  };
  /** A slow answer costs the server much, so it rests at least five times as long. */
  const pause = () => {
    const wait = untracked(rate);
    return wait > 0 ? Math.max(wait, (readFrom.get(hash)?.took ?? 0) * 5) : 0;
  };
  /** The pause after news. Jobs that end one after the other would keep every panel busy. */
  const soon = () => {
    const wait = pause();
    return wait === Infinity ? 1500 : Math.max(1500, wait / 2);
  };
  const timed = () => {
    const wait = untracked(ready) ? pause() : 0;
    return wait > 0 && wait < Infinity ? wait : false;
  };
  const observer = new QueryObserver<T, Error, T, T, typeof queryKey>(client, {
    queryKey,
    queryFn: async () => {
      const asked = Date.now();
      const read = readingOf(load);
      const value = await read.answer;
      const [only] = read.asked;
      const plain = read.asked.length === 1 && canBeSent(only.path) && every !== onNews &&
        value === await only.answer;
      readFrom.set(hash, {
        paths: read.asked.map((one) => one.path),
        plain,
        // While no page shows it, the server does not send it: the next one starts with a look.
        sent: plain && untracked(every) > 0 && !atWork.test(only.path),
        took: Date.now() - asked,
      });
      return value;
    },
    gcTime: form ? 0 : undefined,
    staleTime: () => {
      const { paths = [], sent } = readFrom.get(hash) ?? {};
      return sent && untracked(sendsLooks) || told(paths) ? Infinity : FRESH;
    },
    refetchInterval: timed,
  });
  const now = signal(observer.getCurrentResult());
  const off = observer.subscribe((result) => {
    now.set(result);
    if (result.isSuccess && !untracked(over)) watch();
  });
  const error = computed(() => {
    const reason = now().error;
    return reason && !over() ? failure(reason) : undefined;
  });
  const lost = computed(() => over() || [401, 403, 404].includes(error()?.status ?? 0));

  let unlook = () => {};
  /** The address that the server can send now, or an empty text. */
  function toLookAt() {
    const read = readFrom.get(hash);
    const wait = untracked(every);
    const rests = wait === Infinity && atWork.test(read?.paths[0] ?? "");
    return read?.plain && wait > 0 && !rests ? read.paths[0] : "";
  }
  /** Lets the server send the answer, when the panel shows it as it is. */
  function watch() {
    const path = toLookAt();
    if (path === untracked(looksAt) || path && path === refused) return;
    unlook();
    unlook = path
      ? look(path, ({ status, value }) => {
        if (status !== 200) {
          refused = path;
          unlook();
          unlook = () => {};
          looksAt.set("");
          return void ask();
        }
        // A request on its way is older than what the server sends now.
        void client.cancelQueries({ queryKey }, { silent: true });
        client.setQueryData(queryKey, value as T);
      })
      : () => {};
    looksAt.set(path);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ask = async () => {
    clearTimeout(timer);
    timer = undefined;
    if (!untracked(over)) await observer.refetch();
  };
  /** Asks after a pause, unless another part has asked by then. */
  function askIn(ms: number) {
    timer ??= setTimeout(() => {
      timer = undefined;
      if (untracked(lifecycle) === "background") return askIn(CLOSED);
      if (observer.getCurrentQuery().state.isInvalidated && !untracked(over)) {
        void observer.refetch({ cancelRefetch: false });
      }
    }, Math.max(150, ms));
  }
  const end = () => {
    over.set(true);
    unlook();
    unlook = () => {};
    clearTimeout(timer);
    observer.setOptions({ ...observer.options, enabled: false, refetchInterval: false });
  };
  const offSession = onLibraryChange(end);
  const offEvents = onRevision(({ admin, jobs, gap, scope, demoted }) => {
    if (demoted) return end();
    if (!admin && !jobs && !gap && !scope || untracked(every) <= 0) return;
    askIn(untracked(now).dataUpdatedAt + (gap || scope ? 1500 : soon()) - Date.now());
  });
  /** A write tells of itself while the page that made it already reads again. */
  const offWritten = onWritten((of) => {
    if (untracked(every) <= 0 || untracked(sent)) return;
    const paths = readFrom.get(hash)?.paths ?? [];
    if (of.some((written) => paths.some((path) => touches(written, path)))) askIn(300);
  });
  // An answer from the last visit: the server sends the present state as soon as we look.
  // A moment later, as `every` may read what this function returns.
  if (untracked(now).isSuccess) {
    void Promise.resolve().then(() => {
      if (!untracked(over)) watch();
    });
  }
  let hidden = false;
  effect(() => {
    const back = lifecycle() !== "background";
    if (back && hidden && untracked(every) > 0) askIn(150);
    hidden = !back;
  });
  let planned: number | undefined;
  let worked = false;
  effect(() => {
    // The interval may depend on the first answer.
    if (!ready() || now().isPending || over()) return;
    const next = rate();
    const before = planned;
    planned = next;
    const ended = worked && every() === Infinity;
    worked = every() < Infinity;
    // Work began or ended, which decides on some addresses whether to look at them.
    untracked(watch);
    if (next === before) return;
    untracked(() => {
      observer.setOptions({ ...observer.options, refetchInterval: timed });
      // The work ended: one more read has the last state. What the server sends by itself comes
      // without asking, and a new connection tells what it missed.
      if (ended && !sent()) {
        outdate((paths) => paths === readFrom.get(hash)?.paths);
        askIn(1500);
      }
    });
  });
  cleanup(() => {
    offEvents();
    offWritten();
    offSession();
    unlook();
    off();
    clearTimeout(timer);
  });
  return {
    data: computed(() => lost() ? undefined : now().data),
    error,
    loading: computed(() => now().isPending && !over()),
    at: computed(() => lost() ? 0 : now().dataUpdatedAt),
    refresh: ask,
    set: (value: T) => {
      if (untracked(over)) return;
      void client.cancelQueries({ queryKey }, { silent: true });
      client.setQueryData(queryKey, value);
    },
  };
}
