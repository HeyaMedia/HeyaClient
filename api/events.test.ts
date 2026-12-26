import { expect, test } from "nsh/test";
import { type AdminActivity, decodeSocket } from "./events";

const event = (value: object) => decodeSocket(JSON.stringify(value));
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("live watch and catalog notifications keep their scopes", () => {
  const watch = {
    type: "watch",
    changes: [],
    up_next: [{ series_id: id(1), episode_id: id(2) }],
  };
  expect(event(watch)).toEqual(watch);
  const catalog = {
    type: "catalog",
    changes: [{
      op: "update",
      id: id(2),
      library_id: id(3),
      kind: "episode",
      sections: ["home", "anime"],
      previous_parent_id: id(4),
      parent_id: id(5),
    }],
  };
  expect(event(catalog)).toEqual(catalog);
});

test("live events distinguish missed updates and permission changes", () => {
  for (const reason of ["connected", "gap", "scope_changed"]) {
    const message = { type: "resync", reason };
    expect(event(message)).toEqual(message);
  }
  expect(() => event({ type: "resync", reason: "unknown" })).toThrow();
  const tells = { type: "resync", reason: "connected", tells: ["playback_ended"] };
  expect(event(tells)).toEqual(tells);
  expect(event({ type: "playback_ended", playback_id: id(6), reason: "a newer one" }))
    .toEqual({ type: "playback_ended", playback_id: id(6) });
  expect(() => event({ type: "playback_ended", playback_id: "6" })).toThrow();
  expect(event({ type: "future_event" })).toBeUndefined();
});

test("an empty admin snapshot is valid and different from no activity event", () => {
  const empty = { type: "activity", active: [], recent: [] };
  expect(event(empty)).toEqual(empty);
  const scan: AdminActivity = {
    id: "scan-123",
    kind: "scan",
    category: "scan",
    state: "running",
    library_id: id(3),
    started_at: "2026-01-01T10:00:00Z",
    finished_at: null,
    counts: null,
    error_code: null,
  };
  const snapshot = { ...empty, active: [scan] };
  expect(event(snapshot)).toEqual(snapshot);
  expect(() => event({ ...empty, active: [null] })).toThrow();
  const progress = {
    ...scan,
    phase: "listing",
    current: "Wings (1990)",
    detail: "Season 06",
    done: 120,
    total: 830,
    unit: "folders",
    files_seen: 4210,
  };
  expect(event({ ...empty, active: [progress] })).toEqual({ ...empty, active: [progress] });
  // Labels come from folder names only. A path or an unknown unit fails the whole snapshot.
  expect(() => event({ ...empty, active: [{ ...progress, current: "TV/Wings" }] })).toThrow();
  expect(event({ ...empty, active: [{ ...progress, phase: "transcoding" }] })).toBeDefined();
  expect(() => event({ ...empty, active: [{ ...progress, unit: "../files" }] })).toThrow();
  expect(() => event({ ...empty, active: [{ ...progress, detail: "Season‮06" }] })).toThrow();
});

test("players and their commands arrive whole or not at all", () => {
  const player = {
    id: id(1),
    this: false,
    name: "Living room",
    item: id(2),
    position_ms: 61000,
    duration_ms: 222000,
    paused: false,
    volume: 0.6,
  };
  expect(event({ type: "players", players: [player] })).toEqual({
    type: "players",
    players: [player],
  });
  expect(() => event({ type: "players", players: [{ ...player, id: "tv" }] })).toThrow();
  expect(event({ type: "command", command: "seek", position_ms: 5000 }))
    .toEqual({ type: "command", command: { command: "seek", position_ms: 5000 } });
  expect(event({ type: "command", command: "volume", level: 0.5 }))
    .toEqual({ type: "command", command: { command: "volume", level: 0.5 } });
  for (const bad of [{ command: "volume", level: 3 }, { command: "select", item: "x" }]) {
    let command: unknown;
    try {
      command = event({ type: "command", ...bad });
    } catch { /* Refused. */ }
    expect(command).toBeUndefined();
  }
});

test("an administrator's message needs a text and a sender", () => {
  const message = { type: "command", command: "message", text: "Hello", from: "owner" };
  expect(event(message)).toEqual({
    type: "command",
    command: { command: "message", text: "Hello", from: "owner" },
  });
  expect(event({ ...message, from: undefined })).toBe(undefined);
});

test("a profile message names its sections", () => {
  const message = { type: "profile", sections: { queue: 4 }, edit_revision: "9" };
  expect(event({ ...message, more: true })).toEqual(message);
  expect(() => event({ type: "profile", sections: { queue: "4" } })).toThrow();
});

test("a measured song is named by its item and its file", () => {
  const song = {
    type: "song_measured",
    item_id: "6e2b1c0a-1111-4222-8333-444455556666",
    file_id: "6e2b1c0a-1111-4222-8333-444455557777",
  };
  expect(decodeSocket(JSON.stringify(song))).toEqual(song);
  expect(() => decodeSocket(JSON.stringify({ ...song, file_id: 4 }))).toThrow();
});
