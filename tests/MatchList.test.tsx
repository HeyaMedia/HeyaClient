// The rows of "All matches" do not wait for the server's counting.
import { expect, open, test } from "nsh/test";
import type { Schema } from "../api/client";
import { origin, signedInStorage } from "../fixtures/server";

const row = (n: number): Schema["ReviewRow"] => ({
  id: "00000001-0000-4000-8000-" + String(n).padStart(12, "0"),
  title: "Film " + n,
  kind: "movie",
  files: 1,
  candidates: [],
  candidates_pending: false,
  kept: false,
  absolute_order: false,
  duplicates: [],
  enabled: true,
  evidence: "",
  has_lookup: true,
  parsed: { title: "Film " + n, episodes: [] },
  reason: "needs_selection",
  reason_text: "Several records could fit. Pick one.",
  reason_say: [],
  sidecars: [],
  state: "ready",
  status: "pending",
  version: "1",
});
const counts = (total: number) => ({
  total,
  pending: total,
  retryable: 0,
  blocked: 0,
  rejected: 0,
  matched: 0,
  groups: {},
  guests: {},
  kinds: {},
  not_found: {},
  settles: {},
});

/** A server that counts for `wait` milliseconds, or one that does not know `later`. */
async function start(server: { wait: number } | "whole") {
  const asked = { rows: 0, counts: 0 };
  const app = await open("./support/MatchListApp.tsx", {
    width: 1100,
    height: 900,
    storage: signedInStorage,
    network: {
      ["GET " + origin + "/v1/admin/libraries/a-1/review*"]: (r) => {
        const query = new URL(r.url).searchParams;
        if (query.get("part") === "counts" && server !== "whole") {
          asked.counts++;
          return { body: { rows: [], counts: counts(30) }, delay: server.wait };
        }
        asked.rows++;
        const from = Number(query.get("offset"));
        const rows = Array.from({ length: from ? 5 : 25 }, (_, n) => row(from + n + 1));
        return server === "whole" || query.get("q")
          ? { body: { rows, counts: counts(30) } }
          : { body: { rows, counts: null, counts_pending: true } };
      },
    },
  });
  await app.waitFor("text:Film 1 · Movie");
  return { app, asked };
}

test("the rows show before the counts, and another page does not count again", async () => {
  const { app, asked } = await start({ wait: 1500 });
  expect(app.texts()).not.toContain("30 items");
  expect(app.accessibility("Next")?.disabled ?? false).toBe(false);
  await app.waitFor("text:30 items", { timeout: 5000 });
  await app.press("Next");
  await app.waitFor("text:Film 26 · Movie");
  expect(app.texts()).toContain("30 items");
  expect(asked).toEqual({ rows: 2, counts: 1 });
  // The press asks for everything anew.
  await app.press("Refresh");
  await app.waitUntil(() => asked.counts === 2);
});

test("a server that sends rows and counts together is asked once", async () => {
  const { app, asked } = await start("whole");
  await app.waitFor("text:30 items");
  expect(asked).toEqual({ rows: 1, counts: 0 });
});
