// One foreground stream per signed-in app.
import { isRecord as record } from "./record";
import { batch, computed, effect, lifecycle, signal, untracked, wakeCount } from "nsh";
import {
  carryReports,
  failure,
  openEventSocket,
  openEventStream,
  request,
  type Schema,
  server,
  sessionVersion,
  signedIn,
  way,
} from "./client";
import { listening, players, receiveCommand, type Received, type RemotePlayer } from "./players";

const activityCategories = ["scan", "matching", "audio", "intro", "job"] as const;
const activityStates = [
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
  "interrupted",
] as const;
const activityMetrics = [
  "files_seen",
  "done",
  "total",
  "pending",
  "catalog_items",
  "remaining_seconds",
  "rate_per_minute",
] as const;
const activityCountKeys = [
  "processed",
  "added",
  "changed",
  "missing",
  "reused",
  "detected",
  "failed",
] as const;

export interface AdminActivity
  extends Partial<Record<typeof activityMetrics[number], number | null>> {
  id: string;
  kind: string;
  category: typeof activityCategories[number];
  state: typeof activityStates[number];
  library_id: string | null;
  started_at: string | null;
  finished_at: string | null;
  counts: Record<typeof activityCountKeys[number], number> | null;
  /** Such as listing, inspecting or matching. Newer servers can add phases. */
  phase?: string | null;
  /** What the job is working on: "Wings (1990)", with `detail` "Season 06". */
  current?: string | null;
  detail?: string | null;
  /** What `done` and `total` count, such as files or folders. */
  unit?: string | null;
  waiting_for?: string | null;
  /** When a job that waits for a time goes on. */
  resumes_at?: string | null;
  error_code?: string | null;
}

const emptyActivity: readonly AdminActivity[] = [];
const activity = signal<{ active: AdminActivity[]; recent: AdminActivity[] } | undefined>();
const socketState = signal<"connecting" | "live" | "disconnected">("disconnected");
export const adminActivity = computed(() => activity()?.active ?? emptyActivity);
export const recentAdminActivity = computed(() => activity()?.recent ?? emptyActivity);
export const adminActivityStatus = computed(() => activity() ? socketState() : "idle");
export const eventStreamLive = computed(() => socketState() === "live");
/** The open web socket tells of each change of the profile. Older servers tell only of some. */
export const profileEventsLive = signal(false);
/** What the server said it would tell on this connection. Older servers say nothing. */
let tells: readonly string[] = [];
/** The same as a signal, for the messages that take the place of a timer. */
const offered = signal<readonly string[]>([]);
/** The server sends what an open page looks at. */
export const sendsLooks = computed(() => offered().includes("look"));
let speak: ((message: object) => void) | undefined;
const LOOKS = 16;
type State = { status: number; value?: unknown };
const looks = new Map<string, Set<(state: State) => void>>();
let sayTimer: ReturnType<typeof setTimeout> | undefined;
let said = "[]";
/** Names what the open pages show. Nobody sees them while the app is in the background. */
function sayLooks() {
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => {
    if (!speak || !untracked(sendsLooks)) return;
    const at = untracked(lifecycle) === "background" ? [] : [...looks.keys()].slice(0, LOOKS);
    const list = JSON.stringify(at);
    if (list === said) return;
    said = list;
    speak({ type: "look", at });
  }, 50);
}
/** Gets the answer of an address each time it differs, until the returned function is called. */
export function look(address: string, tell: (state: State) => void) {
  let set = looks.get(address);
  if (!set) looks.set(address, set = new Set());
  set.add(tell);
  sayLooks();
  return () => {
    set.delete(tell);
    if (!set.size && looks.get(address) === set) looks.delete(address);
    sayLooks();
  };
}
/** The server says when a setting, a job or a library changed. */
export const tellsChanges = computed(() => offered().includes("changed"));
/** It also says so for what this account changed outside Administration. */
export const tellsOwnChanges = computed(() => offered().includes("changed_own"));
const writes = new Set<(of: readonly string[]) => void>();
/** Hears the addresses that somebody wrote to under /v1/admin, or this account elsewhere. */
export function onWritten(listener: (of: readonly string[]) => void) {
  writes.add(listener);
  return () => {
    writes.delete(listener);
  };
}

type Call = { path: string; body: unknown };
type Answer = { status: number; value?: unknown };
const ANSWER_WITHIN = 5000;
const CATCH_UP = 30_000;
const calls: { call: Call; done: (answer: Answer | undefined) => void }[] = [];
let callTimer: ReturnType<typeof setTimeout> | undefined;
let messages = 0;
const waiting = new Map<number, (answers?: Answer[]) => void>();
const companions = new Set<() => void>();
/** Called before a message goes out, to add what would soon need a message of its own. */
export function onTelling(add: () => void) {
  companions.add(add);
  return () => {
    companions.delete(add);
  };
}
/**
 * Sends a report over the open connection, together with the others of this moment. Undefined when
 * there is no such connection or no answer in time: the same report then goes by HTTP. The server
 * takes a report twice without harm.
 */
