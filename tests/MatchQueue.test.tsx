import { expect, open, test } from "nsh/test";
import type { ReviewRow } from "../api/libraryReview";
import { reviewQueue } from "../fixtures/matching";
import { network, origin, serverState, signedInStorage } from "../fixtures/server";

const run = id(7000);
/** A run that looks, waits for a yes, fixes and can be taken back. */
function fixes() {
  let state = "";
  let undone = 0;
  const example = (n: number, record_title?: string) => ({
    id: id(7100 + n),
    title: "Harbor Lights " + n,
    artist: "The Quiet",
    year: 1998,
    record_title,
    record_artist: record_title && "The Quiet",
    record_year: record_title ? 1998 : undefined,
  });
  return {
    sent: [] as unknown[],
    undo: () => (undone = 40, { restored: [id(7101)], kept: [], remaining: 0 }),
    answer(method: string, body: { dry_run?: boolean; run?: string }) {
      if (method !== "GET") this.sent.push(body);
      if (method === "POST") state = body.dry_run ? "looking" : "fixing";
      else if (state === "looking" && method === "GET" && this.sent.length) state = "found";
      else if (state === "fixing" && method === "GET") state = "done";
      return {
        fix: state
          ? {
            run,
            state,
            paused: false,
            created_at: new Date().toISOString(),
            total: 50,
            examined: state === "looking" ? 10 : 50,
            fixable: 40,
            fixed: state === "done" ? 40 : 0,
            undone,
            rules: [{
              code: "songs",
              kind: "album",
              count: 40,
              examples: [example(1, "Harbor Lights")],
            }],
            left: [{ code: "no_candidates", kind: "track", count: 10, examples: [example(2)] }],
          }
          : null,
      };
    },
  };
}

/** A server with a trash. It refuses the first move, as when a file changed meanwhile. */
function bin() {
  const sent: { count?: number; items: string[] }[] = [];
  const deleted: object[] = [];
  let removed: string[] = [];
  const at = new Date().toISOString();
  return {
    sent,
    deleted,
    restored: false,
    answer(method: string, path: string, body: { count?: number; items: string[] }) {
      if (path.endsWith("/restore")) {
        this.restored = true;
        const files = removed.length;
        removed = [];
        return { body: { id: id(8000), files, failed: [] } };
      }
      if (path.endsWith("/delete/preview")) {
        return {
          body: {
            removals: [id(8000)],
            count: removed.length,
            size_bytes: 3000,
            files: removed.map((_, n) => ({
              removal_id: id(8000),
              library_path_id: id(1),
              path: "Unsorted/" + n + ".flac",
              size_bytes: 1000,
            })),
          },
        };
      }
      if (path.endsWith("/delete")) {
        deleted.push(body);
        if (deleted.length === 1) return { status: 409, body: { code: "list_changed" } };
        const files = removed.length;
        removed = [];
        return { body: { files, size_bytes: 3000, failed: [] } };
      }
      if (method === "GET") {
        return {
          body: removed.length
            ? [{
              id: id(8000),
              files: removed.length,
              size_bytes: 3000,
              removed_at: at,
              removed_by: "Ada",
              old: false,
              examples: ["Unsorted/noise.flac"],
              folders: ["/media/music/.heya-trash/2026-12-26"],
            }]
            : [],
        };
      }
      if (path.endsWith("/preview")) {
        return {
          body: {
            count: body.items.length,
            size_bytes: 3000,
            files: body.items.map((item, n) => ({
              id: item,
              library_path_id: id(1),
              path: "Unsorted/" + n + ".flac",
              class: "primary",
              size_bytes: 1000,
            })),
            titles: body.items.map((item, n) => ({
              id: item,
              title: "Noise " + n,
              kind: "track",
              plays: n === 1 ? 4 : 0,
              loved: 0,
              playlists: 0,
              stays: false,
            })),
            blocked: [],
            folder: ".heya-trash",
            days: 30,
          },
        };
      }
      sent.push(body);
      if (sent.length === 1) return { status: 409, body: { code: "list_changed" } };
      removed = body.items;
      return { body: { id: id(8000), files: removed.length, failed: [] } };
    },
  };
}

