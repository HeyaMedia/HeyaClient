import { expect, test } from "nsh/test";
import { ApiError } from "./client";
import { createProfileSync, type ProfileSnapshot } from "./profile";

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
  const paths: string[] = [];
  const sync = createProfileSync(async <T>(method: string, path: string, body?: unknown) => {
    paths.push(path);
    if (method === "PATCH") {
      writes.push(body);
      Object.assign(entries, (body as { set: object }).set);
      return { revision: String(++revision) } as T;
    }
    if (path.includes("?")) {
      return { revision: "1", entries: { ambient: false, compactGrid: false }, next: null } as T;
    }
    if (revision === 1) {
      return { revision: "1", entries: { textScale: 1 }, next: "cursor" } as T;
    }
    return { revision: String(revision), entries: { ...entries }, next: null } as T;
  }, () => 1);
  expect((await sync.read("preferences")).entries).toEqual(entries);
  const first = sync.change("preferences", { set: { ambient: true } });
  const second = sync.change("preferences", { set: { compactGrid: true } });
  expect((await first).entries).toEqual({ ambient: true, compactGrid: false, textScale: 1 });
  expect((await second).entries).toEqual({ ambient: true, compactGrid: true, textScale: 1 });
  expect(paths[1]).toBe("/v1/profile/preferences?after=cursor&revision=1");
  expect(writes).toEqual([
    { revision: "1", set: { ambient: true }, remove: undefined },
    { revision: "2", set: { compactGrid: true }, remove: undefined },
  ]);
});

test("profile sync requires a fresh read before applying an edit after conflict", async () => {
  let revision = "3";
  let writes = 0;
  const sync = createProfileSync(async <T>(method: string, _path: string, body?: unknown) => {
    if (method === "GET") return { revision, entries: {}, next: null } as T;
    writes++;
    if ((body as { revision: string }).revision !== revision) throw new ApiError("conflict", 409, "conflict");
    revision = "5";
    return { revision } as T;
  }, () => 1);
  expect(await problem(sync.change("saved", { set: { movie: true } }))).toBe("conflict");
  await sync.read("saved");
  revision = "4";
  const stale = sync.change("saved", { set: { movie: true } });
  const queued = sync.change("saved", { set: { other: true } });
  expect(await problem(stale)).toBe("conflict");
  expect(await problem(queued)).toBe("conflict");
  expect(writes).toBe(1);
  await sync.read("saved");
  expect(await problem(sync.change("saved", { revision: "3", set: { movie: true } }))).toBe("conflict");
  expect((await sync.change("saved", { set: { other: true } })).revision).toBe("5");
  expect(writes).toBe(2);
});

test("profile sync does not apply data or send a queued write after an account switch", async () => {
  let version = 1;
  let complete!: (page: ProfileSnapshot<"saved"> & { next: string | null }) => void;
  let began!: () => void;
  const started = new Promise<void>((resolve) => { began = resolve; });
  const oldPage = new Promise<ProfileSnapshot<"saved"> & { next: string | null }>((resolve) => {
    complete = resolve;
  });
  const requests: string[] = [];
  const sync = createProfileSync(async <T>(method: string, path: string) => {
    requests.push(method + " " + path);
    if (version === 1) {
      began();
      return oldPage as T;
    }
    return { revision: "0", entries: {}, next: null } as T;
  }, () => version);
  const read = problem(sync.read("saved"));
  const write = problem(sync.change("saved", { set: { "old-movie": true } }));
  await started;
  version++;
  expect((await sync.read("saved")).entries).toEqual({});
  complete({ revision: "1", entries: { "old-movie": true }, next: "old-cursor" });
  expect(await read).toBe("unauthorized");
  expect(await write).toBe("unauthorized");
  expect(requests).toEqual(["GET /v1/profile/saved", "GET /v1/profile/saved"]);
});

test("listening history passes the cursor through as one query value", async () => {
  const cursor = "2026-12-20T01:00:00+00:00/09cdf862-8967-4a2d-b1ab-aef8234263be";
  const sync = createProfileSync(async <T>(method: string, path: string) => {
    expect(method).toBe("GET");
    expect(path).toBe("/v1/profile/history?before=" + encodeURIComponent(cursor));
    return { entries: [], next: null } as T;
  }, () => 1);
  expect(await sync.listeningHistory(cursor)).toEqual({ entries: [], next: null });
});