function tell(path: string, body: unknown): Promise<Answer | undefined> {
  if (!speak || !untracked(offered).includes("tell")) return Promise.resolve(undefined);
  return new Promise((done) => {
    calls.push({ call: { path, body }, done });
    callTimer ??= setTimeout(sendCalls, 50);
  });
}
carryReports(tell);
/** Reports go over the connection. Then it also shows that this player is still there. */
export const carriesReports = computed(() => offered().includes("tell"));
function sendCalls() {
  for (const add of [...companions]) add();
  clearTimeout(callTimer);
  callTimer = undefined;
  while (calls.length) {
    const batch = calls.splice(0, 8);
    const id = ++messages;
    const settle = (answers?: Answer[]) => {
      if (!waiting.delete(id)) return;
      clearTimeout(late);
      batch.forEach(({ done }, i) => done(answers?.[i]));
    };
    const late = setTimeout(settle, ANSWER_WITHIN);
    waiting.set(id, settle);
    if (speak) speak({ type: "tell", id, calls: batch.map(({ call }) => call) });
    else settle();
  }
}
/** The connection is gone, and with it the answers. */
function silence() {
  speak = undefined;
  said = "[]";
  tells = [];
  if (untracked(offered).length) offered.set([]);
  if (calls.length) sendCalls();
  for (const settle of [...waiting.values()]) settle();
}
/** How long a player may wait until it asks again whether its playback is still allowed. A server
 * that sends `marks` also tells when a right was taken away, so nobody asks it. An older one tells
 * only of the other ends. Without a connection nobody tells of anything. */
export const playbackCheck = () =>
  tells.includes("marks")
    ? Infinity
    : tells.includes("changed")
    ? 300_000
    : tells.includes("playback_ended")
    ? 60_000
    : 10_000;
const doubtListeners = new Set<(playback?: string, reason?: string) => void>();
/** Hears when a playback has to be checked now: the one the server says has ended, or any one
 * after messages may have been missed or the rights changed. The check itself decides. */
export function onPlaybackDoubt(listener: (playback?: string, reason?: string) => void) {
  doubtListeners.add(listener);
  return () => {
    doubtListeners.delete(listener);
  };
}
const doubt = (playback?: string, reason?: string) => {
  for (const listener of [...doubtListeners]) listener(playback, reason);
};

export type CatalogAddition = {
  id: string;
  library_id: string;
  parent_id: string | null;
  kind: string;
  added_at: string;
};
type Snapshot = {
  library: string;
  profile: string;
  jobs: string | null;
  admin: string | null;
  items_added?: CatalogAddition[];
};
export type Change = {
  library: boolean;
  profile: boolean;
  /** A play was recorded, or removed from the history. */
  history?: boolean;
  jobs: boolean;
  admin: boolean;
  demoted: boolean;
  browse?: BrowseEvent;
  scope?: boolean;
  gap?: boolean;
  added: readonly CatalogAddition[];
};
const unchanged: Change = {
  library: false,
  profile: false,
  jobs: false,
  admin: false,
  demoted: false,
  added: [],
};

const sections = ["home", "movies", "tv", "anime", "music", "books", "audiobooks"] as const;
export type CatalogSection = typeof sections[number];
const kinds = [
  "movie",
  "series",
  "season",
  "episode",
  "artist",
  "album",
  "track",
  "book",
  "audiobook",
] as const;
export type CatalogKind = typeof kinds[number];

interface MediaChange {
  id: string;
  library_id: string;
  kind: CatalogKind;
}
interface CatalogChange extends MediaChange {
  op: "add" | "update" | "remove";
  parent_id: string | null;
  previous_parent_id: string | null;
  sections: CatalogSection[];
}
export interface WatchChange extends MediaChange {
  position: number | null;
  finished: boolean;
  continue_hidden: boolean;
}
interface UpNext {
  series_id: string;
  episode_id: string | null;
  library_id?: string | null;
}
export type BrowseEvent =
  | { type: "catalog"; changes: CatalogChange[] }
  | { type: "watch"; changes: WatchChange[]; up_next: UpNext[] };