interface Sent {
  dry_run?: boolean;
  run?: string;
  action?: string;
  rules?: string[];
  items?: string[];
}
async function queue(
  fix?: { answer: (method: string, body: Sent) => unknown; undo: () => unknown },
  trash?: ReturnType<typeof bin>,
  /** The AI provider is ready to suggest matches. */
  ai = false,
) {
  const state = serverState();
  const library = state.libraries.find((l) => l.kind === "music")!;
  library.enrich = true;
  const review = reviewQueue();
  const base = network(state);
  const app = await open("../App.tsx", {
    width: 1360,
    height: 1000,
    platform: "macos",
    storage: signedInStorage,
    network: {
      ["GET " + origin + "/v1/admin/ai"]: () => ({
        body: ai
          ? { state: "ready", tasks: [{ name: "tidy", on: true }] }
          : { state: "off", tasks: [] },
      }),
      ...Object.fromEntries(
        Object.entries(base).map(([key, answer]) => [key, (r: Parameters<typeof answer>[0]) => {
          const url = new URL(r.url);
          const path = url.pathname;
          const body = () => JSON.parse(r.body ?? "null");
          if (fix && path.endsWith("/review/fix")) return { body: fix.answer(r.method, body()) };
          if (trash && path.startsWith("/v1/admin/trash")) {
            return trash.answer(r.method, path, body());
          }
          if (fix && path.endsWith("/review/undo")) return { body: fix.undo() };
          if (path.endsWith("/sample")) {
            return {
              body: { url: "/v1/files/x/sample?ticket=t", expires_in_seconds: 600, start_ms: 0 },
            };
          }
          if (path === "/v1/admin/libraries/" + library.id + "/review") {
            if (url.searchParams.get("songs")) {
              const wanted = url.searchParams.get("q");
              url.searchParams.delete("q");
              const row = review.page(url).rows.length ? review.row(wanted!) : undefined;
              return { body: { rows: row ? [withEdition(row)] : [] } };
            }
            return { body: review.page(url) };
          }
          if (path === "/v1/admin/libraries/" + library.id + "/review/approve") {
            return { body: review.approve(body()) };
          }
          if (path === "/v1/admin/libraries/" + library.id + "/review/undo") {
            return { body: review.undo(body()) };
          }
          if (path === "/v1/admin/libraries/" + library.id + "/review/select") {
            return { body: review.choose(body()) };
          }
          if (/^\/v1\/admin\/metadata\/[^/]+\/matches$/.test(path)) {
            return {
              body: [
                { id: id(901), title: "Silver Rivers", date: "1998", already_linked: false },
                { id: id(902), title: "Silver River", date: "2004", already_linked: true },
              ],
            };
          }
          if (path === "/v1/admin/libraries/" + library.id + "/files") {
            const from = Number(url.searchParams.get("offset") ?? 0);
            const most = Math.min(200, Number(url.searchParams.get("limit")));
            return { body: { files: loose.slice(from, from + most), total: loose.length } };
          }
          const select = /^\/v1\/admin\/metadata\/([^/]+)\/select$/.exec(path);
          if (select) return { body: review.select(select[1], body().choice, body().batch) };
          return answer(r);
        }]),
      ),
    },
  });
  await app.press("id:settings");
  await app.press("id:side-Metadata");
  await app.press("id:area-Match choices");
  await app.waitFor("id:queue-all-" + library.id);
  await app.press("id:queue-all-" + library.id);
  await app.waitFor("id:queue-group-" + library.id + "-all");
  const pages = () =>
    app.requests().filter((r) =>
      r.url.startsWith(origin + "/v1/admin/libraries/" + library.id + "/review?")
    ).length;
  return { app, review, library: library.id, pages };
}
function id(n: number) {
  return "00000003-0000-4000-8000-" + n.toString(16).padStart(12, "0");
}

/** The row as the server sends it with the songs of each album. */
const withEdition = (row: ReviewRow): ReviewRow => ({
  ...row,
  candidates: row.candidates.map((c) => ({
    ...c,
    edition: {
      title: c.title,
      date: "1998-05-04",
      country: "DK",
      media: "CD",
      songs: ["Low Tide", "Lanterns", "Undertow"].map((title, n) => ({
        title,
        disc: 1,
        position: n + 1,
        duration_ms: 200_000 + n * 1000,
        here: n < 2,
      })),
    },
  })),
});

/** Files without a title, more than the server gives at once. */
const loose = Array.from({ length: 250 }, (_, n) => ({
  file_id: id(5000 + n),
  folder: "Unsorted",
  path: "Unsorted/" + n + ".flac",
  size_bytes: 1000,
  assigned: false,
  items: [],
  parsed: { episodes: [] },
}));

