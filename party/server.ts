// Parties on the server: its clock, its routes and what it tells over the socket.
// Shapes and rules: notes/ROOMS-API.md.
import { batch, untracked } from "nsh";
import { ApiError, failure, request, type Schema, server, sessionVersion } from "../api/client";
import { fromSay } from "../i18n/say";
import { onRoomEvent, type RoomEvent } from "../api/events";
import { type ServerItem, serverItem } from "../api/itemRecords";
import {
  dropMessage,
  endRoom,
  type Entry,
  type Invitation,
  invitations,
  type Member,
  messages,
  partyEnded,
  type PartySource,
  type Room,
  room,
  type RoomMessage,
  type RoomState,
  type Shown,
  takeMember,
  takeMessage,
  takeRoom,
} from "./state";

/** How far the server's clock is ahead of this one, in milliseconds. */
let ahead = 0;
let measured = 0;
export const serverNow = () => Date.now() + ahead;
/** A time of the server, by the clock of this computer. */
export const toLocal = (time: number) => time - ahead;
/** Five short questions. The fastest answer was on its way the least, so it is the nearest. */
export async function measureClock(
  ask: () => Promise<number> = async () => (await request("GET", "/v1/time")).now,
  clock: () => number = Date.now,
) {
  const version = untracked(sessionVersion);
  let best = Infinity;
  let offset = 0;
  for (let n = 0; n < 5; n++) {
    const sent = clock();
    const now = await ask();
    const back = clock();
    // The clock of this computer was set in between, so this answer says nothing.
    if (back < sent) continue;
    if (back - sent < best) {
      best = back - sent;
      offset = now - (sent + back) / 2;
    }
  }
  if (version !== untracked(sessionVersion) || best === Infinity) return offset;
  ahead = offset;
  measured = clock();
  return offset;
}
/** Measures again when the last time was a while ago. */
export async function freshClock(age = 60_000) {
  if (!measured || Math.abs(Date.now() - measured) > age) await measureClock();
}

type Sent = Schema["Room"];
function shown(raw: Schema["RoomState"]["item"]): Shown | null {
  if (!raw) return null;
  const item: ServerItem = serverItem(raw);
  const art = item.artwork;
  const number = item.season != null && item.number != null
    ? "S" + item.season + " E" + item.number
    : "";
  return {
    title: item.title,
    about:
      (item.kind === "episode"
        ? [item.series_title ?? item.parent_title, number]
        : item.kind === "track"
        ? [item.creator, item.parent_title]
        : [item.year ? String(item.year) : ""]).filter(Boolean).join("  ·  "),
    // A song has no picture of its own, only its album has.
    art: art?.cover ?? art?.poster ?? art?.still ??
      (item.kind === "track" && item.parent_id
        ? "/v1/items/" + item.parent_id + "/artwork/cover?w=480"
        : undefined),
    duration_ms: item.duration_ms ?? 0,
    id: item.id,
    kind: item.kind,
  };
}
const memberFrom = (m: Schema["RoomMember"]): Member => ({ ...m, image_url: m.image_url ?? null });
function stateFrom(s: Schema["RoomState"]): RoomState {
  return {
    entry: s.entry ?? null,
    item: shown(s.item),
    locked: s.locked ?? null,
    edition: s.edition ?? null,
    file_id: s.file_id ?? null,
    playing: s.playing,
    place_ms: s.place_ms,
    at: s.at,
    waiting: s.waiting ?? null,
    next: s.next
      ? {
        entry: s.next.entry,
        item: shown(s.next.item),
        locked: s.next.locked ?? null,
        file_id: s.next.file_id ?? null,
        at: s.next.at ?? null,
      }
      : null,
  };
}
export const roomFrom = (r: Sent): Room => ({
  id: r.id,
  name: fromSay(r.name_say, r.name),
  host_id: r.host_id ?? null,
  manager_id: r.manager_id ?? null,
  revision: r.revision,
  members: r.members.map(memberFrom),
  state: stateFrom(r.state),
  item_count: r.item_count,
});
const invitationFrom = (i: Schema["RoomInvitation"]): Invitation => ({
  room_id: i.room_id,
  name: fromSay(i.name_say, i.name),
  by: i.by ? { ...i.by, image_url: i.by.image_url ?? null } : null,
  people: i.people.map((p) => ({ ...p, image_url: p.image_url ?? null })),
});
const messageFrom = (m: Schema["RoomMessage"]): RoomMessage => ({
  ...m,
  kind: m.kind as RoomMessage["kind"],
  entry: m.entry ?? null,
  place_ms: m.place_ms ?? null,
});

