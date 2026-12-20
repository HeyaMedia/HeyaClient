// One foreground stream per signed-in app.
import { effect, lifecycle, untracked, wakeCount } from "nsh";
import { failure, fixtures, openEventStream, server, sessionVersion, signedIn } from "./client";

export type CatalogAddition = {
  id: string;
  library_id: string;
  parent_id: string | null;
  kind: string;
  added_at: string;
};
type Snapshot = { library: string; profile: string; jobs: string | null; admin: string | null; items_added?: CatalogAddition[] };
export type Change = { library: boolean; profile: boolean; jobs: boolean; admin: boolean; demoted: boolean; added: readonly CatalogAddition[] };
const MAX_FRAME = 16384;
const listeners = new Set<(change: Change) => void>();
export function onRevision(listener: (change: Change) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function decode(frame: string): Snapshot | undefined {
  const lines = frame.split("\n");
  if (lines.every((line) => !line || line.startsWith(":"))) return;
  const data = lines.find((line) => line.startsWith("data:"));
  if (!data || !lines.some((line) => /^event:\s*revision$/.test(line))) throw new Error("event_format");
  const value = JSON.parse(data.slice(5)) as Snapshot;
  const marker = (v: unknown) => typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
  if (!marker(value.library) || !marker(value.profile) ||
      !(value.admin === null && value.jobs === null || marker(value.admin) && marker(value.jobs)))
    throw new Error("event_marker");
  const id = (v: unknown) => typeof v === "string" && /^[a-f0-9-]{36}$/.test(v);
  if (value.items_added !== undefined && (!Array.isArray(value.items_added) || value.items_added.length > 72 ||
      value.items_added.some((item) => !item || !id(item.id) || !id(item.library_id) ||
        !(item.parent_id === null || id(item.parent_id)) || typeof item.kind !== "string" ||
        !/^[a-z][a-z_-]{0,31}$/.test(item.kind) || typeof item.added_at !== "string"))) {
    throw new Error("catalog_event");
  }
  return value;
}

let closeCurrent: (() => void) | undefined;
export function keepEvents() {
  let previous: Snapshot | undefined;
  let version = -1;
  let endpoint = "";
  effect(() => {
    const epoch = sessionVersion();
    const base = server();
    if (version !== epoch || endpoint !== base) {
      previous = undefined;
      version = epoch;
      endpoint = base;
    }
    if (!signedIn() || fixtures() || lifecycle() === "background") return;
    wakeCount();
    closeCurrent?.();
    let active = true;
    let failures = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const valid = () => active && epoch === untracked(sessionVersion) && base === untracked(server)
      && untracked(signedIn) && !untracked(fixtures) && untracked(lifecycle) !== "background";
    function close() {
      active = false;
      clearTimeout(retry);
      clearTimeout(watchdog);
      controller?.abort();
      if (closeCurrent === close) closeCurrent = undefined;
    }
    closeCurrent = close;
    function receive(next: Snapshot) {
      const old = previous;
      previous = next;
      // Startup reads already own the first snapshot. Compare across reconnects,
      // including foreground returns, to collapse any missed changes into one read.
      if (!old) return;
      const change: Change = {
        library: old.library !== next.library,
        profile: old.profile !== next.profile,
        jobs: old.jobs !== next.jobs,
        admin: old.admin !== next.admin,
        demoted: old.admin !== null && next.admin === null,
        added: next.items_added ?? [],
      };
      if (!change.library && !change.profile && !change.jobs && !change.admin && !change.added.length) return;
      for (const listener of [...listeners]) {
        if (!valid()) return;
        listener(change);
      }
    }
    async function connect() {
      if (!valid()) return;
      const abort = new AbortController();
      controller = abort;
      const arm = (ms: number) => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => abort.abort(), ms);
      };
      let unavailable = false;
      const started = Date.now();
      try {
        arm(15000);
        const reader = await openEventStream(abort.signal);
        const decoder = new TextDecoder();
        let pending = "";
        while (valid() && !abort.signal.aborted) {
          arm(40000);
          const { value, done } = await reader.read();
          if (done || !valid() || abort.signal.aborted) break;
          if (!value || value.byteLength > 65536) throw new Error("event_size");
          pending = (pending + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
          let end: number;
          while ((end = pending.indexOf("\n\n")) >= 0) {
            if (end > MAX_FRAME) throw new Error("event_size");
            const next = decode(pending.slice(0, end));
            pending = pending.slice(end + 2);
            if (next && valid()) receive(next);
          }
          if (pending.length > MAX_FRAME) throw new Error("event_size");
        }
      } catch (error) {
        unavailable = [404, 405, 501].includes(failure(error).status);
      } finally {
        clearTimeout(watchdog);
        abort.abort();
        if (valid()) {
          failures = Date.now() - started > 45000 ? 0 : Math.min(failures + 1, 6);
          const delay = unavailable ? 300000 : Math.min(60000, 1000 * 2 ** failures);
          retry = setTimeout(connect, delay * (0.8 + Math.random() * 0.4));
        }
      }
    }
    void connect();
    return close;
  });
}