const album = (n: number) => id(3252 + n);
/** The artists come last. Their numbers start at 0. */
async function artists() {
  const opened = await queue();
  await opened.app.press("id:queue-kind-" + opened.library + "-artist");
  await opened.app.waitFor("id:undecided-" + id(0));
  return opened;
}

test("albums come first, and each step says what is left", async () => {
  const { app, library } = await queue();
  await app.waitFor("id:undecided-" + album(0));
  expect(app.shows("id:queue-kind-" + library + "-all")).toBe(false);
  // The groups count the whole library, not only the loaded rows.
  expect(app.texts()).toContain("696 albums need your choice  ·  174 have a likely match");
  await app.press("id:queue-group-" + library + "-same_name");
  await app.waitUntil(() => app.accessibility("id:open-" + album(1)) === null);
  await app.waitUntil(() => app.texts().includes("Songs 180"));
  await app.press("id:queue-kind-" + library + "-artist");
  await app.waitUntil(() => app.texts().some((t) => /^Same name 6\d\d$/.test(t)));
  await app.press("id:queue-group-" + library + "-all");
  await app.waitFor("id:undecided-" + id(0));
  expect(app.texts()).toContain("Select the 40 shown");
  await app.press("id:queue-more-" + library);
  await app.waitUntil(() => app.texts().includes("Select the 80 shown"));
});

test("a row says why its suggestion fits, also when the artist and year are known", async () => {
  const { app } = await queue();
  await app.waitFor("id:undecided-" + album(0));
  expect(app.texts()).toContain("The title is the same. 3 candidates have this title.");
  expect(app.texts().some((t) => t.endsWith("1 of 3"))).toBe(true);
  expect(app.texts()).toContain(
    "12 songs here, 14 there. 1998 here, 2001 there. The title differs.",
  );
  // Editions of one album can have different numbers of songs.
  await app.press("id:open-" + album(1));
  await app.waitFor("text:12 songs here, 10 to 14 there. The title differs.");
});

test("several suggestions are accepted at once after a confirmation", async () => {
  const { app, review, library } = await artists();
  await app.press("id:pick-" + id(0));
  await app.press("id:pick-" + id(1));
  await app.press("id:queue-accept-" + library);
  await app.waitFor("id:confirm-action");
  expect(review.chosen.size).toBe(0);
  expect(app.texts().some((x) => x.startsWith("Some likely matches are wrong."))).toBe(true);
  await app.press("id:confirm-action");
  await app.waitUntil(() => review.chosen.size === 2);
  await app.waitUntil(() => !app.accessibility("id:open-" + id(0)));
  // One press is one step back.
  await app.waitFor("text:Undo 2 matches");
  await app.press("id:queue-undo-" + library);
  await app.waitUntil(() => review.chosen.size === 0);
  await app.waitFor("text:2 items wait again.");
});

test("the likely matches are accepted together, after a look at the list", async () => {
  const { app, review, library } = await artists();
  await app.waitFor("id:accept-certain-" + library);
  await app.press("id:accept-certain-" + library);
  await app.waitFor("id:clear-accept");
  // Reading the list changes nothing yet.
  expect(review.chosen.size).toBe(0);
  await app.press("id:clear-accept");
  await app.waitUntil(() => review.chosen.size > 0);
  await app.waitFor("id:queue-undo-" + library);
});

test("the matches go by one after the other, with the files beside the suggestion", async () => {
  const { app, review, library } = await artists();
  await app.waitFor("id:queue-run-" + library);
  await app.press("id:queue-run-" + library);
  await app.waitFor("id:run-yes");
  // The names of the files stand there without a further press.
  await app.waitFor("text:0.flac");
  await app.press("id:run-yes");
  await app.waitUntil(() => review.chosen.size === 1);
  expect(review.chosen.has(id(0))).toBe(true);
  await app.press("id:run-undo");
  await app.waitUntil(() => review.chosen.size === 0);
  await app.press("id:run-skip");
  await app.press("id:run-yes");
  await app.waitUntil(() => review.chosen.size === 1);
  expect(review.chosen.has(id(1))).toBe(true);
});

