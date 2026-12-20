import { computed, signal, untracked } from "nsh";
import { ApiError, describe, failure, onLibraryChange, request, sessionVersion } from "./client";

export interface ProfilePreferences {
  compactGrid: boolean;
  accent: "violet" | "blue" | "teal" | "green" | "amber" | "rose" | "red";
  surface: "dark" | "midnight" | "dim";
  reduceTransparency: boolean;
  corners: "rounded" | "square";
  motion: "system" | "reduced";
  ambient: boolean;
  textScale: number;
  homeRows: { id: string; shown: boolean }[];
  audioLanguage: string;
  subtitles: string;
  subtitleSize: "Small" | "Medium" | "Large";
  autoplay: boolean;
  radioStreams: boolean;
  preferredEdition: string;
  crossfade: number;
  normalize: boolean;
  bass: number;
  equalizer: { on: boolean; preset: string; gains: number[] };
  paperName: "dark" | "light" | "sepia";
  typeface: "serif" | "sans";
  textSize: number;
  leading: number;
  flow: "paged" | "scroll";
  fit: "height" | "width";
  spread: "single" | "double";
}

export interface ProfileSections {
  preferences: Partial<ProfilePreferences>;
  saved: Record<string, true>;
  reactions: Record<string, 1 | -1>;
  book_bookmarks: Record<string, { at: number; label: string }[]>;
  audio_bookmarks: Record<string, { parent: string; item: string; title: string; at: number }>;
  subscriptions: Record<string, true>;
}

export type ProfileSection = keyof ProfileSections;
export type ProfileEntries<S extends ProfileSection> = ProfileSections[S];

export interface ProfileSnapshot<S extends ProfileSection> {
  revision: string;
  entries: ProfileEntries<S>;
}

export interface ProfileChange<S extends ProfileSection> {
  set?: ProfileEntries<S>;
  remove?: string[];
  /** Supply the revision from the edit's original read when a view keeps a draft. */
  revision?: string;
}

interface Page<S extends ProfileSection> extends ProfileSnapshot<S> {
  next: string | null;
}

export interface ListeningProgress {
  id: string;
  kind: "track" | "audiobook" | "podcast_episode" | "episode";
  /** Milliseconds. */
  position: number;
  finished: boolean;
  updated_at: string;
  play_count?: number;
  last_played_at?: string | null;
}

export interface ListeningHistoryPage {
  entries: ListeningProgress[];
  next: string | null;
}

type Send = <T>(method: string, path: string, body?: unknown) => Promise<T>;

const root = "/v1/profile/";
const currentSession = () => untracked(sessionVersion);
const expired = () => new ApiError("unauthorized", 401, "invalid_session");
const conflict = () => new ApiError("conflict", 409, "conflict");

const grants = signal(0);
export const profileScope = computed(() => ({ session: sessionVersion(), grants: grants() }));
type ProfileScope = ReturnType<typeof profileScope>;
const currentScope = () => untracked(profileScope);

/** Invalidates grant-filtered profile state while the account stays signed in. */
export function rereadProfile() {
  grants.update((n) => n + 1);
}

function checkScope(expected: ProfileScope) {
  const scope = currentScope();
  if (scope.session !== expected.session) throw expired();
  if (scope !== expected) throw conflict();
}

