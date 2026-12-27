// The review of one item always offers a decision.
import { expect, open, test } from "nsh/test";
import type { MatchAssessment } from "../api/libraryReview";
import { origin, signedInStorage } from "../fixtures/server";

const match: MatchAssessment = {
  id: "00000001-0000-4000-8000-000000000001",
  review_id: "00000001-0000-4000-8000-000000000001",
  kind: "movie",
  confidence: "verified_ids",
  display_title: "Harbor",
  downloaded: true,
  embedded_titles: [],
  identifiers: [{ scheme: "imdb", local: "tt0000001", provider: "tt0000001" }],
  local_title: "Harbour",
  reasons: ["matching_id"],
  sidecar_titles: ["Hafen"],
};
async function start(which: string) {
  const app = await open("./support/ReviewApp.tsx", {
    width: 1100,
    height: 900,
    storage: signedInStorage,
    network: {
      ["GET " + origin + "/*"]: () => ({ body: match }),
      ["POST " + origin + "/*"]: () => ({ status: 204 }),
    },
  });
  await app.waitFor("id:open-" + which);
  await app.press("id:open-" + which);
  const sent = () =>
    app.requests().filter((r) => r.method === "POST")
      .map((r) => [new URL(r.url).pathname.split("/").at(-1), JSON.parse(r.body!)]);
  return { app, sent };
}

test("a match in doubt shows every side, and one press keeps it", async () => {
  const { app, sent } = await start("doubt");
  await app.waitFor("text:The NFO file says");
  for (const text of ["Harbour", "Hafen", "Heya shows", "Harbor"]) {
    expect(app.texts()).toContain(text);
  }
  expect(app.texts().some((t) => t.startsWith("Both sides have the same ID"))).toBe(true);
  expect(app.shows("id:review-leave")).toBe(false);
  // The search waits until someone wants another title.
  expect(app.shows("id:review-find")).toBe(false);
  await app.press("id:review-another");
  await app.waitFor("id:review-find");
  await app.press("id:review-keep");
  await app.waitFor("text:Kept the match of “Harbor”.");
  expect(sent().length).toBe(1);
  expect(sent()[0][1]).toMatchObject({ action: "keep" });
});

test("a song shows what its places say about the album, and one press keeps the album", async () => {
  const { app, sent } = await start("song");
  await app.waitFor("text:The album");
  for (const text of ["The NFO file says", "Harbor Nights", "Heya shows", "Harbor Lights"]) {
    expect(app.texts()).toContain(text);
  }
  await app.press("id:review-keep-album");
  await app.waitFor("text:Kept the matches of 2 songs.");
  expect(sent().map(([, body]) => body.action)).toEqual(["keep", "keep"]);
});

test("an item without a match offers its best suggestion", async () => {
  const { app, sent } = await start("unmatched");
  await app.waitFor("id:review-yes");
  expect(app.shows("id:review-compare")).toBe(true);
  expect(app.shows("id:review-find")).toBe(true);
  expect(app.shows("id:review-keep")).toBe(false);
  await app.press("id:review-yes");
  await app.waitUntil(() => sent().length === 1);
  expect(sent()[0]).toMatchObject([
    "select",
    { choice: "00000003-0000-4000-8000-000000000000" },
  ]);
});