/** A followed show with episodes that just arrived. */
export interface ArrivedShow {
  id: string;
  title: string;
  image_url?: string | null;
  count: number;
  episodes: { id: string; title: string }[];
}
/** The episodes that the latest reading of the feeds found. */
export const podcastNews = signal<{ shows: ArrivedShow[] } | undefined>(undefined);
/** Grows when events may have been missed. */
export const podcastSync = signal(0);
const arrivedShow = (value: unknown): value is ArrivedShow =>
  record(value) && typeof value.id === "string" && typeof value.title === "string" &&
  typeof value.count === "number" && Array.isArray(value.episodes) &&
  value.episodes.every((e) => record(e) && typeof e.title === "string");
/** One text for each part of what the account can see. An equal one means that nothing changed. */
type Marks = Record<string, string>;
const marksOf = (value: unknown): Marks | undefined =>
  record(value) && Object.values(value).every((mark) => typeof mark === "string")
    ? value as Marks
    : undefined;
type SocketEvent =
  | BrowseEvent
  | {
    type: "resync";
    reason: "connected" | "gap" | "scope_changed";
    tells?: string[];
    only?: string[];
    marks?: Marks;
  }
  | { type: "marks"; marks: Marks }
  | { type: "playback_ended"; playback_id: string; reason?: "paused_too_long" }
  | { type: "activity"; active: AdminActivity[]; recent: AdminActivity[] }
  | { type: "state"; of: string; status: number; value?: unknown }
  | { type: "told"; id: number; answers: Answer[] }
  | { type: "changed"; of: string[] }
  | { type: "queue" }
  | { type: "profile"; sections: Record<string, number>; edit_revision: string }
  | { type: "podcasts"; shows: ArrivedShow[] }
  | { type: "players"; players: Omit<RemotePlayer, "at">[] }
  | { type: "command"; command: Received }
  | { type: "song_measured"; item_id: string; file_id: string }
  | AssistantEvent
  | RoomEvent;
/** What the server tells about parties. notes/ROOMS-API.md names when. */
export type RoomEvent =
  | { type: "room"; room: Schema["Room"] }
  | { type: "room_member"; room_id: string; member: Schema["RoomMember"] }
  | { type: "room_items"; room_id: string; revision: number }
  | { type: "room_message"; room_id: string; message: Schema["RoomMessage"] }
  | { type: "room_message_removed"; room_id: string; id: number }
  | { type: "room_invitation"; invitation: Schema["RoomInvitation"] }
  | { type: "room_invitation_gone"; room_id: string }
  | { type: "room_ended"; room_id: string; reason: "ended" | "removed" | "empty" };
const roomListeners = new Set<(event: RoomEvent | "missed") => void>();
/** `missed`: events may have been lost, so the party is to be read again. */
export function onRoomEvent(listener: (event: RoomEvent | "missed") => void) {
  roomListeners.add(listener);
  return () => {
    roomListeners.delete(listener);
  };
}
const tellRooms = (event: RoomEvent | "missed") => {
  for (const listener of [...roomListeners]) listener(event);
};

const itemKinds = [
  "song",
  "album",
  "artist",
  "playlist",
  "film",
  "show",
  "season",
  "episode",
] as const;
export type AssistantItem = { kind: typeof itemKinds[number]; id: string };
/** A piece of an answer of the assistant. */
export type AssistantPart =
  | { kind: "text"; text: string }
  | { kind: "looking"; tool: string }
  | { kind: "found"; items: AssistantItem[] }
  | { kind: "proposal"; name: string; song_ids: string[]; why: string }
  | { kind: "watch"; result: Schema["WatchAnswer"] }
  | { kind: "finished" }
  | { kind: "stopped" }
  | { kind: "failed"; code: string };
export type AssistantEvent = {
  type: "assistant";
  answer_id: string;
  conversation_id: string;
  number: number;
  part: AssistantPart;
};
const assistantListeners = new Set<(event: AssistantEvent | "missed") => void>();
/** `missed`: parts may have been lost, so a running answer is to be read again. */
export function onAssistant(listener: (event: AssistantEvent | "missed") => void) {
  assistantListeners.add(listener);
  return () => {
    assistantListeners.delete(listener);
  };
}
const tellAssistant = (event: AssistantEvent | "missed") => {
  for (const listener of [...assistantListeners]) listener(event);
};

const songListeners = new Set<(item: string, file: string) => void>();
/** Hears of a song that this account asked for, once its volume or its edges are measured. */
export function onSongMeasured(listener: (item: string, file: string) => void) {
  songListeners.add(listener);
  return () => {
    songListeners.delete(listener);
  };
}

const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  values.some((choice) => choice === value);
const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const nullableId = (value: unknown) => value === null || uuid(value);
const nullableText = (value: unknown) => value === null || typeof value === "string";
const whole = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const mediaChange = (row: unknown): row is MediaChange & Record<string, unknown> =>
  record(row) && uuid(row.id) && uuid(row.library_id) && oneOf(kinds, row.kind);
