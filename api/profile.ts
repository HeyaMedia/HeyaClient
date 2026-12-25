import { computed, signal, untracked } from "nsh";
import { ApiError, describe, failure, onLibraryChange, request, sessionVersion } from "./client";
import type { Schema } from "./client";
import { hydrate, type PageModel } from "./catalog";
import type { Album, Artist } from "../model";
import { type AccentName, isAccent } from "../theme";

export const subtitleStyles = ["None", "Outline", "Box"] as const;
export type SubtitleStyle = typeof subtitleStyles[number];
export const isSubtitleStyle = (v: unknown): v is SubtitleStyle => oneOf(v, ...subtitleStyles);

/** What the large banner on Home shows. */
export const homeBanners = ["mixed", "new", "for-you", "tonight", "music", "off"] as const;
export type HomeBanner = typeof homeBanners[number];

export interface ProfilePreferences {
  compactGrid: boolean;
  /** A named color, or any other as `#rrggbb`. */
  accent: AccentName;
  homeBanner: HomeBanner;
  surface: "dark" | "midnight" | "dim" | "light";
  reduceTransparency: boolean;
  corners: "rounded" | "square";
  motion: "system" | "reduced";
  ambient: boolean;
  ambientStrength: "soft" | "normal" | "strong";
  bannerTrailer: boolean;
  bannerHeight: "low" | "normal" | "tall";
  textScale: number;
  homeRows: { id: string; shown: boolean }[];
  audioLanguage: string;
  subtitles: string;
  subtitlesForeignOnly: boolean;
  /** "any", or kinds with commas between them, best first. */
  subtitleFormat: string;
  subtitleSize: "Small" | "Medium" | "Large";
  subtitleStyle: SubtitleStyle;
  autoplay: boolean;
  skipIntros: boolean;
  skipPreviews: boolean;
  radioStreams: boolean;
  preferredEdition: string;
  crossfade: number;
  normalize: boolean;
  loudnessMode: "track" | "album" | "auto";
  loudnessTarget: number;
  crossfeed: boolean;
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

export type ListeningProgress = Omit<Schema["ListeningProgress"], "kind" | "play_count"> & {
  kind: "track" | "audiobook" | "podcast_episode" | "episode";
  play_count?: number;
};

export type ListeningHistoryPage = Omit<Schema["ListeningHistory"], "entries" | "next"> & {
  entries: ListeningProgress[];
  next: string | null;
};

const profileTransport = {
  read: (section: ProfileSection, query?: { after: string; revision: string }) =>
    request("GET", "/v1/profile/{section}", { path: { section }, ...(query && { query }) }),
  change: (section: ProfileSection, body: Schema["Change"]) =>
    request("PATCH", "/v1/profile/{section}", { path: { section }, body }),
  history: (before?: string) => request("GET", "/v1/profile/history", { query: { before } }),
};
type Send = typeof profileTransport;

const invalidResponse = () => new ApiError("server", 0, "server");
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number";
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);
const oneOf = <T extends string>(value: unknown, ...choices: T[]): value is T =>
  choices.some((choice) => choice === value);