test("the keyboard opens an item, chooses by number and goes on to the next", async () => {
  const { app, review } = await queue();
  // "Review all" puts the keyboard on the first row.
  await app.waitFor("id:undecided-" + album(0));
  await new Promise((done) => setTimeout(done, 100));
  await app.keyboard.press("x");
  await app.waitFor("text:Accept 1 suggestion");
  // The focus follows in the next task.
  const settled = () => new Promise((done) => setTimeout(done, 50));
  await app.keyboard.press("down");
  await settled();
  await app.keyboard.press("up");
  await settled();
  await app.keyboard.press("return");
  await app.waitFor("id:candidate-" + album(0) + "-1");
  await app.keyboard.press("2");
  await app.waitUntil(() => review.chosen.size === 1);
  expect(review.chosen.get(album(0))).toBe("00000005-0000-4000-8000-000000000cb4");
  await app.waitFor("id:candidate-" + album(1) + "-0");
  // U takes the last choice back, and its row stands in the list again.
  await settled();
  await app.keyboard.press("u");
  await app.waitUntil(() => review.chosen.size === 0);
  await app.waitFor("id:undecided-" + album(0));
});

test("another record is found and used, and asks again when it is taken", async () => {
  const { app } = await artists();
  await app.waitFor("id:undecided-other-" + id(4));
  await app.press("id:undecided-other-" + id(4));
  await app.waitFor("id:review-find");
  expect(app.shows("id:review-entity")).toBe(false);
  await app.press("id:review-search");
  await app.waitFor("id:review-use-" + id(902));
  const sent = () => app.requests().filter((r) => r.method === "POST" && r.url.endsWith("/review"));
  await app.press("id:review-use-" + id(902));
  await app.waitUntil(() => app.texts().includes("Use it anyway"));
  expect(sent().length).toBe(0);
  await app.wait(300);
  await app.press("id:review-use-" + id(901));
  await app.waitUntil(() => sent().length === 1);
  expect(sent()[0].body).toContain(id(901));
});

test("what needs no choice stands folded, and only the open list is read", async () => {
  const { app, library } = await queue();
  const fold = "id:queue-not_found-" + library + "-fold";
  await app.waitFor(fold);
  expect(app.texts()).toContain("Not found anywhere  60");
  const read = () => app.requests().filter((r) => r.url.includes("group=not_found")).length;
  expect(read()).toBe(0);
  await app.press(fold);
  await app.waitUntil(() => read() === 1);
  await app.waitFor("id:queue-not_found-more");
  await app.press("id:queue-not_found-more");
  await app.waitFor("id:queue-not_found-more", { state: "gone" });
  // The songs have another list: they follow their album.
  await app.press("id:queue-kind-" + library + "-track");
  await app.waitFor("text:Settles itself  3");
});

test("albums that the server accepted by itself can be taken back, one or all", async () => {
  const { app, library } = await queue();
  await app.press("id:accepted-" + library + "-fold");
  await app.waitFor("id:accepted-undo-" + id(9200));
  const undone = () =>
    app.requests().filter((r) => r.url.endsWith("/review/undo")).map((r) => JSON.parse(r.body!));
  await app.press("id:accepted-undo-" + id(9200));
  await app.waitFor("id:accepted-undo-" + id(9200), { state: "gone" });
  expect(undone()[0].items).toEqual([id(9200)]);
  expect(app.texts()).toContain("Show more of 69");
  await app.press("id:accepted-undo-all-" + library);
  await app.waitFor("text:Undo 69 albums?");
  expect(undone().length).toBe(1);
  await app.press("id:confirm-action");
  await app.waitFor("text:69 albums wait for your choice again.");
  expect(undone()[1].items).toBe(undefined);
  await app.waitFor("text:No album is accepted automatically now.");
});

test("files without a title go on past the 200 that the server gives at once", async () => {
  const { app } = await queue();
  await app.press("id:files-by-hand-fold");
  await app.waitFor("id:loose-more");
  await app.press("id:loose-more");
  await app.press("id:loose-more");
  await app.waitUntil(() => app.texts().some((line) => line.includes("249.flac")));
  expect(app.shows("id:loose-more")).toBe(false);
});

test("the one by one view plays a sample and shows the songs of the suggested album", async () => {
  const { app, library } = await queue();
  await app.waitFor("id:queue-run-" + library);
  await app.press("id:queue-run-" + library);
  await app.waitFor("id:run-songs");
  expect(app.texts()).toContain("2 of its 3 songs are here");
  expect(app.texts()).toContain("3  Undertow");
  expect(app.texts()).toContain("3:20");
  await app.press("id:run-listen");
  await app.waitUntil(() =>
    app.requests().some((r) => r.method === "POST" && r.url.endsWith("/sample"))
  );
  await app.waitUntil(() => app.audio().some((c) => c.command === "open"));
  expect(app.audio().find((c) => c.command === "open")!.src).toBe(
    origin + "/v1/files/x/sample?ticket=t",
  );
  // The next item starts in silence.
  await app.press("id:run-skip");
  await app.waitUntil(() => app.audio().at(-1)!.command === "close");
});

