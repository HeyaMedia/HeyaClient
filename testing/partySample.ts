// A party that lives in the test: it answers as notes/ROOMS-API.md says.
import { ApiError } from "../api/client";
import { effect, signal, untracked } from "nsh";
import poster from "../fixtures/screen/art/catalog/dune-2-poster.webp";
import {
  dropMessage,
  endRoom,
  invitations,
  type Member,
  type PartySource,
  partySource,
  type Person,
  type Room,
  room,
  type RoomMessage,
  type Shown,
  takeMember,
  takeMessage,
  takeRoom,
} from "../party/state";
import { surface } from "../theme";

const person = (id: string, name: string): Person => ({ id, name, image_url: null });
export const [you, anna, jonas, mira, lea] = [
  person("u-you", "Karl"),
  person("u-anna", "Anna"),
  person("u-jonas", "Jonas"),
  person("u-mira", "Mira"),
  person("u-lea", "Lea with a rather long name"),
];
const everybody = [you, anna, jonas, mira, lea];
const film: Shown = {
  title: "Dune: Part Two",
  about: "2024",
  art: poster,
  duration_ms: 9_960_000,
};
const member = (who: Person, more: Partial<Member> = {}): Member => ({
  ...who,
  you: who.id === you.id,
  state: "here",
  ready: true,
  behind_ms: 0,
  ...more,
});
let next = 1;
const line = (
  who: Person,
  kind: RoomMessage["kind"],
  text: string,
  place: number | null = null,
): RoomMessage => ({
  id: next++,
  account_id: who.id,
  kind,
  text,
  entry: "e1",
  place_ms: place,
  sent_at: Date.now(),
});

/** What the test asked for, so that it can look at the requests. */
export const asked = signal<string[]>([]);
/** Answers fail while this is on, as with a server that is gone. */
export const broken = signal(false);
let held: Room | undefined;
const change = (
  more: Partial<Room>,
) => (held = { ...held!, ...more, revision: held!.revision + 1 });
const answer = <T>(what: string, value: () => T): Promise<T> => {
  asked.update((all) => [...all, what]);
  return untracked(broken)
    ? Promise.reject(new Error("The server does not answer."))
    : Promise.resolve(value());
};
const make = (name: string, manager: Person, members: Member[]): Room => ({
  id: "r1",
  name,
  host_id: manager.id,
  manager_id: manager.id,
  revision: 1,
  members,
  state: {
    entry: "e1",
    item: film,
    locked: null,
    edition: null,
    playing: true,
    place_ms: 4_324_000,
    at: Date.now(),
    waiting: null,
  },
  item_count: 1,
});
const place = () => {
  const { place_ms, at, playing } = held!.state;
  return place_ms + (playing ? Date.now() - at : 0);
};

const source: PartySource = {
  now: () => Date.now(),
  start: () => answer("start", () => (held = make("Karl's party", you, [member(you)]))),
  join: () =>
    answer("join", () => {
      held = make("Anna's party", anna, [
        member(anna),
        member(jonas),
        member(mira, { behind_ms: 4000 }),
        member(you),
        member(lea, { state: "invited" }),
      ]);
      setTimeout(() => takeMessage("r1", line(jonas, "action", "joined")));
      setTimeout(() => takeMessage("r1", line(anna, "text", "Popcorn is ready", 1000)));
      return held;
    }),
  joinLink: (link) =>
    link.includes("/party/")
      ? source.join("r1")
      : Promise.reject(new ApiError("invalid", 0, "party_link")),
  mayInvite: () => Promise.resolve(true),
  letInvite: (on) => answer("letInvite " + on, () => on),
  seek: (_, place) =>
    answer("seek", () => change({ state: { ...held!.state, place_ms: place, at: Date.now() } })),
  select: () => answer("select", () => change({})),
  add: () => answer("add", () => change({})),
  entries: () => answer("entries", () => ({ revision: held!.revision, total: 0, items: [] })),
  output: () => Promise.resolve(),
  decline: () => answer("decline", () => undefined),
  leave: () => answer("leave", () => undefined),
  end: () => answer("end", () => undefined),
  play: () =>
    answer("play", () => {
      setTimeout(() => takeMessage("r1", line(you, "action", "played")));
      return change({ state: { ...held!.state, playing: true, at: Date.now() } });
    }),
  pause: () =>
    answer("pause", () => {
      const at = place();
      setTimeout(() => takeMessage("r1", line(you, "action", "paused", at)));
      return change({ state: { ...held!.state, playing: false, place_ms: at, at: Date.now() } });
    }),
  goOn: () => answer("goOn", () => change({ state: { ...held!.state, waiting: null } })),
  people: () =>
    answer("people", () => everybody.filter((p) => !held!.members.some((m) => m.id === p.id))),
  invite: (_, ids) =>
    answer("invite " + ids.join(), () =>
      change({
        members: [
          ...held!.members,
          ...everybody.filter((p) => ids.includes(p.id)).map((p) =>
            member(p, { state: "invited" })
          ),
        ],
      })),
  remove: (_, id) =>
    answer(
      "remove " + id,
      () => change({ members: held!.members.filter((m) => m.id !== id) }),
    ),
  link: () => answer("link", () => "http://127.0.0.1:3070/party/sample"),
  say: (_, said) =>
    answer("say " + said.text, () => ({ ...line(you, said.kind, said.text, said.place_ms) })),
  unsay: (_, id) => answer("unsay " + id, () => undefined),
};

/** What friends do. The test calls these through the app's text field or storage. */
export const friends: Record<string, () => void> = {
  invite: () =>
    invitations.set([{
      room_id: "r1",
      name: "Anna's party",
      by: anna,
      people: [anna, jonas, mira],
    }]),
  accept: () => {
    change({ members: held!.members.map((m) => ({ ...m, state: "here" })) });
    takeRoom(held!);
  },
  message: () => takeMessage("r1", line(jonas, "text", "Best sound of the year", 0)),
  long: () =>
    takeMessage(
      "r1",
      line(mira, "text", "I still can't believe they rode that thing across half the desert", 0),
    ),
  soon: () => takeMessage("r1", line(anna, "text", "The worm comes now", 20_000)),
  far: () => takeMessage("r1", line(anna, "text", "What an ending", 9_000_000)),
  heart: () => takeMessage("r1", line(jonas, "reaction", "heart", 0)),
  wow: () => takeMessage("r1", line(mira, "reaction", "wow", 0)),
  paused: () => takeMessage("r1", line(anna, "action", "paused", 4_324_000)),
  unknown: () => takeMessage("r1", line(anna, "action", "danced")),
  stall: () => {
    change({
      state: { ...held!.state, waiting: { for: [mira.id], until: Date.now() + 20_000 } },
    });
    takeRoom(held!);
  },
  old: () => takeRoom({ ...held!, revision: 0, name: "An older state" }),
  loading: () => takeMember("r1", member(jonas, { ready: false })),
  lock: () => {
    change({ state: { ...held!.state, item: null, locked: "rights" } });
    takeRoom(held!);
  },
  cut: () => {
    change({ state: { ...held!.state, locked: "edition", edition: "Extended" } });
    takeRoom(held!);
  },
  away: () => broken.set(true),
  back: () => broken.set(false),
  over: () => endRoom("r1"),
  light: () => surface.set("light"),
  gone: () => untracked(room) && dropMessage(next - 1),
};
/** Puts the sample in place, also after the app has signed in and opened the server's parties. */
export const openParties = () =>
  effect(() => {
    if (partySource() !== source) partySource.set(source);
  });