const preferenceChecks: Record<keyof ProfilePreferences, (value: unknown) => boolean> = {
  compactGrid: isBoolean,
  accent: isAccent,
  homeBanner: (v) => oneOf(v, ...homeBanners),
  surface: (v) => oneOf(v, "dark", "midnight", "dim", "light"),
  reduceTransparency: isBoolean,
  corners: (v) => oneOf(v, "rounded", "square"),
  motion: (v) => oneOf(v, "system", "reduced"),
  ambient: isBoolean,
  ambientStrength: (v) => oneOf(v, "soft", "normal", "strong"),
  bannerTrailer: isBoolean,
  bannerHeight: (v) => oneOf(v, "low", "normal", "tall"),
  textScale: isNumber,
  homeRows: (v) =>
    Array.isArray(v) && v.every((row) => isRecord(row) && isString(row.id) && isBoolean(row.shown)),
  audioLanguage: isString,
  subtitles: isString,
  subtitlesForeignOnly: isBoolean,
  subtitleFormat: (v) =>
    v === "any" ||
    isString(v) && v.split(",").every((kind) => oneOf(kind, "text", "styled", "image")),
  subtitleSize: (v) => oneOf(v, "Small", "Medium", "Large"),
  subtitleStyle: isSubtitleStyle,
  autoplay: isBoolean,
  skipIntros: isBoolean,
  skipPreviews: isBoolean,
  radioStreams: isBoolean,
  preferredEdition: isString,
  crossfade: isNumber,
  normalize: isBoolean,
  loudnessMode: (v) => oneOf(v, "track", "album", "auto"),
  loudnessTarget: isNumber,
  crossfeed: isBoolean,
  bass: isNumber,
  equalizer: (v) =>
    isRecord(v) && isBoolean(v.on) && isString(v.preset) &&
    Array.isArray(v.gains) && v.gains.every(isNumber),
  paperName: (v) => oneOf(v, "dark", "light", "sepia"),
  typeface: (v) => oneOf(v, "serif", "sans"),
  textSize: isNumber,
  leading: isNumber,
  flow: (v) => oneOf(v, "paged", "scroll"),
  fit: (v) => oneOf(v, "height", "width"),
  spread: (v) => oneOf(v, "single", "double"),
};

function isProfileEntries<S extends ProfileSection>(
  section: S,
  entries: Record<string, unknown>,
): entries is Record<string, unknown> & ProfileEntries<S> {
  switch (section) {
    case "preferences":
      // This object can contain preferences supported only by other clients.
      return Object.entries(preferenceChecks).every(([key, check]) =>
        !Object.hasOwn(entries, key) || check(entries[key])
      );
    case "saved":
    case "subscriptions":
      return Object.values(entries).every((value) => value === true);
    case "reactions":
      return Object.values(entries).every((value) => value === 1 || value === -1);
    case "book_bookmarks":
      return Object.values(entries).every((value) =>
        Array.isArray(value) &&
        value.every((mark) => isRecord(mark) && isNumber(mark.at) && isString(mark.label))
      );
    case "audio_bookmarks":
      return Object.values(entries).every((mark) =>
        isRecord(mark) && isString(mark.parent) &&
        isString(mark.item) && isString(mark.title) && isNumber(mark.at)
      );
  }
  return false;
}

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
export function createProfileSync(
  send: Send = profileTransport,
  version: () => number | ProfileScope = currentSession,
) {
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

  async function load<S extends ProfileSection>(
    section: S,
    bound: typeof session,
    first?: SectionPage,
  ): Promise<ProfileSnapshot<S>> {
    const known = bound.revisions.get(section);
    bound.revisions.delete(section);
    if (known !== undefined && first && newer(known, first.revision)) first = undefined;
    const { entries, revision } = await readPages(
      (query) => send.read(section, query),
      () => check(bound.version),
      first,
    );
    if (!isProfileEntries(section, entries)) throw invalidResponse();
    bound.revisions.set(section, revision);
    return { revision, entries };
  }

  return {
    read<S extends ProfileSection>(section: S, first?: SectionPage) {
      return inSection(section, (bound) => load(section, bound, first));
    },
    change<S extends ProfileSection>(section: S, changes: ProfileChange<S>) {
      return inSection(section, async (bound) => {
        const revision = bound.revisions.get(section);
        if (
          revision === undefined ||
          (changes.revision !== undefined && changes.revision !== revision)
        ) {
          throw conflict();
        }
        const { set, remove } = changes;
        if (Object.keys(set ?? {}).length || remove?.length) {
          // A failed or interrupted write requires a fresh read before another edit.
          bound.revisions.delete(section);
          await send.change(section, { revision, set: set && { ...set }, remove });
          check(bound.version);
        }
        return load(section, bound);
      });
    },
    async listeningHistory(before?: string): Promise<ListeningHistoryPage> {
      const expected = version();
      const history = await send.history(before);
      check(expected);
      const entries: ListeningProgress[] = [];
      for (const { kind, play_count, ...entry } of history.entries) {
        if (oneOf(kind, "track", "audiobook", "podcast_episode", "episode")) {
          entries.push({ ...entry, kind, ...(play_count == null ? {} : { play_count }) });
        }
      }
      return { entries, next: history.next ?? null };
    },
  };
}

