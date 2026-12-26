// The party this account is in: who is there, what plays and what was said.
// Shapes and rules: notes/ROOMS-API.md and notes/ROOMS-DESIGN.md.
// Nothing of it shows until a source is set. The server's routes become one.
import { batch, computed, signal, untracked } from "nsh";
import { later, said, t } from "../i18n";
import type { Art } from "../model";

export interface Person {
  id: string;
  name: string;
  image_url: string | null;
}
export interface Member extends Person {
  you: boolean;
  state: "invited" | "here" | "away" | "apart";
  /** Has what plays now loaded. */
  ready: boolean;
  behind_ms: number;
  /** The party waited for them twice and goes on without them for a while. */
  catching_up?: boolean;
}
/** What plays, as this account may see it. */
export interface Shown {
  title: string;
  about: string;
  art?: Art;
  duration_ms: number;
  /** The title on the server, and whether it is a `track`, a `movie` or an `episode`. */
  id?: string;
  kind?: string;
}
/** Why this account cannot play the entry. `rights` tells nothing about the title. */
export type Lock = "rights" | "edition" | "streams" | "unavailable";
export interface RoomState {
  /** The entry of the queue, not the title: a title can stand in it twice. */
  entry: string | null;
  item: Shown | null;
  locked: Lock | null;
  /** The edition that the party plays. Only with `edition`. */
  edition: string | null;
  playing: boolean;
  /** The place that holds at `at`. */
  place_ms: number;
  at: number;
  waiting: { for: string[]; until: number } | null;
  /** The file to play. Without one, each file of the title is the right edition. */
  file_id?: string | null;
  /** What follows, to load it ahead. `at` is when it starts, if that is known. */
  next?: {
    entry: string;
    item: Shown | null;
    locked: Lock | null;
    file_id: string | null;
    at: number | null;
  } | null;
}
export interface Room {
  id: string;
  name: string;
  host_id: string | null;
  manager_id: string | null;
  revision: number;
  members: Member[];
  state: RoomState;
  item_count: number;
}
export const reactions = ["heart", "laugh", "wow", "sad", "clap", "fire"] as const;
export type Reaction = typeof reactions[number];
export const reactionPictures: Record<Reaction, string> = {
  heart: "❤️",
  laugh: "😂",
  wow: "😮",
  sad: "😢",
  clap: "👏",
  fire: "🔥",
};
export interface RoomMessage {
  id: number;
  account_id: string;
  kind: "text" | "reaction" | "action";
  text: string;
  entry: string | null;
  place_ms: number | null;
  sent_at: number;
}
export interface Invitation {
  room_id: string;
  name: string;
  by: Person | null;
  people: Person[];
}
export interface Said {
  kind: "text" | "reaction";
  text: string;
  entry: string | null;
  place_ms: number | null;
}

/** One title in the queue of a party. */
export interface Entry {
  id: string;
  item: Shown | null;
  locked: Lock | null;
  edition: string | null;
  file_id: string | null;
  added_by: string | null;
}
export interface Output {
  device_id: string;
  entry: string;
  ready: boolean;
  stalled: boolean;
  place_ms: number;
  at: number;
  delay_ms: number;
  apart?: boolean;
}

/** Where parties live: the server, or a sample of it in tests. */
export interface PartySource {
  /** The server's clock, in milliseconds since the epoch. */
  now: () => number;
  start: () => Promise<Room>;
  join: (room: string) => Promise<Room>;
  /** With the address that somebody sent, or only its last part. */
  joinLink: (link: string) => Promise<Room>;
  decline: (room: string) => Promise<void>;
  leave: (room: string) => Promise<void>;
  end: (room: string) => Promise<void>;
  play: (room: Room) => Promise<Room>;
  pause: (room: Room) => Promise<Room>;
  seek: (room: Room, place: number) => Promise<Room>;
  /** Goes to an entry of the queue. */
  select: (room: Room, entry: string) => Promise<Room>;
  /** Whether others may invite this account. */
  mayInvite: () => Promise<boolean>;
  letInvite: (on: boolean) => Promise<boolean>;
  /** Adds titles at the end, or after an entry. */
  /** Titles that do not fit stay out. The answer counts what is there. */
  add: (room: Room, item_ids: string[], after?: string) => Promise<Room>;
  entries: (room: string) => Promise<{ revision: number; total: number; items: Entry[] }>;
  /** Says whether this device is ready, and where it is. */
  output: (room: string, output: Output) => Promise<void>;
  /** Goes on without the people it waits for. */
  goOn: (room: Room) => Promise<Room>;
  people: (room: string) => Promise<Person[]>;
  invite: (room: string, accounts: string[]) => Promise<Room>;
  remove: (room: string, account: string) => Promise<Room>;
  /** A new link. The one before it ends. */
  link: (room: string) => Promise<string>;
  say: (room: string, said: Said) => Promise<RoomMessage>;
  unsay: (room: string, message: number) => Promise<void>;
}

/** What a member reads in place of a title that cannot play here. */
export function lockText({ locked, edition }: Pick<RoomState, "locked" | "edition">) {
  switch (locked) {
    case "edition":
      return (edition
        ? t("This party plays the {edition} edition, which your libraries do not have.", {
          edition,
        })
        : t("This party plays another edition, which your libraries do not have."));
    case "streams":
      return t("Your account plays as many streams as it may. Stop one to join in.");
    case "unavailable":
      return t("The server cannot read this file now. The party goes on with the next title.");
    default:
      return "";
  }
}

