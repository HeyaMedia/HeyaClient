import { expect, test } from "nsh/test";
import { Conductor, type Loaded, type Report } from "./conductor";
import type { Room, RoomState } from "./state";

const long = 200_000;
/** A party and a player that runs on its own clock, a little too fast or too slow. */
function stage({ drift = 0, loads = 200, sound = "music" as "music" | "video" } = {}) {
  let now = 1_000_000;
  const waits: { at: number; run: () => void }[] = [];
  const log: string[] = [];
  const reports: Report[] = [];
  const player = { id: "", place: 0, runs: false, speed: 1, stalled: false, start: -1, next: "" };
  let apart = false;
  let shown = "";
  let fails = 0;
  const item = { title: "Harbor", about: "", duration_ms: long };
  let room: Room | undefined = {
    id: "r",
    name: "",
    host_id: null,
    manager_id: null,
    revision: 1,
    members: [],
    item_count: 2,
    state: {
      entry: "a",
      item,
      locked: null,
      edition: null,
      playing: false,
      place_ms: 0,
      at: now,
      waiting: null,
      next: null,
    },
  };
  const conductor = new Conductor<Loaded>({
    sound,
    now: () => now,
    room: () => room,
    apart: () => apart,
    place: () => {},
    shows: (title) => (shown = title?.id ?? ""),
    report: (r) => reports.push(r),
    deck: {
      load: (entry, ahead) =>
        new Promise((done) => {
          log.push((ahead ? "ahead " : "load ") + entry.entry);
          waits.push({
            at: now + loads,
            run: () => done(fails-- > 0 ? undefined : { id: "t-" + entry.entry }),
          });
        }),
      put: (title, place) => {
        Object.assign(player, { id: title.id, place, runs: false, start: -1 });
        log.push("put " + title.id);
      },
      follow: (title) => (player.next = title?.id ?? ""),
      startAt: (place, time) => Object.assign(player, { place, start: time, runs: false }),
      pause: () => Object.assign(player, { runs: false, start: -1 }),
      seek: (place) => (player.place = place),
      speed: (speed) => (player.speed = speed),
      state: () => ({ id: player.id, place: player.place, stalled: player.stalled }),
      drop: (title) => log.push("drop " + title.id),
      clear: () => Object.assign(player, { id: "", runs: false }),
    },
  });
  const set = (state: Partial<RoomState>) => {
    room = { ...room!, revision: room!.revision + 1, state: { ...room!.state, ...state } };
    conductor.step();
  };
  /** Lets time pass, 50 ms at a time. The conductor is asked once a second. */
  const pass = async (ms: number) => {
    for (let gone = 0; gone < ms; gone += 50) {
      now += 50;
      if (player.start >= 0 && now >= player.start) {
        player.runs = true;
        player.place += now - player.start;
        player.start = -1;
      } else if (player.runs && !player.stalled) {
        player.place += 50 * player.speed * (1 + drift);
      }
      if (player.runs && player.place >= long && player.next) {
        const id = player.next;
        Object.assign(player, { id, place: player.place - long, next: "" });
        conductor.went(id);
      }
      for (const wait of waits.splice(0)) {
        if (now >= wait.at) wait.run();
        else waits.push(wait);
      }
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      if (now % 1000 === 0) conductor.step();
    }
  };
  return {
    conductor,
    set,
    pass,
    log,
    reports,
    player,
    now: () => now,
    item,
    shown: () => shown,
    failOnce: () => (fails = 1),
    setApart: (on: boolean) => {
      apart = on;
      conductor.step();
    },
    /** How far the player is ahead of the party. */
    off: () => player.place - (room!.state.place_ms + now - room!.state.at),
  };
}

test("everybody starts at the time that the server names", async () => {
  const s = stage();
  s.conductor.step();
  await s.pass(1000);
  expect(s.reports.map((r) => r.ready)).toEqual([false, true]);
  expect(s.player.runs).toBe(false);
  s.set({ playing: true, at: s.now() + 500 });
  await s.pass(450);
  expect(s.player.runs).toBe(false);
  await s.pass(100);
  expect(s.player.runs).toBe(true);
  expect(Math.abs(s.off()) <= 50).toBe(true);
});

test("somebody who joins late sets in where the party is", async () => {
  const s = stage({ loads: 1500 });
  s.set({ playing: true, at: s.now() - 60_000 });
  await s.pass(4000);
  expect(s.player.runs).toBe(true);
  expect(Math.abs(s.off()) < 100).toBe(true);
});

test("a player that runs too fast stays in time without jumping", async () => {
  const s = stage({ drift: 0.0004 });
  s.conductor.step();
  await s.pass(1000);
  s.set({ playing: true, at: s.now() + 500 });
  await s.pass(1000);
  let worst = 0;
  let last = s.player.place;
  for (let n = 0; n < 180; n++) {
    await s.pass(1000);
    worst = Math.max(worst, Math.abs(s.off()));
    // A jump would leave a gap or go back.
    expect(Math.abs(s.player.place - last - 1000) < 20).toBe(true);
    last = s.player.place;
  }
  expect(worst < 60).toBe(true);
});