export const accountProfile = createProfileSync();
export const profile = createProfileSync(profileTransport, currentScope);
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
        (page) => {
          if (active()) apply(page);
        },
        (error) => {
          if (active()) onError?.(error);
        },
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

// Lists, playlists, loved music and the queue belong to the server. Each edit
// is one operation (POST /v1/profile/{section}/ops). The server makes IDs,
// applies name rules, removes duplicates, orders, counts and limits, and its
// answer replaces the local copy. The change feed brings other devices' edits.
export type LovedSection = "loved" | "loved_albums" | "loved_artists";
export type OwnedSection = "lists" | "playlists" | LovedSection | "queue";
export interface ListEntry {
  name: string;
  items: string[];
  /** Visible titles. */
  count: number;
  /** A smart list has rules in place of items. */
  rules?: Schema["SmartRules"] | null;
  pinned?: number | null;
}
export interface PlaylistEntry {
  name: string;
  tracks: string[];
  /** Visible songs. */
  count: number;
  /** A smart playlist has rules in place of tracks. */
  rules?: Schema["SmartRules"];
  /** Its place among the pinned playlists, from 0. */
  pinned?: number;
  /** The address of its own cover. */
  cover?: string;
  description?: string;
  tags?: string[];
}
export type MusicSource = Schema["MusicSource"];

// Capture both guards when the listener acts. Never rebase an extension on
// a newer queue, even if the same track plays there.
export function musicExtension(source: MusicSource, current: string, revision: string) {
  return {
    op: "extend_music",
    source,
    expected_current: current,
    expected_revision: revision,
  } satisfies ProfileOperation;
}

export interface QueueEntry {
  has_more_songs?: boolean;
  can_extend_music?: boolean;
  shuffled?: boolean;
  continuation?: { source: "similar" | "history"; approximate: boolean; available: boolean };
  /** The guest DJ that adds songs, and the songs that the DJs added. */
  dj?: Schema["GuestDj"];
  dj_songs?: string[];
  items: string[];
  index: number;
  count: number;
  /** Where the current song waits, in milliseconds. A song keeps no place of its own. */
  position_ms?: number;
  purpose?: string;
}
export interface OwnedEntries {
  lists: Record<string, ListEntry>;
  playlists: Record<string, PlaylistEntry>;
  loved: Record<string, true>;
  loved_albums: Record<string, true>;
  loved_artists: Record<string, true>;
  queue: { active?: QueueEntry };
}

function isOwnedEntries<S extends OwnedSection>(
  section: S,
  entries: Record<string, unknown>,
): entries is Record<string, unknown> & OwnedEntries[S] {
  switch (section) {
    case "lists":
    case "playlists":
      return Object.values(entries).every((entry) =>
        isRecord(entry) && isString(entry.name) &&
        isNumber(entry.count) && strings(entry[section === "lists" ? "items" : "tracks"])
      );
    case "loved":
    case "loved_albums":
    case "loved_artists":
      return Object.values(entries).every((entry) => entry === true);
    case "queue": {
      const entry = entries.active;
      if (entry === undefined) return true;
      if (
        !isRecord(entry) || !strings(entry.items) || !isNumber(entry.index) ||
        !isNumber(entry.count)
      ) {
        return false;
      }
      const { purpose, continuation } = entry;
      return (entry.dj === undefined || isString(entry.dj)) &&
        (entry.dj_songs === undefined || strings(entry.dj_songs)) &&
        (purpose === undefined || isString(purpose)) &&
        (entry.position_ms === undefined || isNumber(entry.position_ms)) &&
        [entry.shuffled, entry.can_extend_music, entry.has_more_songs].every((v) =>
          v === undefined || isBoolean(v)
        ) &&
        (continuation === undefined || (isRecord(continuation) &&
          oneOf(continuation.source, "similar", "history") && isBoolean(continuation.approximate) &&
          isBoolean(continuation.available)));
    }
  }
  return false;
}

/** A whole section in the operations format, every page read. */
export interface SectionState<S extends OwnedSection = OwnedSection> {
  revision: string;
  entries: OwnedEntries[S];
  /** Loved music IDs, the most recent first. */
  order: string[];
  /** Total visible loved entries in the section. */
  count: number;
}
/** One page in the operations format, as the feed and the operations return it. */
export type SectionPage = Schema["ProfilePage"];
export type Feed = Schema["Feed"];