test("Heya looks first, fixes after a yes, and takes it back", async () => {
  const fix = fixes();
  const { app, library } = await queue(fix);
  await app.waitFor("id:guess-look");
  expect(app.shows("id:accept-certain-" + library)).toBe(false);
  await app.press("id:guess-look");
  await app.waitFor("id:guess-open");
  expect(fix.sent).toEqual([{ dry_run: true }]);
  expect(app.texts()).toContain("Heya can fix 40 of 50");
  await app.press("id:guess-open");
  await app.waitFor("id:plan-start");
  expect(app.texts()).toContain("LEFT FOR YOU  10");
  expect(fix.sent.length).toBe(1);
  await app.press("id:plan-start");
  await app.waitFor("id:guess-undo");
  expect(fix.sent[1]).toEqual({ dry_run: false, run });
  await app.press("id:guess-undo");
  await app.waitUntil(() => !app.shows("id:guess-undo"));
});

/** A run whose rules left three titles that an AI provider can look at. */
function asking() {
  const sent: { action?: string; rules?: string[]; items?: string[] }[] = [];
  let asked = 0;
  let going = false;
  const taken = new Set<string>();
  const suggestion = (n: number, why: string) => ({
    id: id(7200 + n),
    title: "Harbour Lites " + n,
    artist: "The Quiet",
    year: 1998,
    record_title: "Harbor Lights " + n,
    record_artist: "The Quiet",
    record_year: 1998,
    why,
    result: taken.has(id(7200 + n)) ? "fixed" : undefined,
  });
  return {
    sent,
    undo: () => ({ restored: [], kept: [], remaining: 0 }),
    answer(method: string, body: { action?: string; rules?: string[]; items?: string[] }) {
      if (method !== "GET") sent.push(body);
      if (body?.action === "ask") going = true;
      else if (going) {
        asked = 3;
        going = false;
      }
      for (const one of body?.items ?? []) taken.add(one);
      if (body?.rules?.includes("model")) [1, 2].forEach((n) => taken.add(id(7200 + n)));
      return {
        fix: {
          run,
          state: "found",
          paused: false,
          created_at: new Date().toISOString(),
          total: 3,
          examined: 3,
          fixable: asked,
          fixed: taken.size,
          undone: 0,
          asking: going,
          asked,
          to_ask: 3 - asked,
          ai_trouble: null,
          rules: asked
            ? [{
              code: "model",
              kind: "album",
              count: 2,
              examples: [
                suggestion(1, "Same songs, spelled the British way."),
                suggestion(2, "The second part of the same series."),
              ],
            }, {
              code: "model_likely",
              kind: "album",
              count: 1,
              examples: [suggestion(3, "The year is one off.")],
            }]
            : [],
          left: asked
            ? []
            : [{ code: "title_differs", kind: "album", count: 3, examples: [suggestion(1, "")] }],
        },
      };
    },
  };
}

test("the AI suggests matches for what is left, and each one is taken by hand", async () => {
  const fix = asking();
  const { app } = await queue(fix, undefined, true);
  await app.press("id:guess-open");
  await app.waitFor("text:Ask the AI about 3 titles");
  expect(app.shows("id:plan-start")).toBe(false);
  await app.press("id:suggest-ask");
  await app.waitFor("id:suggest-take-model", { timeout: 6000 });
  expect(fix.sent).toEqual([{ run, action: "ask" }]);
  expect(app.shows("text:Same songs, spelled the British way.")).toBe(true);
  // What is only likely stands folded.
  expect(app.shows("text:The year is one off.")).toBe(false);
  await app.press("id:suggest-one-" + id(7202));
  await app.waitFor("text:Take 1 match");
  expect(fix.sent[1]).toEqual({ dry_run: false, run, items: [id(7202)] });
  await app.press("id:suggest-take-model");
  await app.waitUntil(() => !app.shows("id:suggest-take-model"));
  expect(fix.sent[2]).toEqual({ dry_run: false, run, rules: ["model"] });
  expect(app.shows("id:suggest-take-model_likely")).toBe(true);
});