const catalogChange = (row: unknown): row is CatalogChange =>
  mediaChange(row) && oneOf(["add", "update", "remove"], row.op) && nullableId(row.parent_id) &&
  nullableId(row.previous_parent_id) && Array.isArray(row.sections) && row.sections.length > 0 &&
  row.sections.length <= sections.length && row.sections.every((section) =>
    oneOf(sections, section)
  );
const watchChange = (row: unknown): row is WatchChange =>
  mediaChange(row) && (row.position === null || whole(row.position)) &&
  typeof row.finished === "boolean" && typeof row.continue_hidden === "boolean";
const upNext = (row: unknown): row is UpNext =>
  record(row) && uuid(row.series_id) && nullableId(row.episode_id) &&
  (row.library_id === undefined || nullableId(row.library_id));
const token = (value: unknown) => typeof value === "string" && /^[a-z][a-z_]{0,31}$/.test(value);
// Folder names only: no separators, control or direction characters.
const folderLabel = (value: unknown) =>
  value == null ||
  typeof value === "string" && value.length <= 200 && !/[/\\\p{Cc}\p{Bidi_Control}]/u.test(value);
function activityEntry(row: unknown): row is AdminActivity {
  if (!record(row)) return false;
  const { counts, phase, current, detail, unit, waiting_for, resumes_at, error_code } = row;
  return typeof row.id === "string" && typeof row.kind === "string" &&
    oneOf(activityCategories, row.category) && oneOf(activityStates, row.state) &&
    nullableId(row.library_id) && nullableText(row.started_at) && nullableText(row.finished_at) &&
    (counts === null || record(counts) && activityCountKeys.every((key) => whole(counts[key]))) &&
    activityMetrics.every((key) => row[key] == null || whole(row[key])) &&
    (phase == null || token(phase)) &&
    folderLabel(current) && folderLabel(detail) &&
    (unit == null || token(unit)) &&
    (waiting_for == null || uuid(waiting_for)) &&
    (resumes_at == null || typeof resumes_at === "string") &&
    (error_code == null ||
      typeof error_code === "string" && /^[a-z][a-z0-9_]{0,47}$/.test(error_code));
}
const level = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= 1;
const playerRow = (row: unknown): row is Omit<RemotePlayer, "at"> =>
  record(row) && uuid(row.id) && typeof row.this === "boolean" && level(row.volume) &&
  (row.name == null || typeof row.name === "string") && (row.item == null || uuid(row.item)) &&
  (row.position_ms === undefined || whole(row.position_ms)) &&
  (row.duration_ms == null || whole(row.duration_ms)) &&
  (row.paused === undefined || typeof row.paused === "boolean") &&
  (row.kind === undefined || typeof row.kind === "string") &&
  (row.model == null || typeof row.model === "string") &&
  (row.video === undefined || typeof row.video === "boolean") &&
  (row.state === undefined || typeof row.state === "string");
function playerCommand(value: Record<string, unknown>): Received | undefined {
  const { command, position_ms, level: volume, item, text, from } = value;
  switch (command) {
    case "play":
    case "pause":
    case "next":
    case "previous":
    case "stop":
      return { command };
    case "seek":
      return whole(position_ms) ? { command, position_ms } : undefined;
    case "start":
      return { command, position_ms: whole(position_ms) ? position_ms : undefined };
    case "volume":
      return level(volume) ? { command, level: volume } : undefined;
    case "select":
      return uuid(item) ? { command, item } : undefined;
    case "message":
      return typeof text === "string" && text.length <= 600 && typeof from === "string"
        ? { command, text, from }
        : undefined;
  }
}
const roomMember = (row: unknown) =>
  record(row) && uuid(row.id) && typeof row.name === "string" && typeof row.ready === "boolean";
const roomShape = (row: unknown) =>
  record(row) && uuid(row.id) && typeof row.name === "string" && whole(row.revision) &&
  Array.isArray(row.members) && row.members.every(roomMember) && record(row.state) &&
  typeof row.state.playing === "boolean" && whole(row.state.place_ms) && whole(row.state.at);