/** Call read after the scope changes and before allowing writes to its section. */
export function createProfileSync(send: Send = request, version: () => number | ProfileScope = currentSession) {
  function newSession() {
    return {
      version: version(),
      revisions: new Map<ProfileSection, string>(),
      pending: new Map<ProfileSection, Promise<unknown>>(),
    };
  }
  let session = newSession();

  function check(expected: number | ProfileScope) {
    if (version() !== expected) throw expired();
  }

  function inSection<S extends ProfileSection, T>(
    section: S,
    operation: (bound: typeof session) => Promise<T>,
  ): Promise<T> {
    if (session.version !== version()) session = newSession();
    const bound = session;
    const previous = bound.pending.get(section) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => {
      check(bound.version);
      return operation(bound);
    });
    bound.pending.set(section, next);
    const release = () => {
      if (bound.pending.get(section) === next) bound.pending.delete(section);
    };
    void next.then(release, release);
    return next;
  }

  async function load<S extends ProfileSection>(section: S, bound: typeof session): Promise<ProfileSnapshot<S>> {
    bound.revisions.delete(section);
    const entries: ProfileEntries<S> = Object.create(null);
    let revision: string | undefined;
    let after: string | null = null;
    do {
      check(bound.version);
      const query = after ? "?after=" + encodeURIComponent(after) + "&revision=" + encodeURIComponent(revision!) : "";
      const page: Page<S> = await send("GET", root + section + query);
      check(bound.version);
      if (revision !== undefined && page.revision !== revision) throw conflict();
      revision = page.revision;
      Object.assign(entries, page.entries);
      after = page.next;
    } while (after);
    bound.revisions.set(section, revision);
    return { revision, entries };
  }

  return {
    read<S extends ProfileSection>(section: S) {
      return inSection(section, (bound) => load(section, bound));
    },
    change<S extends ProfileSection>(section: S, changes: ProfileChange<S>) {
      return inSection(section, async (bound) => {
        const revision = bound.revisions.get(section);
        if (revision === undefined || (changes.revision !== undefined && changes.revision !== revision))
          throw conflict();
        const { set, remove } = changes;
        if (Object.keys(set ?? {}).length || remove?.length) {
          // A failed or interrupted write requires a fresh read before another edit.
          bound.revisions.delete(section);
          await send("PATCH", root + section, { revision, set, remove });
          check(bound.version);
        }
        return load(section, bound);
      });
    },
    async listeningHistory(before?: string) {
      const expected = version();
      const query = before ? "?before=" + encodeURIComponent(before) : "";
      const history = await send<ListeningHistoryPage>("GET", root + "history" + query);
      check(expected);
      return history;
    },
  };
}

export const accountProfile = createProfileSync();
export const profile = createProfileSync(request, currentScope);
export const listeningHistory = profile.listeningHistory;