test("without a ready AI provider, nothing about AI shows in the run", async () => {
  const { app } = await queue(asking());
  await app.press("id:guess-open");
  await app.waitFor("id:plan-cancel");
  expect(app.shows("id:suggested")).toBe(false);
});

test("files that make no sense go to the trash after a look, and come back", async () => {
  const trash = bin();
  const { app, library } = await queue(undefined, trash);
  await app.waitFor("id:undecided-" + album(0));
  await app.waitUntil(() => app.accessibility("id:pick-" + album(0))?.disabled !== true);
  await app.press("id:pick-" + album(0));
  await app.press("id:pick-" + album(1));
  await app.press("id:queue-trash-" + library);
  await app.waitFor("text:Move 2 files to the trash?");
  // Nothing moved yet, and what somebody played stands first.
  expect(trash.sent).toHaveLength(0);
  expect(app.shows("id:trash-used")).toBe(true);
  const texts = app.texts();
  expect(texts.indexOf("Noise 1")).toBeLessThan(texts.indexOf("Noise 0"));

  await app.press("id:trash-move");
  await app.waitFor("id:trash-error");
  await app.waitUntil(() => app.accessibility("id:trash-move")?.disabled !== true);
  await app.press("id:trash-move");
  await app.waitUntil(() => app.texts().includes("Moved 2 files to the trash."));
  expect(trash.sent.at(-1)).toMatchObject({ count: 2, items: [album(0), album(1)] });

  await app.press("id:side-Library dashboard");
  await app.press("id:area-Libraries");
  await app.waitFor("id:put-back-" + id(8000));
  await app.press("id:put-back-" + id(8000));
  await app.press("id:confirm-action");
  await app.waitUntil(() => app.texts().includes("Put 2 files back."));
  expect(trash.restored).toBe(true);
  expect(app.shows("id:put-back-" + id(8000))).toBe(false);
});

test("files leave the trash for good only after a list and a second question", async () => {
  const trash = bin();
  const { app, library } = await queue(undefined, trash);
  await app.waitFor("id:undecided-" + album(0));
  await app.waitUntil(() => app.accessibility("id:pick-" + album(0))?.disabled !== true);
  await app.press("id:pick-" + album(0));
  await app.press("id:pick-" + album(1));
  await app.press("id:queue-trash-" + library);
  await app.waitFor("text:Move 2 files to the trash?");
  await app.press("id:trash-move");
  await app.waitFor("id:trash-error");
  await app.waitUntil(() => app.accessibility("id:trash-move")?.disabled !== true);
  await app.press("id:trash-move");
  await app.waitUntil(() => app.texts().includes("Moved 2 files to the trash."));

  await app.press("id:side-Library dashboard");
  await app.press("id:area-Libraries");
  await app.waitFor("id:delete-" + id(8000));
  // Nothing is old yet.
  expect(app.shows("id:delete-old")).toBe(false);
  await app.press("id:delete-" + id(8000));
  await app.waitFor("text:Delete 2 files for good?");
  expect(app.texts()).toContain("Unsorted/1.flac");
  expect(app.shows("id:delete-yes")).toBe(false);
  await app.press("id:delete-next");
  await app.waitFor("id:delete-sure");
  // A double click on the first button lands on the last one, which still rests.
  expect(app.enabled("id:delete-yes")).toBe(false);
  expect(trash.deleted).toHaveLength(0);
  await app.waitUntil(() => app.enabled("id:delete-yes"));

  // Other files than the ones shown: a new look and a new answer.
  await app.press("id:delete-yes");
  await app.waitFor("id:delete-error");
  await app.waitUntil(() => app.accessibility("id:delete-next")?.disabled !== true);
  expect(app.shows("id:delete-yes")).toBe(false);
  await app.press("id:delete-next");
  await app.waitUntil(() => app.enabled("id:delete-yes"));
  await app.press("id:delete-yes");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Deleted 2 files for good.")));
  expect(trash.deleted.at(-1)).toEqual({ removals: [id(8000)], count: 2, size_bytes: 3000 });
  expect(app.shows("id:delete-" + id(8000))).toBe(false);
});

test("a server without a trash offers no removal", async () => {
  const { app, library } = await queue();
  await app.waitFor("id:undecided-" + album(0));
  await app.press("id:pick-" + album(0));
  await app.waitFor("id:queue-accept-" + library);
  expect(app.shows("id:queue-trash-" + library)).toBe(false);
});