function roomEvent(value: Record<string, unknown>): boolean {
  switch (value.type) {
    case "room":
      return roomShape(value.room);
    case "room_member":
      return uuid(value.room_id) && roomMember(value.member);
    case "room_items":
      return uuid(value.room_id) && whole(value.revision);
    case "room_message":
      return uuid(value.room_id) && record(value.message) && whole(value.message.id) &&
        uuid(value.message.account_id) && typeof value.message.text === "string";
    case "room_message_removed":
      return uuid(value.room_id) && whole(value.id);
    case "room_invitation":
      return record(value.invitation) && uuid(value.invitation.room_id) &&
        Array.isArray(value.invitation.people);
    case "room_invitation_gone":
      return uuid(value.room_id);
    case "room_ended":
      return uuid(value.room_id) && oneOf(["ended", "removed", "empty"], value.reason);
  }
  return false;
}
/** A part, or undefined for one that this app does not know yet. */
const watchCredit = (row: unknown): row is Schema["WatchCredit"] =>
  record(row) && typeof row.id === "string" && typeof row.title === "string";
const watchPerson = (row: unknown): row is Schema["WatchPerson"] =>
  record(row) && typeof row.id === "string" && typeof row.name === "string" &&
  (row.role === undefined || nullableText(row.role)) &&
  (row.photo === undefined || nullableText(row.photo)) &&
  (row.titles === undefined || Array.isArray(row.titles) && row.titles.every(watchCredit));
const watchResult = (row: unknown): row is Schema["WatchAnswer"] =>
  record(row) && typeof row.status === "string" &&
  (row.title === undefined || nullableText(row.title)) &&
  (row.year === undefined || row.year === null || whole(row.year)) &&
  (row.lines === undefined || Array.isArray(row.lines) &&
      row.lines.every((line) => typeof line === "string")) &&
  (row.people === undefined || Array.isArray(row.people) && row.people.every(watchPerson));

function assistantPart(part: unknown): AssistantPart | undefined {
  if (!record(part)) return undefined;
  switch (part.kind) {
    case "watch":
      return watchResult(part.result) ? { kind: "watch", result: part.result } : undefined;
    case "text":
      return typeof part.text === "string" ? { kind: "text", text: part.text } : undefined;
    case "looking":
      return { kind: "looking", tool: typeof part.tool === "string" ? part.tool : "" };
    case "found":
      return Array.isArray(part.items)
        ? {
          kind: "found",
          items: part.items.filter((item): item is AssistantItem =>
            record(item) && typeof item.id === "string" && oneOf(itemKinds, item.kind)
          ),
        }
        : undefined;
    case "proposal":
      return typeof part.name === "string" && Array.isArray(part.song_ids)
        ? {
          kind: "proposal",
          name: part.name,
          song_ids: part.song_ids.filter((id): id is string => typeof id === "string"),
          why: typeof part.why === "string" ? part.why : "",
        }
        : undefined;
    case "finished":
    case "stopped":
      return { kind: part.kind };
    case "failed":
      return { kind: "failed", code: typeof part.code === "string" ? part.code : "" };
  }
}
const rowsOf = <T>(value: unknown, check: (row: unknown) => row is T): value is T[] =>
  Array.isArray(value) && value.length <= 64 && value.every(check);