/** Refresh the first history page while the caller's profile scope and view are active. */
export function subscribeListeningHistory(
  apply: (page: ListeningHistoryPage) => void,
  onError?: (error: unknown) => void,
  intervalMs = 30_000,
) {
  const expected = currentScope();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const active = () => !stopped && currentScope() === expected;
  function refresh() {
    if (!active()) return;
    void listeningHistory()
      .then(
        (page) => { if (active()) apply(page); },
        (error) => { if (active()) onError?.(error); },
      )
      .finally(() => {
        if (active()) timer = setTimeout(refresh, intervalMs);
      });
  }
  refresh();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

// Lists, playlists, Loved songs and the queue belong to the server. Each edit
// is one operation (POST /v1/profile/{section}/ops). The server makes IDs,
// applies name rules, removes duplicates, orders, counts and limits, and its
// answer replaces the local copy. The change feed brings other devices' edits.
export type OwnedSection = "lists" | "playlists" | "loved" | "queue";
export interface ListEntry {
  name: string;
  items: string[];
  /** Visible titles. */
  count: number;
}
export interface PlaylistEntry {
  name: string;
  tracks: string[];
  /** Visible songs. */
  count: number;
}
export type MusicSource = "similar" | "history" | "continue" | "stop";

// Capture both guards when the listener acts. Never rebase an extension on
// a newer queue, even if the same track plays there.
export function musicExtension(source: MusicSource, current: string, revision: string) {
  return { op: "extend_music", source, expected_current: current, expected_revision: revision };
}

export interface QueueEntry {
  has_more_songs?: boolean;
  can_extend_music?: boolean;
  shuffled?: boolean;
  continuation?: { source: "similar" | "history"; approximate: boolean; available: boolean };
  items: string[];
  index: number;
  count: number;
  purpose?: string;
}
export interface OwnedEntries {
  lists: Record<string, ListEntry>;
  playlists: Record<string, PlaylistEntry>;
  loved: Record<string, true>;
  queue: { active?: QueueEntry };
}
/** A whole section in the operations format, every page read. */
export interface SectionState<S extends OwnedSection = OwnedSection> {
  revision: string;
  entries: OwnedEntries[S];
  /** Loved songs: track IDs, the most recent first. */
  order: string[];
  /** Loved songs: the visible count. */
  count: number;
}
/** One page in the operations format, as the feed and the operations return it. */
export interface SectionPage {
  revision: string;
  entries: Record<string, unknown>;
  next: string | null;
  order?: string[];
  count?: number;
}
export interface OpAnswer<S extends OwnedSection = OwnedSection> {
  applied_revision: string;
  unchanged: boolean;
  /** The affected list or playlist. */
  id: string | null;
  entry: unknown;
  state: SectionState<S>;
}
export interface Feed {
  cursor: string;
  sections: Record<string, SectionPage>;
}
/** A guard failed because another device changed the section. `state` is the section now, when it could be read. */
export class ProfileConflict<S extends OwnedSection = OwnedSection> extends ApiError {
  constructor(
    readonly state?: SectionState<S>,
    /** `revision_changed` or `target_changed`. */
    readonly reason = "",
  ) {
    super("conflict", 409, "conflict");
    if (!state) this.message = "Another device changed this. Check it and try again.";
  }
}

/** An edit sent more than once expired before the server confirmed it. `state` is the section now, when it could be read. */
export class ProfileExpired<S extends OwnedSection = OwnedSection> extends ApiError {
  constructor(readonly state?: SectionState<S>) {
    super("server", 410, "operation_expired");
    this.message = "The server could not confirm this edit. Check the result and try again.";
  }
}

/** The server did not answer an edit it may have applied (a timeout or a 5xx after every retry).
 * `again` sends the same edit with the same `op_id`, so the server applies it at most once. */
export class ProfileUncertain extends ApiError {
  again?: () => Promise<unknown>;
  constructor(
    cause: ApiError,
    /** The request, with its `op_id`. */
    readonly body: Record<string, unknown>,
  ) {
    super(cause.kind, cause.status, cause.code, cause.detail);
    this.message = "The server did not confirm this change. It may already be saved.";
  }
}

/** Whether decimal revision `a` comes after `b`. */
export const newer = (a: string, b: string) => (a.length === b.length ? a > b : a.length > b.length);

// Operation IDs are UUIDv7: their time comes from the server's clock, since
// the device's can be wrong. Ops and feed answers carry `server_time`.
let clockOffset = 0;
/** Notes the server's time from an answer, to correct the device's clock. */
export function noteServerTime(value: unknown) {
  const time = typeof value === "number" ? (value < 1e12 ? value * 1000 : value) : typeof value === "string" ? Date.parse(value) : NaN;
  if (Number.isFinite(time)) clockOffset = time - Date.now();
}
/** A new UUIDv7 at the server's time. */
export function opId(now = Date.now() + clockOffset) {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let ms = Math.max(0, Math.floor(now));
  for (let i = 5; i >= 0; i--) {
    b[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

/** Reads the rest of a section after `first`, or all of it, in the operations format. */
export async function readSection<S extends OwnedSection>(section: S, first?: SectionPage): Promise<SectionState<S>> {
  const expected = currentScope();
  const path = root + section + "?format=operations&limit=50";
  for (let attempt = 0; ; attempt++) {
    let page = first ?? (await request<SectionPage>("GET", path));
    first = undefined;
    checkScope(expected);
    const state: SectionState<S> = {
      revision: page.revision,
      entries: Object.assign(Object.create(null), page.entries),
      order: [...(page.order ?? [])],
      count: page.count ?? 0,
    };
    try {
      while (page.next) {
        const after = "&after=" + encodeURIComponent(page.next) + "&revision=" + encodeURIComponent(state.revision);
        page = await request<SectionPage>("GET", path + after);
        checkScope(expected);
        Object.assign(state.entries, page.entries);
        state.order.push(...(page.order ?? []));
      }
      return state;
    } catch (e) {
      checkScope(expected);
      // The section changed between pages. Read it again from the start.
      if (failure(e).status !== 409 || attempt >= 2) throw e;
    }
  }
}

const transient = (e: ApiError) => e.status === 0 || e.status >= 500;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const chains = { session: -1, sections: new Map<OwnedSection, Promise<unknown>>() };
/** An operation's answer: its first page of the section, before the rest is read. */
export interface OpReply<S extends OwnedSection = OwnedSection> extends Omit<OpAnswer<S>, "state"> {
  page: SectionPage;
  /** The request, with its `op_id`. */
  body: Record<string, unknown>;
}

/** Sends one operation after the section's earlier ones. A lost answer is
 * retried with the same `op_id`, so the server applies the edit once. `op`
 * can read the latest state when its turn comes, for a guard. An `op` that
 * carries its `op_id` is a repeat of an edit already sent. */
export function operate<S extends OwnedSection>(
  section: S,
  op: Record<string, unknown> | (() => Record<string, unknown>),
): Promise<OpReply<S>> {
  const expected = currentScope();
  if (chains.session !== expected.session) {
    chains.session = expected.session;
    chains.sections.clear();
  }
  const previous = chains.sections.get(section) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(async () => {
    checkScope(expected);
    const fields = typeof op === "function" ? op() : op;
    const repeat = typeof fields.op_id === "string";
    let body = { op_id: opId(), ...fields };
    let renewed = repeat;
    for (let attempt = 0; ; attempt++) {
      try {
        const answer = await request<OpAnswer<S> & { state: SectionPage; server_time?: unknown }>(
          "POST",
          root + section + "/ops",
          body,
        );
        checkScope(expected);
        noteServerTime(answer.server_time);
        const { state, ...rest } = answer;
        return { ...rest, page: state, body };
      } catch (e) {
        checkScope(expected);
        const error = failure(e);
        if (error.status === 409 && error.code === "conflict") {
          // The answer holds the section's first page; read the rest.
          const page = error.detail.state as SectionPage | undefined;
          const state = await readSection(section, page && typeof page === "object" ? page : undefined).catch(
            () => undefined,
          );
          throw new ProfileConflict(state, typeof error.detail.reason === "string" ? error.detail.reason : "");
        }
        // The server never saw this ID and finds it too old or too new: the
        // device's clock is off. Send the same edit once more with a new ID.
        // A retry of an ID already sent keeps it, always.
        if (error.status === 410 && error.code === "operation_expired" && attempt === 0 && !renewed) {
          noteServerTime(error.detail.server_time);
          body = { op_id: opId(), ...fields };
          renewed = true;
          attempt = -1;
          continue;
        }
        // An ID already sent may have applied: show the section to review.
        if (error.status === 410 && error.code === "operation_expired")
          throw new ProfileExpired(await readSection(section).catch(() => undefined));
        if (!transient(error)) throw error;
        // Every attempt went unanswered: the edit may have applied.
        if (attempt >= 3) throw new ProfileUncertain(error, body);
        await pause(400 * 2 ** attempt * (0.75 + Math.random() * 0.5));
        checkScope(expected);
      }
    }
  });
  chains.sections.set(section, run);
  return run;
}

/** Reads the account's profile changes since `since`, or every section without it. */
export async function readChanges(since?: string): Promise<Feed> {
  const expected = currentScope();
  const feed = await request<Feed & { server_time?: unknown }>(
    "GET",
    root + "changes" + (since ? "?since=" + encodeURIComponent(since) : ""),
  );
  checkScope(expected);
  if (typeof feed?.cursor !== "string" || !feed.sections || typeof feed.sections !== "object")
    throw new ApiError("server", 0, "server");
  noteServerTime(feed.server_time);
  return feed;
}

/** The server's copy of one section. A local edit shows until its answer
 * arrives; the answer, or a newer state from the feed, then replaces it.
 * `capture` returns a way to put back what shows now, for a failed edit
 * before the section has arrived. Everything resets with the account or grants. */
export function ownedSection<S extends OwnedSection>(
  section: S,
  display: (state: SectionState<S>) => void,
  capture: () => () => void,
) {
  const ready = signal<ProfileScope | undefined>(undefined);
  const shown = signal("");
  const problem = signal<{ scope: ProfileScope; text: string } | undefined>(undefined);
  const show = (state: SectionState<S>) => {
    display(state);
    shown.set(state.revision);
  };
  let scope = currentScope();
  let latest: SectionState<S> | undefined;
  let pending = 0;
  let restore: (() => void) | undefined;
  let reading: Promise<void> | undefined;
  function fresh() {
    const now = currentScope();
    if (scope === now) return;
    scope = now;
    latest = undefined;
    pending = 0;
    restore = undefined;
    reading = undefined;
  }
  // Invalidate pending edits as soon as the account switches.
  onLibraryChange(fresh);
  function adopt(state: SectionState<S>) {
    fresh();
    if (latest && newer(latest.revision, state.revision)) return;
    latest = state;
    if (!pending) show(state);
    if (untracked(ready) !== scope) ready.set(scope);
  }
  /** Reads the whole section, or completes an answer's page, and shows it. */
  function load(first?: SectionPage): Promise<void> {
    fresh();
    const owner = scope;
    if (!first && reading) return reading;
    if (!first) problem.set(undefined);
    const done = readSection(section, first)
      .then((state) => {
        if (owner === currentScope()) adopt(state);
      })
      .catch((e) => {
        if (owner === currentScope() && !first) problem.set({ scope: owner, text: describe(e) });
      })
      .finally(() => {
        if (reading === done) reading = undefined;
      });
    if (!first) reading = done;
    return done;
  }
  // The section after this device's own edit, from the answer's first page:
  // the affected entry or the songs at the top of Loved songs. Another
  // device's edit in between, or an unknown start, needs a full read.
  function patched(reply: OpReply<S>): SectionState<S> | undefined {
    const page = reply.page;
    if (!page.next) return { revision: page.revision, entries: page.entries as OwnedEntries[S], order: page.order ?? [], count: page.count ?? 0 };
    if (!latest || page.revision !== reply.applied_revision) return;
    const step = Number(page.revision) - Number(latest.revision);
    if (step !== (reply.unchanged ? 0 : 1)) return;
    if (section === "loved") {
      const head = page.order ?? [];
      const removed = reply.body.op === "remove" ? String(reply.body.item) : "";
      const order = [...head, ...latest.order.filter((id) => !head.includes(id) && id !== removed)];
      if (order.length !== page.count) return;
      const entries = Object.fromEntries(order.map((id) => [id, true]));
      return { revision: page.revision, entries: entries as OwnedEntries[S], order, count: order.length };
    }
    if (!reply.id) return;
    const entries = { ...latest.entries } as Record<string, unknown>;
    if (reply.entry) entries[reply.id] = reply.entry;
    else delete entries[reply.id];
    return { ...latest, revision: page.revision, entries: entries as OwnedEntries[S] };
  }
  // Shows the answer's section. A failed read leaves the edit on screen and
  // reads the section again later, since the server applied it.
  async function settle(reply: OpReply<S>, owner: ProfileScope) {
    const state = patched(reply);
    if (state) return adopt(state);
    try {
      const state = await readSection(section, reply.page);
      if (owner === currentScope()) adopt(state);
    } catch {
      if (owner !== currentScope()) return;
      setTimeout(() => {
        if (owner === currentScope()) void load();
      }, 2000);
      throw "unread";
    }
  }
  const store = {
    section,
    adopt,
    load,
    /** The latest state from the server under the current grants. */
    latest: () => {
      fresh();
      return latest;
    },
    /** Lets the next state replace this one whatever its revision, as after a stale cursor. */
    forget: () => {
      fresh();
      latest = undefined;
    },
    /** The revision on screen, after the server's answer or the feed. */
    revision: () => shown(),
    /** Whether the section arrived under the current grants. */
    ready: () => ready() === profileScope(),
    /** Why the last direct read failed, under the current grants. */
    problem: () => {
      const issue = problem();
      return issue?.scope === profileScope() ? issue.text : "";
    },
    /** Whether an edit is on its way. */
    busy: () => {
      fresh();
      return pending > 0;
    },
    /** Sends `op`. `optimistic` shows the edit at once; the server's answer
     * replaces it. After a conflict, `retry` reviews the new state and
     * returns a revised operation, or nothing to give up. An unconfirmed
     * edit can be sent again, unchanged, with the error's `again`. */
    async run(
      op: Record<string, unknown> | (() => Record<string, unknown>),
      optimistic?: () => void,
      retry?: (state: SectionState<S>) => Record<string, unknown> | undefined,
    ): Promise<OpReply<S>> {
      fresh();
      const owner = scope;
      if (pending++ === 0) restore = capture();
      optimistic?.();
      let unread = false;
      try {
        let reply: OpReply<S>;
        try {
          reply = await operate(section, op);
        } catch (e) {
          const state = e instanceof ProfileConflict ? (e.state as SectionState<S> | undefined) : undefined;
          const revised = state && owner === currentScope() ? retry?.(state) : undefined;
          if (!revised) throw e;
          adopt(state!);
          reply = await operate(section, revised);
        }
        checkScope(owner);
        await settle(reply, owner).catch(() => (unread = true));
        checkScope(owner);
        return reply;
      } catch (e) {
        if (owner !== currentScope()) throw e;
        if ((e instanceof ProfileConflict || e instanceof ProfileExpired) && e.state) adopt(e.state as SectionState<S>);
        if (e instanceof ProfileUncertain) e.again = async () => {
          checkScope(owner);
          return store.run(e.body);
        };
        throw e;
      } finally {
        // An edit belongs to one account and grant set. Its answer shows, or the
        // server's state before it, or what showed before it.
        if (owner === scope && owner === currentScope() && --pending === 0) {
          if (latest && !unread) show(latest);
          else if (!latest) restore?.();
          restore = undefined;
        }
      }
    },
  };
  return store;
}
export type OwnedSectionStore<S extends OwnedSection = OwnedSection> = ReturnType<typeof ownedSection<S>>;
