import { expect, test } from "nsh/test";
import { ApiError } from "./client";
import { createProfileSync, type ProfileSnapshot } from "./profile";

type Transport = NonNullable<Parameters<typeof createProfileSync>[0]>;

function mockSync(transport: Partial<Transport>, version = () => 1) {
  const unexpected = async () => {
    throw new Error("Unexpected profile request");
  };
  return createProfileSync({
    read: unexpected,
    change: unexpected,
    history: unexpected,
    ...transport,
  }, version);
}

function problem(promise: Promise<unknown>) {
  return promise.then(
    () => "",
    (error: ApiError) => error.kind,
  );
}

test("profile sync reads all pages and serializes changes within each section", async () => {
  let revision = 1;
  const entries = { ambient: false, compactGrid: false, textScale: 1 };
  const writes: unknown[] = [];
  const pages: Parameters<Transport["read"]>[] = [];
  const sync = mockSync({
    read: async (section, query) => {
      pages.push([section, query]);
      if (query) {
        return { revision: "1", entries: { ambient: false, compactGrid: false }, next: null };
      }
      if (revision === 1) {
        return { revision: "1", entries: { textScale: 1 }, next: "cursor" };
      }
      return { revision: String(revision), entries: { ...entries }, next: null };
    },
    change: async (section, body) => {
      expect(section).toBe("preferences");
      writes.push(body);
      Object.assign(entries, body.set);
      return { revision: String(++revision) };
    },
  });
  expect((await sync.read("preferences")).entries).toEqual(entries);
  const first = sync.change("preferences", { set: { ambient: true } });
  const second = sync.change("preferences", { set: { compactGrid: true } });
  expect((await first).entries).toEqual({ ambient: true, compactGrid: false, textScale: 1 });
  expect((await second).entries).toEqual({ ambient: true, compactGrid: true, textScale: 1 });
  expect(pages[1]).toEqual(["preferences", { after: "cursor", revision: "1" }]);
  expect(writes).toEqual([
    { revision: "1", set: { ambient: true }, remove: undefined },
    { revision: "2", set: { compactGrid: true }, remove: undefined },
  ]);
});

test("profile sync requires a fresh read before applying an edit after conflict", async () => {
  let revision = "3";
  let writes = 0;
  const sync = mockSync({
    read: async () => ({ revision, entries: {}, next: null }),
    change: async (_section, body) => {
      writes++;
      if (body.revision !== revision) throw new ApiError("conflict", 409, "conflict");
      revision = "5";
      return { revision };
    },
  });
  expect(await problem(sync.change("saved", { set: { movie: true } }))).toBe("conflict");
  await sync.read("saved");
  revision = "4";
  const stale = sync.change("saved", { set: { movie: true } });
  const queued = sync.change("saved", { set: { other: true } });
  expect(await problem(stale)).toBe("conflict");
  expect(await problem(queued)).toBe("conflict");
  expect(writes).toBe(1);
  await sync.read("saved");
  expect(await problem(sync.change("saved", { revision: "3", set: { movie: true } }))).toBe(
    "conflict",
  );
  expect((await sync.change("saved", { set: { other: true } })).revision).toBe("5");
  expect(writes).toBe(2);
});

test("profile sync does not apply data or send a queued write after an account switch", async () => {
  let version = 1;
  let complete!: (page: ProfileSnapshot<"saved"> & { next: string | null }) => void;
  let began!: () => void;
  const started = new Promise<void>((resolve) => {
    began = resolve;
  });
  const oldPage = new Promise<ProfileSnapshot<"saved"> & { next: string | null }>((resolve) => {
    complete = resolve;
  });
  const requests: string[] = [];
  const sync = mockSync({
    read: async (section) => {
      requests.push(section);
      if (version === 1) {
        began();
        return oldPage;
      }
      return { revision: "0", entries: {}, next: null };
    },
  }, () => version);
  const read = problem(sync.read("saved"));
  const write = problem(sync.change("saved", { set: { "old-movie": true } }));
  await started;
  version++;
  expect((await sync.read("saved")).entries).toEqual({});
  complete({ revision: "1", entries: { "old-movie": true }, next: "old-cursor" });
  expect(await read).toBe("unauthorized");
  expect(await write).toBe("unauthorized");
  expect(requests).toEqual(["saved", "saved"]);
});

test("listening history passes the cursor through as one query value", async () => {
  const cursor = "2026-12-20T01:00:00+00:00/09cdf862-8967-4a2d-b1ab-aef8234263be";
  const sync = mockSync({
    history: async (before) => {
      expect(before).toBe(cursor);
      return { entries: [], next: null };
    },
  });
  expect(await sync.listeningHistory(cursor)).toEqual({ entries: [], next: null });
});