function isSectionPage(value: unknown): value is SectionPage {
  return isRecord(value) && isString(value.revision) && isRecord(value.entries) &&
    (value.next == null || isString(value.next)) &&
    (value.order == null || strings(value.order)) &&
    (value.count == null || isNumber(value.count));
}

function ownedState<S extends OwnedSection>(
  section: S,
  state?: SectionState,
): SectionState<S> | undefined {
  const entries = state?.entries;
  if (state && isRecord(entries) && isOwnedEntries(section, entries)) {
    return { ...state, entries };
  }
}

type OptionalOperationId<T> = T extends { op_id: string } ? Omit<T, "op_id"> & { op_id?: string }
  : never;
export type ProfileOperation = OptionalOperationId<Schema["Input"]>;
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

/** The server rejected the operation timestamp. `state` is the section now, when it could be read. */
export class ProfileExpired<S extends OwnedSection = OwnedSection> extends ApiError {
  constructor(readonly state?: SectionState<S>) {
    super("server", 410, "operation_expired");
    this.message = "The server could not confirm this edit. Check the result and try again.";
  }
}

/** The server did not confirm an edit it may have applied. For collection
 * creation, `again` uses the same ID to recover the existing collection. */
export class ProfileUncertain extends ApiError {
  again?: () => Promise<unknown>;
  constructor(
    cause: ApiError,
    /** The request, with its `op_id`. */
    readonly body: Schema["Input"],
  ) {
    super(cause.kind, cause.status, cause.code, cause.detail);
    this.message = "The server did not confirm this change. It may already be saved.";
  }
}

/** Whether decimal revision `a` comes after `b`. */
export const newer = (
  a: string,
  b: string,
) => (a.length === b.length ? a > b : a.length > b.length);

// Operation IDs are UUIDv7: their time comes from the server's clock, since
// the device's can be wrong. Ops and feed answers carry `server_time`.
let clockOffset = 0;
/** Notes the server's time from an answer, to correct the device's clock. */
export function noteServerTime(value: unknown) {
  const time = typeof value === "number"
    ? (value < 1e12 ? value * 1000 : value)
    : typeof value === "string"
    ? Date.parse(value)
    : NaN;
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
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)]
    .join("-");
}

async function readPages(
  read: (query?: { after: string; revision: string }) => Promise<SectionPage>,
  check: () => void,
  first?: SectionPage,
) {
  for (let attempt = 0;; attempt++) {
    check();
    const head = first ?? await read();
    first = undefined;
    check();
    const { revision } = head;
    const entries: Record<string, unknown> = Object.assign(Object.create(null), head.entries);
    const order = [...(head.order ?? [])];
    const seen = new Set<string>();
    try {
      let after = head.next;
      while (after) {
        if (seen.has(after)) throw invalidResponse();
        seen.add(after);
        const page = await read({ after, revision });
        check();
        if (page.revision !== revision) throw conflict();
        Object.assign(entries, page.entries);
        order.push(...(page.order ?? []));
        after = page.next;
      }
      return { revision, entries, order, count: head.count ?? 0 };
    } catch (e) {
      check();
      // An account write invalidated the remaining pages. Restart once.
      if (failure(e).status !== 409 || attempt > 0) throw e;
    }
  }
}

/** Reads the rest of a section after `first`, or all of it, in the operations format. */
export async function readSection<S extends OwnedSection>(
  section: S,
  first?: SectionPage,
): Promise<SectionState<S>> {
  const expected = currentScope();
  const state = await readPages(
    (query) =>
      request("GET", "/v1/profile/{section}", {
        path: { section },
        query: { format: "operations", limit: 50, ...query },
      }),
    () => checkScope(expected),
    first,
  );
  const { entries } = state;
  if (!isOwnedEntries(section, entries)) throw invalidResponse();
  return { ...state, entries };
}

export interface LovedPageQuery {
  limit?: number;
  after?: string;
  revision?: string;
}