/** A refused request carries the party as it is now, so that no second one is needed. */
async function asks<T>(id: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    const { code, detail } = failure(e);
    if (code === "room_changed" && detail.room) takeRoom(roomFrom(detail.room as Sent));
    if (code === "room_ended") {
      if (untracked(room)?.id === id) endRoom(id);
      invitations.update((all) => all.filter((i) => i.room_id !== id));
    }
    // Another device of this account was faster. It says where this account is now.
    if (code === "in_another_room") await readParty();
    throw e;
  }
}
const at = (id: string) => ({ path: { id } });
const change = (id: string, work: () => Promise<Sent>) =>
  asks(id, async () => roomFrom(await work()));

let reading: Promise<void> | undefined;
/** What this account is in and invited to, with the messages that are still missing. */
function readParty(): Promise<void> {
  return reading ??= (async () => {
    const version = untracked(sessionVersion);
    const now = await request("GET", "/v1/rooms/current");
    if (version !== untracked(sessionVersion)) return;
    const old = untracked(room);
    batch(() => {
      if (now.room) takeRoom(roomFrom(now.room));
      if (old && old.id !== now.room?.id) endRoom(old.id);
      invitations.set(now.invitations.map(invitationFrom));
    });
    if (!now.room) return;
    const id = now.room.id;
    const after = untracked(messages).at(-1)?.id;
    const missed = await request("GET", "/v1/rooms/{id}/messages", {
      ...at(id),
      query: after === undefined ? {} : { after },
    });
    for (const message of missed.messages) takeMessage(id, messageFrom(message));
  })().finally(() => {
    reading = undefined;
  });
}

function takeEvent(event: RoomEvent) {
  switch (event.type) {
    case "room":
      // A party joined on another device of this account is this one's party too.
      return takeRoom(roomFrom(event.room));
    case "room_member":
      return takeMember(event.room_id, memberFrom(event.member));
    case "room_message":
      return takeMessage(event.room_id, messageFrom(event.message));
    case "room_message_removed":
      return dropMessage(event.id);
    case "room_invitation": {
      const invitation = invitationFrom(event.invitation);
      return invitations.update((all) => [
        ...all.filter((i) => i.room_id !== invitation.room_id),
        invitation,
      ]);
    }
    case "room_invitation_gone":
      return invitations.update((all) => all.filter((i) => i.room_id !== event.room_id));
    case "room_ended": {
      const mine = untracked(room)?.id === event.room_id;
      endRoom(event.room_id);
      invitations.update((all) => all.filter((i) => i.room_id !== event.room_id));
      if (mine) partyEnded.set({ reason: event.reason });
      return;
    }
  }
}
/** Follows the party over the socket until the answer is called. */
export function followParty() {
  let first: ReturnType<typeof setTimeout> | undefined;
  const read = () => {
    clearTimeout(first);
    void readParty().catch(() => undefined);
  };
  // The open connection asks for the party by itself. This is for a server that it does not reach.
  first = setTimeout(read, 3000);
  const stop = onRoomEvent((event) => (event === "missed" ? read() : takeEvent(event)));
  return () => {
    clearTimeout(first);
    stop();
  };
}

/** The 64 characters of a link, from the whole address or on their own. */
export function linkSecret(text: string) {
  return /(?:^|\/party\/)([A-Za-z0-9_-]{64})\/?$/.exec(text.trim())?.[1];
}

/** The whole queue, 100 entries at a time. It holds at most 500. */
async function readEntries(id: string) {
  const items: Entry[] = [];
  for (;;) {
    const page = await request("GET", "/v1/rooms/{id}/items", {
      ...at(id),
      query: { offset: items.length, limit: 100 },
    });
    items.push(...page.items.map((e) => ({
      id: e.id,
      item: shown(e.item),
      locked: e.locked ?? null,
      edition: e.edition ?? null,
      file_id: e.file_id ?? null,
      added_by: e.added_by ?? null,
    })));
    if (!page.items.length || items.length >= page.total) {
      return { revision: page.revision, total: page.total, items };
    }
  }
}

/** The server takes this many titles at once, and this many in one party. */
const PART = 100;
const MOST = 500;
/** The requests that bring titles into a party that holds `held` of them. What
 * does not fit stays out. */
