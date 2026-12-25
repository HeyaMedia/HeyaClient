import { expect, test } from "nsh/test";
import { decodeSocket } from "../api/events";
import { inParts, linkSecret, measureClock, roomFrom } from "./server";
import { memberNote } from "./state";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const room = {
  id: id(1),
  name: "Anna's party",
  host_id: null,
  manager_id: id(2),
  revision: 4,
  item_count: 2,
  members: [{
    id: id(2),
    name: "Anna",
    you: false,
    state: "here",
    ready: true,
    behind_ms: 0,
    catching_up: true,
  }],
  state: {
    entry: id(3),
    item: null,
    locked: "rights",
    playing: true,
    place_ms: 1200,
    at: 1766650000000,
    next: { entry: id(4), locked: null, at: 1766650100000 },
  },
};

test("the clock takes the answer that was on its way the least", async () => {
  // This computer is 5,000 ms behind. Each question takes another time to come back.
  const ways = [[80, 20], [5, 5], [300, 10], [40, 40], [9, 90]];
  let now = 1000;
  let n = 0;
  const offset = await measureClock(() => {
    const [there, back] = ways[n++];
    now += there;
    const answer = now + 5000;
    now += back;
    return Promise.resolve(answer);
  }, () => now);
  expect(offset).toBe(5000);
});

test("a party of the server keeps what it hides, and names who catches up", () => {
  const taken = roomFrom(room as never);
  expect(taken.state.item).toBe(null);
  expect(taken.state.locked).toBe("rights");
  expect(taken.state.next).toEqual({
    entry: id(4),
    item: null,
    locked: null,
    file_id: null,
    at: 1766650100000,
  });
  expect(memberNote(taken.members[0])).toBe("Catching up");
});

test("events about parties are checked, and a wrong one is refused", () => {
  const event = (value: object) => decodeSocket(JSON.stringify(value));
  const good = [
    { type: "room", room },
    { type: "room_member", room_id: id(1), member: room.members[0] },
    { type: "room_items", room_id: id(1), revision: 5 },
    { type: "room_message_removed", room_id: id(1), id: 7 },
    { type: "room_invitation_gone", room_id: id(1) },
    { type: "room_ended", room_id: id(1), reason: "removed" },
  ];
  for (const value of good) expect(event(value)).toEqual(value);
  expect(() => event({ type: "room", room: { id: id(1) } })).toThrow();
  expect(() => event({ type: "room_ended", room_id: id(1), reason: "bored" })).toThrow();
});

test("a link is taken whole or by its last part", () => {
  const secret = "a1".repeat(32);
  expect(linkSecret(" http://192.168.1.5:3070/party/" + secret + " ")).toBe(secret);
  expect(linkSecret(secret)).toBe(secret);
  expect(linkSecret("http://192.168.1.5:3070/party/short")).toBeUndefined();
});

test("many titles go into a party in parts, in their order, up to what it holds", () => {
  const ids = Array.from({ length: 250 }, (_, n) => "t" + n);
  const sizes = (parts: string[][]) => parts.map((part) => part[0] + "+" + part.length);
  expect(sizes(inParts(ids, 0, false))).toEqual(["t0+100", "t100+100", "t200+50"]);
  // Behind the title that plays, the last part goes in first.
  expect(sizes(inParts(ids, 10, true))).toEqual(["t200+50", "t100+100", "t0+100"]);
  expect(sizes(inParts(ids, 380, true))).toEqual(["t100+20", "t0+100"]);
});