export interface LovedPage<T> {
  revision: string;
  /** Profile membership in newest-first order. */
  ids: string[];
  /** Catalog cards in membership order. Media hidden since the profile read is omitted. */
  items: T[];
  next: string | null;
  count: number;
}

async function readLovedPage<T>(
  section: "loved_albums" | "loved_artists",
  select: (model: PageModel) => T[],
  query?: LovedPageQuery,
): Promise<LovedPage<T>> {
  const expected = currentScope();
  const page = await request("GET", "/v1/profile/{section}", { path: { section }, query });
  checkScope(expected);
  if (!isSectionPage(page) || !page.order || page.count == null) throw invalidResponse();
  const items = page.order.length ? select(await hydrate(page.order)) : [];
  checkScope(expected);
  return {
    revision: page.revision,
    ids: page.order,
    items,
    next: page.next ?? null,
    count: page.count,
  };
}

/** Read one server page. For the next page, send `after: next` and its `revision`. */
export function readLovedAlbums(
  query?: LovedPageQuery,
): Promise<LovedPage<{ artist: Artist; album: Album }>> {
  return readLovedPage("loved_albums", (model) => model.albumsOn("results"), query);
}

/** Read one server page. For the next page, send `after: next` and its `revision`. */
export function readLovedArtists(query?: LovedPageQuery): Promise<LovedPage<Artist>> {
  return readLovedPage("loved_artists", (model) => {
    const artists = new Map(model.music.map((artist) => [artist.id, artist]));
    return (model.page?.shelves.results ?? []).flatMap((id) => artists.get(id) ?? []);
  }, query);
}

const transient = (e: ApiError) => e.status === 0 || e.status >= 500;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const chains = { session: -1, sections: new Map<OwnedSection, Promise<unknown>>() };
/** An operation's answer: its first page of the section, before the rest is read. */
export interface OpReply<S extends OwnedSection = OwnedSection>
  extends Omit<Schema["Applied"], "state" | "section"> {
  section: S;
  page: SectionPage;
  /** The request, with its `op_id`. */
  body: Schema["Input"];
}

/** Sends one operation after the section's earlier ones. `op` can read
 * the latest state when its turn comes, for a guard. Collection creation
 * can repeat its `op_id` to recover an existing collection. */
export function operate<S extends OwnedSection>(
  section: S,
  op: ProfileOperation | (() => ProfileOperation),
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
    const repeated = typeof fields.op_id === "string";
    let body: Schema["Input"] = { ...fields, op_id: fields.op_id ?? opId() };
    for (let attempt = 0;; attempt++) {
      try {
        const answer = await request("POST", "/v1/profile/{section}/ops", {
          path: { section },
          body,
        });
        checkScope(expected);
        if (answer.section !== section) throw invalidResponse();
        noteServerTime(answer.server_time);
        const { state, ...rest } = answer;
        return { ...rest, section, page: state, body };
      } catch (e) {
        checkScope(expected);
        const error = failure(e);
        if (error.status === 409 && error.code === "conflict") {
          const { state: page, reason, server_time } = error.detail;
          noteServerTime(server_time);
          const first = reason === "target_changed" && isSectionPage(page) ? page : undefined;
          const state = await readSection(section, first).catch(() => undefined);
          checkScope(expected);
          throw new ProfileConflict(state, typeof reason === "string" ? reason : "");
        }
        if (error.status === 410 && error.code === "operation_expired") {
          noteServerTime(error.detail.server_time);
          // The first request was rejected before applying. Correct its timestamp once.
          if (attempt === 0 && !repeated) {
            body = { ...fields, op_id: opId() };
            continue;
          }
          const state = await readSection(section).catch(() => undefined);
          checkScope(expected);
          throw new ProfileExpired(state);
        }
        if (!transient(error)) throw error;
        if (body.op !== "create" || attempt > 0 || repeated) {
          throw new ProfileUncertain(error, body);
        }
        await pause(300 + Math.random() * 200);
        checkScope(expected);
      }
    }
  });
  chains.sections.set(section, run);
  return run;
}