export function decodeSocket(frame: unknown): SocketEvent | undefined {
  if (typeof frame !== "string" || frame.length > 4 * 1024 * 1024) throw new Error("event_size");
  const value: unknown = JSON.parse(frame);
  if (!record(value)) throw new Error("event_format");
  switch (value.type) {
    case "resync":
      if (oneOf(["connected", "gap", "scope_changed"] as const, value.reason)) {
        const { reason, tells, only } = value;
        const words = (list: unknown) =>
          Array.isArray(list) ? list.filter((t): t is string => typeof t === "string") : undefined;
        const [told, missed, marks] = [words(tells), words(only), marksOf(value.marks)];
        return {
          type: "resync",
          reason,
          ...(told ? { tells: told } : {}),
          ...(missed?.length ? { only: missed } : {}),
          ...(marks ? { marks } : {}),
        };
      }
      break;
    case "marks": {
      const marks = marksOf(value.marks);
      if (marks) return { type: "marks", marks };
      break;
    }
    case "catalog":
      return rowsOf(value.changes, catalogChange)
        ? { type: "catalog", changes: value.changes }
        : { type: "resync", reason: "gap" };
    case "watch":
      return rowsOf(value.changes, watchChange) && rowsOf(value.up_next, upNext)
        ? { type: "watch", changes: value.changes, up_next: value.up_next }
        : { type: "resync", reason: "gap" };
    case "activity":
      if (rowsOf(value.active, activityEntry) && rowsOf(value.recent, activityEntry)) {
        return { type: "activity", active: value.active, recent: value.recent };
      }
      break;
    case "state":
      if (typeof value.of === "string" && whole(value.status)) {
        return { type: "state", of: value.of, status: value.status, value: value.value };
      }
      break;
    case "told":
      if (
        whole(value.id) &&
        rowsOf(value.answers, (row): row is Answer => record(row) && whole(row.status))
      ) return { type: "told", id: value.id, answers: value.answers };
      break;
    case "changed":
      if (rowsOf(value.of, (row): row is string => typeof row === "string")) {
        return { type: "changed", of: value.of };
      }
      break;
    case "queue":
      return { type: "queue" };
    // What changed in a part of the profile is read from the change feed.
    case "profile": {
      const { sections, edit_revision } = value;
      if (
        record(sections) && Object.values(sections).every((n) => typeof n === "number") &&
        typeof edit_revision === "string"
      ) {
        return {
          type: "profile",
          sections: sections as Record<string, number>,
          edit_revision,
        };
      }
      break;
    }
    case "podcasts":
      if (rowsOf(value.shows, arrivedShow)) return { type: "podcasts", shows: value.shows };
      break;
    case "players":
      if (rowsOf(value.players, playerRow)) return { type: "players", players: value.players };
      break;
    case "command": {
      const command = playerCommand(value);
      return command && { type: "command", command };
    }
    case "playback_ended":
      if (uuid(value.playback_id)) {
        return {
          type: "playback_ended",
          playback_id: value.playback_id,
          // Every other reason is found out by asking the server.
          ...(value.reason === "paused_too_long" ? { reason: value.reason } : {}),
        };
      }
      break;
    case "assistant": {
      const { answer_id, conversation_id, number } = value;
      if (typeof answer_id === "string" && typeof conversation_id === "string" && whole(number)) {
        // One of a newer server still counts, so that no gap seems to be there.
        const part = assistantPart(value.part) ?? { kind: "text", text: "" };
        return { type: "assistant", answer_id, conversation_id, number, part };
      }
      break;
    }
    case "song_measured": {
      const { item_id, file_id } = value;
      if (uuid(item_id) && uuid(file_id)) return { type: "song_measured", item_id, file_id };
      break;
    }
    case "room":
    case "room_member":
    case "room_items":
    case "room_message":
    case "room_message_removed":
    case "room_invitation":
    case "room_invitation_gone":
    case "room_ended":
      if (roomEvent(value)) return value as RoomEvent;
      break;
    default:
      return; // A newer server may add events this client does not use.
  }
  throw new Error("event_format");
}
const MAX_FRAME = 16384;
const listeners = new Set<(change: Change) => void>();
export function onRevision(listener: (change: Change) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function decode(frame: string): Snapshot | undefined {
  const lines = frame.split("\n");
  if (lines.every((line) => !line || line.startsWith(":"))) return;
  const data = lines.find((line) => line.startsWith("data:"));
  if (!data || !lines.some((line) => /^event:\s*revision$/.test(line))) {
    throw new Error("event_format");
  }
  const value = JSON.parse(data.slice(5)) as Snapshot;
  const marker = (v: unknown) => typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
  if (
    !marker(value.library) || !marker(value.profile) ||
    !(value.admin === null && value.jobs === null || marker(value.admin) && marker(value.jobs))
  ) {
    throw new Error("event_marker");
  }
  const id = (v: unknown) => typeof v === "string" && /^[a-f0-9-]{36}$/.test(v);
  if (
    value.items_added !== undefined &&
    (!Array.isArray(value.items_added) || value.items_added.length > 72 ||
      value.items_added.some((item) =>
        !item || !id(item.id) || !id(item.library_id) ||
        !(item.parent_id === null || id(item.parent_id)) || typeof item.kind !== "string" ||
        !/^[a-z][a-z_-]{0,31}$/.test(item.kind) || typeof item.added_at !== "string"
      ))
  ) {
    throw new Error("catalog_event");
  }
  return value;
}

let closeCurrent: (() => void) | undefined;
/** The state that this app has seen, also from connections before this one. */
let marks: Marks | undefined;
/** A new connection will say what changed while there was none. */
export const willCatchUp = () => !!marks;
export function keepEvents() {
  let previous: Snapshot | undefined;
  let version = -1;
  let endpoint = "";
  let needsSync = false;
  const foreground = computed(() => lifecycle() !== "background" || listening());
  effect(() => {
    lifecycle();
    sayLooks();
  });
  effect(() => {
    const epoch = sessionVersion();
    const base = server();
    // Another way to the same server: a new connection with the same marks.
    way();
    if (version !== epoch || endpoint !== base) {
      previous = undefined;
      needsSync = false;
      marks = undefined;
      // Writing a signal in an effect reruns the graph; only clear what is there.
      if (untracked(activity) !== undefined) activity.set(undefined);
      version = epoch;
      endpoint = base;
    }
    if (!signedIn() || !foreground()) return;
    wakeCount();
    closeCurrent?.();
    let active = true;
    let failures = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let socket: WebSocket | undefined;
    let handshake: ReturnType<typeof setTimeout> | undefined;
    let socketRetry: ReturnType<typeof setTimeout> | undefined;
    let socketFailures = 0;
    const valid = () =>
      active && epoch === untracked(sessionVersion) && base === untracked(server) &&
      untracked(signedIn) && untracked(foreground);
    function stopFallback() {
      clearTimeout(retry);
      retry = undefined;
      clearTimeout(watchdog);
      controller?.abort();
    }
    function stopSocket() {
      clearTimeout(handshake);
      if (!socket) return;
      const closing = socket;
      socket = undefined;
      profileEventsLive.set(false);
      silence();
      if (untracked(players).length) players.set([]);
      closing.onclose = null;
      closing.onerror = null;
      closing.onmessage = null;
      if (closing.readyState < 2) closing.close();
    }
    function close() {
      active = false;
      clearTimeout(socketRetry);
      clearTimeout(catching);
      stopSocket();
      stopFallback();
      socketState.set("disconnected");
      if (closeCurrent === close) closeCurrent = undefined;
    }
    closeCurrent = close;
    function emit(fields: Partial<Change>) {
      const change = { ...unchanged, ...fields };
      for (const listener of [...listeners]) {
        if (!valid()) return;
        listener(change);
      }
    }
    let caughtUp = 0;
    let catching: ReturnType<typeof setTimeout> | undefined;
    let titlesOnly = true;
    let titlesSince = 0;
    /** A scan can report a catalog gap every two seconds. Wait for a quiet interval, but not for
     * the end of a scan that takes hours.
     * Other gaps still catch up at once and then twice a minute at most. */
    function missed(titles: boolean) {
      if (titlesOnly) {
        titlesSince ||= Date.now();
        clearTimeout(catching);
        catching = undefined;
      }
      titlesOnly &&= titles;
      const quiet = Math.min(3000, titlesSince + CATCH_UP - Date.now());
      const wait = titlesOnly ? quiet : caughtUp + CATCH_UP - Date.now();
      catching ??= setTimeout(() => {
        catching = undefined;
        titlesSince = 0;
        if (!valid()) return;
        if (titlesOnly) return emit({ library: true });
        caughtUp = Date.now();
        titlesOnly = true;
        podcastSync.update((n) => n + 1);
        emit({ gap: true, profile: true });
        tellRooms("missed");
        tellAssistant("missed");
        doubt();
      }, Math.max(0, wait));
    }
    function connectSocket() {
      if (!valid()) return;
      socketState.set("connecting");
      let connected = false;
      let told: (SocketEvent & { type: "profile" }) | undefined;
      /** The own profile is the same as before this connection. */
      let ownKnown = false;
      function lost() {
        stopSocket();
        if (!valid()) return;
        socketState.set("disconnected");
        if (connected) doubt();
        needsSync = true;
        socketFailures = Math.min(socketFailures + 1, 6);
        const delay = Math.min(60000, 1000 * 2 ** socketFailures);
        socketRetry = setTimeout(connectSocket, delay * (0.8 + Math.random() * 0.4));
        if (!controller && retry === undefined) void connect();
      }
      try {
        const transport = openEventSocket();
        socket = transport;
        handshake = setTimeout(lost, 15000);
        transport.onclose = lost;
        transport.onerror = lost;
        transport.onmessage = ({ data }) => {
          if (!valid() || socket !== transport) return;
          let event: SocketEvent | undefined;
          try {
            event = decodeSocket(data);
            if (!connected && (event?.type !== "resync" || event.reason !== "connected")) {
              throw new Error("event_handshake");
            }
          } catch {
            lost();
            return;
          }
          if (!event) return;
          if (event.type === "resync") {
            const scope = event.reason === "scope_changed";
            const reconnect = !connected && needsSync;
            // A scan can change more titles than a message holds, every two seconds.
            if (connected && event.reason === "gap") {
              if (event.marks) marks = event.marks;
              missed(!!event.only?.every((part) => part === "catalog"));
              return;
            }
            // The parts that changed while there was no connection. Without marks it can be all.
            const known = reconnect ? marks : undefined;
            const differs = (part: string) => !known?.[part] || known[part] !== event.marks?.[part];
            const parts = Object.keys({ ...known, ...event.marks });
            const same = !!known?.catalog && !!known.profile && !parts.some(differs);
            const gap = event.reason === "gap" || (reconnect && !same);
            marks = event.marks;
            if (!connected) {
              clearTimeout(handshake);
              connected = true;
              needsSync = true;
              socketFailures = 0;
              stopFallback();
              previous = undefined;
            }
            if (gap && differs("podcasts")) podcastSync.update((n) => n + 1);
            const resetActivity = scope || reconnect;
            const checkRole = resetActivity && !same && !!untracked(activity);
            batch(() => {
              if (resetActivity) activity.set(undefined);
              socketState.set("live");
            });
            const own = differs("profile");
            ownKnown = !own;
            // Home shows titles with their progress, so both parts count for it.
            if (scope || (gap && (own || differs("catalog")))) {
              emit({ scope, gap, profile: own, history: own });
            } else if (gap) {
              const admin = differs("admin") || differs("own");
              emit({ admin, jobs: differs("jobs") });
            }
            if (differs("rooms")) tellRooms("missed");
            if (event.tells) {
              tells = event.tells;
              speak = (message) => {
                try {
                  if (socket === transport) transport.send(JSON.stringify(message));
                } catch {
                  // The connection is closing. Its end settles what waits.
                }
              };
              offered.set(event.tells);
              sayLooks();
            }
            // The first connection of a launch missed nothing. A playback has no mark.
            if (scope || gap || reconnect) doubt();
            if (checkRole) {
              void request("GET", "/v1/sessions/current").then((session) => {
                if (valid() && socket === transport && !session.admin && !untracked(activity)) {
                  emit({ demoted: true });
                }
              }).catch(() => undefined);
            }
          } else if (event.type === "marks") {
            marks = { ...marks, ...event.marks };
          } else if (event.type === "playback_ended") {
            doubt(event.playback_id, event.reason);
          } else if (event.type === "activity") {
            // Pages with work read it from here. Telling them of each step would make
            // every open page of the administration ask twice as often while a job runs.
            activity.set({ active: event.active, recent: event.recent });
          } else if (event.type === "state") {
            for (const tell of [...looks.get(event.of) ?? []]) tell(event);
          } else if (event.type === "told") {
            waiting.get(event.id)?.(event.answers);
          } else if (event.type === "changed") {
            for (const listener of [...writes]) listener(event.of);
          } else if (event.type === "queue") {
            emit({ profile: true });
          } else if (event.type === "profile") {
            const before = told;
            const now = told = event;
            profileEventsLive.set(true);
            const changed = (name: string) => before?.sections[name] !== now.sections[name];
            // Playback alone moves these two. The change feed has nothing to add to them.
            const others = before
              ? before.edit_revision !== now.edit_revision ||
                Object.keys({ ...before.sections, ...now.sections })
                  .some((name) => name !== "progress" && name !== "history" && changed(name))
              : !ownKnown;
            emit({ profile: others, history: !!before && changed("history") });
          } else if (event.type === "podcasts") {
            podcastNews.set({ shows: event.shows });
          } else if (event.type === "players") {
            const at = Date.now();
            players.set(event.players.map((player) => ({ ...player, at })));
          } else if (event.type === "command") {
            receiveCommand(event.command);
          } else if (event.type === "assistant") {
            tellAssistant(event);
          } else if (event.type === "song_measured") {
            for (const listener of [...songListeners]) listener(event.item_id, event.file_id);
          } else if (event.type !== "catalog" && event.type !== "watch") {
            tellRooms(event);
          } else {
            emit({ browse: event });
          }
        };
      } catch {
        lost();
      }
    }
    function receive(next: Snapshot) {
      const old = previous;
      previous = next;
      // Startup reads already own the first snapshot. Compare across reconnects,
      // including foreground returns, to collapse any missed changes into one read.
      const demoted = next.admin === null && (!!untracked(activity) || !!old?.admin);
      if (demoted) activity.set(undefined);
      if (!old && !demoted) return;
      const change: Change = {
        library: !!old && old.library !== next.library,
        profile: !!old && old.profile !== next.profile,
        jobs: !!old && old.jobs !== next.jobs,
        admin: !!old && old.admin !== next.admin,
        demoted,
        scope: demoted,
        added: next.items_added ?? [],
      };
      if (
        !change.library && !change.profile && !change.jobs && !change.admin && !demoted &&
        !change.added.length
      ) return;
      emit(change);
    }
    async function connect() {
      retry = undefined;
      if (!valid() || untracked(eventStreamLive)) return;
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
        if (controller === abort) controller = undefined;
        if (valid() && !untracked(eventStreamLive)) {
          failures = Date.now() - started > 45000 ? 0 : Math.min(failures + 1, 6);
          const delay = unavailable ? 300000 : Math.min(60000, 1000 * 2 ** failures);
          retry = setTimeout(connect, delay * (0.8 + Math.random() * 0.4));
        }
      }
    }
    // It says that it connects, which this effect does not depend on.
    untracked(connectSocket);
    return close;
  });
}