test("a film that stalls says so, and catches up with one jump", async () => {
  const s = stage({ sound: "video" });
  s.conductor.step();
  await s.pass(1000);
  s.set({ playing: true, at: s.now() + 2000 });
  await s.pass(5000);
  s.player.stalled = true;
  await s.pass(5000);
  expect(s.reports.at(-1)?.stalled).toBe(true);
  s.player.stalled = false;
  await s.pass(5000);
  expect(s.reports.at(-1)?.stalled).toBe(false);
  expect(Math.abs(s.off()) < 100).toBe(true);
});

test("a pause holds everybody at the same place, and a seek takes them along", async () => {
  const s = stage();
  s.conductor.step();
  await s.pass(1000);
  s.set({ playing: true, at: s.now() + 500 });
  await s.pass(5000);
  s.set({ playing: false, place_ms: 4400, at: s.now() });
  expect(s.player.runs).toBe(false);
  expect(s.player.place).toBe(4400);
  s.set({ playing: true, place_ms: 90_000, at: s.now() + 500 });
  await s.pass(2000);
  expect(Math.abs(s.off()) <= 50).toBe(true);
});

test("a seek while it plays is not taken for a small difference", async () => {
  const s = stage();
  s.conductor.step();
  await s.pass(1000);
  s.set({ playing: true, at: s.now() + 500 });
  await s.pass(5000);
  s.set({ place_ms: 90_000, at: s.now() + 500 });
  await s.pass(3000);
  expect(Math.abs(s.off()) <= 60).toBe(true);
});

test("the next song follows without a gap and without a word from the server", async () => {
  const s = stage();
  s.conductor.step();
  await s.pass(1000);
  const at = s.now() + 500;
  const next = { entry: "b", item: s.item, locked: null, file_id: null, at: at + long };
  s.set({ playing: true, at, next });
  await s.pass(long + 3000);
  expect(s.player.id).toBe("t-b");
  expect(s.shown()).toBe("t-b");
  expect(s.log).toEqual(["load a", "put t-a", "ahead b", "drop t-a"]);
  // Then the server says the same, and nothing starts again.
  const place = s.player.place;
  s.set({ entry: "b", place_ms: 0, at: at + long, next: null });
  await s.pass(1000);
  expect(Math.abs(s.player.place - place - 1000) < 20).toBe(true);
  expect(s.log.length).toBe(4);
});

test("somebody skips, and the title that was loaded ahead plays", async () => {
  const s = stage();
  s.conductor.step();
  await s.pass(1000);
  const at = s.now() + 500;
  const next = { entry: "b", item: s.item, locked: null, file_id: null, at: at + long };
  s.set({ playing: true, at, next });
  await s.pass(5000);
  s.set({ entry: "b", place_ms: 0, at: s.now() + 500, next: null });
  // The old one does not go on until its end.
  expect(s.player.id).toBe("t-b");
  await s.pass(1000);
  expect(s.player.id).toBe("t-b");
  expect(Math.abs(s.off()) < 60).toBe(true);
  expect(s.log.filter((l) => l.includes("load"))).toEqual(["load a"]);
});

test("an entry that this account cannot play is silent, and the next one plays", async () => {
  const s = stage();
  s.conductor.step();
  await s.pass(1000);
  s.set({ entry: "x", item: null, locked: "rights", playing: true, at: s.now() });
  expect(s.player.id).toBe("");
  expect(s.shown()).toBe("");
  s.set({ entry: "c", item: s.item, locked: null, place_ms: 0, at: s.now() + 500 });
  await s.pass(3000);
  expect(s.player.id).toBe("t-c");
  expect(Math.abs(s.off()) < 60).toBe(true);
});

test("a title that did not load is asked for again", async () => {
  const s = stage();
  s.failOnce();
  s.set({ playing: true, at: s.now() });
  await s.pass(3000);
  expect(s.player.id).toBe("");
  await s.pass(6000);
  expect(s.player.id).toBe("t-a");
  expect(s.log.filter((l) => l === "load a").length).toBe(2);
});

test("a person pauses for themselves and comes back to where the party is", async () => {
  const s = stage();
  s.conductor.step();
  await s.pass(1000);
  s.set({ playing: true, at: s.now() + 500 });
  await s.pass(3000);
  s.setApart(true);
  expect(s.player.runs).toBe(false);
  await s.pass(20_000);
  expect(s.player.runs).toBe(false);
  s.setApart(false);
  await s.pass(3000);
  expect(Math.abs(s.off()) < 60).toBe(true);
  s.conductor.end();
  expect(s.player.id).toBe("");
  expect(s.log.at(-1)).toBe("drop t-a");
});