/** Reads the current first page of every account profile section. */
/** Every section, or none when nothing changed since the answer that had this cursor. */
export async function readChanges(since?: string): Promise<Feed> {
  const expected = currentScope();
  const feed = await request("GET", "/v1/profile/changes", { query: { since } });
  checkScope(expected);
  if (
    typeof feed?.cursor !== "string" || !isRecord(feed.sections) ||
    !Object.values(feed.sections).every(isSectionPage)
  ) {
    throw invalidResponse();
  }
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
  let waiting: (() => void)[] = [];
  const rest = () => {
    const done = waiting;
    waiting = [];
    for (const go of done) go();
  };
  function fresh() {
    const now = currentScope();
    if (scope === now) return;
    scope = now;
    latest = undefined;
    pending = 0;
    restore = undefined;
    reading = undefined;
    rest();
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
  // the affected entry or the newest loved items. Another
  // device's edit in between, or an unknown start, needs a full read.
  function patched(reply: OpReply<S>): SectionState<S> | undefined {
    const page = reply.page;
    if (!page.next) {
      if (!isOwnedEntries(section, page.entries)) return;
      return {
        revision: page.revision,
        entries: page.entries,
        order: page.order ?? [],
        count: page.count ?? 0,
      };
    }
    if (!latest || page.revision !== reply.applied_revision) return;
    const step = Number(page.revision) - Number(latest.revision);
    if (step !== (reply.unchanged ? 0 : 1)) return;
    if (oneOf(section, "loved", "loved_albums", "loved_artists")) {
      const head = page.order ?? [];
      const removed = reply.body.op === "remove" ? String(reply.body.item) : "";
      const order = [...head, ...latest.order.filter((id) => !head.includes(id) && id !== removed)];
      if (order.length !== page.count) return;
      const entries: Record<string, unknown> = Object.fromEntries(order.map((id) => [id, true]));
      if (!isOwnedEntries(section, entries)) return;
      return {
        revision: page.revision,
        entries,
        order,
        count: order.length,
      };
    }
    if (!reply.id) return;
    const entries: Record<string, unknown> = { ...latest.entries };
    if (reply.entry) entries[reply.id] = reply.entry;
    else delete entries[reply.id];
    if (!isOwnedEntries(section, entries)) return;
    return { ...latest, revision: page.revision, entries };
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
    /** Resolves once no edit is on its way. */
    settled: () => {
      fresh();
      return pending ? new Promise<void>((done) => waiting.push(done)) : Promise.resolve();
    },
    /** Sends `op`. `optimistic` shows the edit at once; the server's answer
     * replaces it. After a conflict, `retry` reviews the new state and
     * returns a revised operation, or nothing to give up. An unconfirmed
     * create operation can recover its result with the error's `again`. */
    async run(
      op: ProfileOperation | (() => ProfileOperation),
      optimistic?: () => void,
      retry?: (state: SectionState<S>) => ProfileOperation | undefined,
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
          const state = e instanceof ProfileConflict ? ownedState(section, e.state) : undefined;
          if (!state || owner !== currentScope()) throw e;
          adopt(state);
          const revised = retry?.(latest ?? state);
          if (!revised) throw e;
          reply = await operate(section, revised);
        }
        checkScope(owner);
        await settle(reply, owner).catch(() => (unread = true));
        checkScope(owner);
        return reply;
      } catch (e) {
        if (owner !== currentScope()) throw e;
        if (e instanceof ProfileConflict || e instanceof ProfileExpired) {
          const state = ownedState(section, e.state);
          if (state) adopt(state);
        }
        if (e instanceof ProfileUncertain) {
          const state = await readSection(section).catch(() => undefined);
          if (owner !== currentScope()) throw e;
          if (state) adopt(state);
          if (e.body.op === "create") {
            e.again = async () => {
              checkScope(owner);
              return store.run(e.body);
            };
          }
        }
        throw e;
      } finally {
        // An edit belongs to one account and grant set. Its answer shows, or the
        // server's state before it, or what showed before it.
        if (owner === scope && owner === currentScope() && --pending === 0) {
          if (latest && !unread) show(latest);
          else if (!latest) restore?.();
          restore = undefined;
          rest();
        }
      }
    },
  };
  return store;
}
export type OwnedSectionStore<S extends OwnedSection = OwnedSection> = ReturnType<
  typeof ownedSection<S>
>;