export const partySource = signal<PartySource | undefined>();
/** Whether this server has parties at all. */
export const hasParties = computed(() => !!partySource());
export const room = signal<Room | undefined>();
/** Set when a party ends that this person did not leave. */
export const partyEnded = signal<{ reason: "ended" | "removed" | "empty" } | undefined>();
export const invitations = signal<Invitation[]>([]);
export const messages = signal<RoomMessage[]>([]);
/** Messages over the picture. The panel shows them either way. */
export const filmChat = signal(true);
export const inParty = computed(() => !!room());
export const you = computed(() => room()?.members.find((m) => m.you));
/** Everybody who came, so not those who are only invited. */
export const present = computed(() => room()?.members.filter((m) => m.state !== "invited") ?? []);
export const manages = computed(() => !!you() && you()!.id === room()?.manager_id);
export const memberOf = (id: string) => room()?.members.find((m) => m.id === id);

/** The newest state wins. An answer can arrive after a later event. */
export function takeRoom(next: Room) {
  const old = untracked(room);
  if (old?.id === next.id && next.revision < old.revision) return;
  batch(() => {
    if (old?.id !== next.id) messages.set([]);
    room.set(next);
    invitations.update((all) => all.filter((i) => i.room_id !== next.id));
  });
}
/** Readiness and presence do not count as a revision of the room. */
export function takeMember(id: string, member: Member) {
  room.update((old) =>
    old?.id !== id ? old : {
      ...old,
      members: old.members.some((m) => m.id === member.id)
        ? old.members.map((m) => (m.id === member.id ? member : m))
        : [...old.members, member],
    }
  );
}
const keptMessages = 500;
export function takeMessage(id: string, message: RoomMessage) {
  if (untracked(room)?.id !== id) return;
  messages.update((all) =>
    all.some((m) => m.id === message.id)
      ? all
      : [...all, message].sort((a, b) => a.id - b.id).slice(-keptMessages)
  );
}
export const dropMessage = (id: number) => messages.update((all) => all.filter((m) => m.id !== id));
export function endRoom(id: string) {
  if (untracked(room)?.id !== id) return;
  batch(() => {
    room.set(undefined);
    messages.set([]);
  });
}

/** Where the party is now, in milliseconds. */
export function roomPlace(state: RoomState, now: number) {
  const place = state.place_ms + (state.playing ? Math.max(0, now - state.at) : 0);
  return Math.min(place, state.item?.duration_ms ?? place);
}

/** A message whose place this person has not reached would tell what happens. */
export const spoils = (message: RoomMessage, entry: string | null, place: number) =>
  message.kind === "text" && message.place_ms !== null && message.entry !== null &&
  (message.entry !== entry || message.place_ms > place + 1500);
/** Close enough to wait for it over the picture. Others go to the panel only. */
export const comesSoon = (message: RoomMessage, entry: string | null, place: number) =>
  message.entry === entry && (message.place_ms ?? 0) <= place + 60_000;

/** What somebody did, about oneself and about another person. */
const doing: Record<string, [you: string, other: string]> = {
  joined: [later("You joined"), later("{name} joined")],
  left: [later("You left"), later("{name} left")],
  removed: [later("You were removed"), later("{name} was removed")],
  played: [later("You pressed play"), later("{name} pressed play")],
  paused: [later("You paused"), later("{name} paused")],
  sought: [later("You went to {time}"), later("{name} went to {time}")],
  skipped: [later("You skipped"), later("{name} skipped")],
  added: [later("You added to the queue"), later("{name} added to the queue")],
  took_out: [
    later("You took something out of the queue"),
    later("{name} took something out of the queue"),
  ],
  waiting: [later("You are loading"), later("{name} is loading")],
  went_on: [later("You went on without waiting"), later("{name} went on without waiting")],
};
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const rest = String(s % 60).padStart(2, "0");
  const minutes = Math.floor(s / 60) % 60;
  return s >= 3600
    ? Math.floor(s / 3600) + ":" + String(minutes).padStart(2, "0") + ":" + rest
    : minutes + ":" + rest;
};
/** "Anna paused · 1:12:04". An action this app does not know shows nothing. */
export function actionText(message: RoomMessage) {
  const who = memberOf(message.account_id);
  const line = doing[message.text]?.[who?.you ? 0 : 1];
  if (!line) return "";
  const time = message.place_ms == null ? "" : clock(message.place_ms);
  const text = said(line, { name: who?.name ?? t("Someone"), time }).trimEnd();
  return message.text === "paused" && time ? text + "  ·  " + time : text;
}
export function memberNote(member: Member) {
  switch (member.state) {
    case "invited":
      return t("Invited");
    case "away":
      return t("Away");
    case "apart":
      return t("On their own");
  }
  if (member.catching_up) return t("Catching up");
  if (!member.ready) return t("Loading");
  const behind = Math.round(member.behind_ms / 1000);
  return behind > 0 ? t("{behind} s behind", { behind }) : t("In time");
}
