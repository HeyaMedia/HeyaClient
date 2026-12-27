// Settings › Import and export, with sample answers only.
import { open, test } from "nsh/test";
import { network, origin, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

const path = origin + "/v1/account/scrobbling/listenbrainz/import";
const job = {
  state: "running",
  total: null as number | null,
  read: 0,
  added: 0,
  already_here: 0,
  unmatched: 0,
  repeated: 0,
  unreadable: 0,
  error: null as string | null,
};

test("an import of earlier plays says where it is and what it found", async () => {
  const state = serverState();
  state.scrobbling.listenbrainz = {
    user_name: "a listener with a rather long name",
    last_sent_at: null,
    waiting: 0,
    refused: false,
    loves: false,
  } as never;
  let answer: typeof job | null = null;
  let away = false;
  const normal = network(state);
  const app = await open("../App.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
    storage: signedInStorage,
    network: Object.fromEntries(
      Object.entries(normal).map(([key, route]) => [key, (r: { url: string; method: string }) => {
        if (r.url !== path) return route(r as never);
        if (away) return { status: 503, body: { code: "service_unavailable" } };
        if (r.method === "POST") answer = { ...job };
        return { body: { import: answer } };
      }]),
    ),
  });
  const says = (part: string) =>
    app.waitUntil(() => app.texts().some((line) => line.includes(part)), { timeout: 10_000 });
  await app.press("id:settings");
  await openArea(app, "Import and export");
  await app.waitFor("id:listenbrainz-import-start");
  await says("Adds what you played elsewhere");
  await app.press("id:listenbrainz-import-start");
  await says("Starting…");

  answer = { ...job, total: 1200, read: 500, added: 1, unmatched: 1 };
  await says("Read 500 of 1,200 · added 1 play · 1 not in your libraries");
  away = true;
  await says("The server does not answer.");
  away = false;

  answer = { ...job, state: "failed", read: 500, added: 40, error: "service_unavailable" };
  await says("The service did not answer. Try again later. Added 40 plays before that.");
  await app.press("id:listenbrainz-import-start");
  await says("Starting…");

  answer = { ...job, state: "done", read: 1200, added: 900, already_here: 1, unmatched: 299 };
  await says(
    "Added 900 plays · 1 was here already · 299 are of songs that you don't have here",
  );
  await app.press("id:listenbrainz-import-start");
  answer = { ...job, state: "done", read: 1015, added: 1000, repeated: 12, unreadable: 3 };
  await says(
    "Added 1,000 plays · 12 double reports left out · 3 without a title, an artist or a readable time",
  );
  // The words of the old group still lead here.
  await app.type("id:settings-search", "listening services");
  await app.waitFor("id:find-Import and export-Last.fm");
  await says("Last.fm needs a free API key before anyone here can connect.");
  await app.waitFor("id:lastfm-set-up");
});