export function inParts(ids: string[], held: number, behind: boolean) {
  const fit = ids.slice(0, Math.max(1, MOST - held));
  const parts: string[][] = [];
  for (let n = 0; n < fit.length; n += PART) parts.push(fit.slice(n, n + PART));
  // Every part goes right behind the same title, so the last one goes in first.
  return behind ? parts.reverse() : parts;
}
async function addTitles(id: string, held: number, ids: string[], after?: string) {
  let room: Schema["Room"] | undefined;
  for (const item_ids of inParts(ids, held, !!after)) {
    const added = await request("POST", "/v1/rooms/{id}/items", {
      ...at(id),
      body: { item_ids, after },
    });
    room = added.room;
  }
  return room!;
}

/** What a party starts with: what plays now and what follows it. */
export type Opening = { item_ids: string[]; place_ms: number; playing: boolean };
export const serverParties = (opening: () => Opening | undefined): PartySource => ({
  now: serverNow,
  start: () =>
    asks("", async () => {
      const wanted = opening();
      const item_ids = wanted?.item_ids.slice(0, PART);
      const room = await request("POST", "/v1/rooms", {
        body: wanted ? { ...wanted, item_ids } : {},
      });
      const rest = wanted?.item_ids.slice(PART) ?? [];
      if (!rest.length) return roomFrom(room);
      // The party stands without them too.
      return roomFrom(await addTitles(room.id, room.item_count, rest).catch(() => room));
    }),
  join: (id) => change(id, () => request("POST", "/v1/rooms/{id}/join", at(id))),
  joinLink: (text) => {
    const link = linkSecret(text);
    if (!link) return Promise.reject(new ApiError("invalid", 0, "party_link"));
    return change("", () => request("POST", "/v1/rooms/join", { body: { link } }));
  },
  decline: (id) =>
    asks(id, async () => void await request("POST", "/v1/rooms/{id}/decline", at(id))),
  leave: (id) => asks(id, async () => void await request("POST", "/v1/rooms/{id}/leave", at(id))),
  end: (id) => asks(id, async () => void await request("DELETE", "/v1/rooms/{id}", at(id))),
  play: ({ id, state }) =>
    change(id, () => request("POST", "/v1/rooms/{id}/play", { ...at(id), body: entry(state) })),
  pause: ({ id, state }) =>
    change(id, () => request("POST", "/v1/rooms/{id}/pause", { ...at(id), body: entry(state) })),
  goOn: ({ id, state }) =>
    change(id, () => request("POST", "/v1/rooms/{id}/continue", { ...at(id), body: entry(state) })),
  seek: ({ id, state, revision }, place) =>
    change(id, () =>
      request("POST", "/v1/rooms/{id}/seek", {
        ...at(id),
        body: { ...entry(state), revision, place_ms: Math.max(0, Math.round(place)) },
      })),
  select: ({ id, revision }, entry) =>
    change(
      id,
      () => request("POST", "/v1/rooms/{id}/select", { ...at(id), body: { revision, entry } }),
    ),
  mayInvite: () => asks("", async () => (await request("GET", "/v1/account/rooms")).invitations),
  letInvite: (invitations) =>
    asks(
      "",
      async () =>
        (await request("PUT", "/v1/account/rooms", { body: { invitations } })).invitations,
    ),
  add: ({ id, item_count }, ids, after) => change(id, () => addTitles(id, item_count, ids, after)),
  entries: (id) => asks(id, () => readEntries(id)),
  output: (id, output) =>
    asks(
      id,
      async () => void await request("PUT", "/v1/rooms/{id}/output", { ...at(id), body: output }),
    ),
  people: (id) =>
    asks(id, async () =>
      (await request("GET", "/v1/rooms/{id}/people", at(id))).people
        .map((p) => ({ ...p, image_url: p.image_url ?? null }))),
  invite: (id, account_ids) =>
    change(
      id,
      () => request("POST", "/v1/rooms/{id}/members", { ...at(id), body: { account_ids } }),
    ),
  remove: (id, account) =>
    change(
      id,
      () => request("DELETE", "/v1/rooms/{id}/members/{account}", { path: { id, account } }),
    ),
  link: (id) =>
    asks(
      id,
      async () =>
        untracked(server) + "/party/" + (await request("POST", "/v1/rooms/{id}/link", at(id))).link,
    ),
  say: (id, said) =>
    asks(
      id,
      async () =>
        messageFrom(await request("POST", "/v1/rooms/{id}/messages", { ...at(id), body: said })),
    ),
  unsay: (id, message) =>
    asks(
      id,
      async () =>
        void await request("DELETE", "/v1/rooms/{id}/messages/{message}", {
          path: { id, message },
        }),
    ),
});
function entry(state: RoomState) {
  if (!state.entry) throw new ApiError("conflict", 0, "party_empty");
  return { entry: state.entry };
}
