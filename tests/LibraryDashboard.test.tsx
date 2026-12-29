import { expect, open, test } from "nsh/test";
import { network, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

async function dashboard(mode: "busy" | "empty" | "first" | "error") {
  const state = serverState();
  if (mode === "empty") state.libraries.length = 0;
  const answers = network(state);
  let failed = mode === "error";
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    network: Object.fromEntries(
      Object.entries(answers).map(([key, answer]) => [key, (r: Parameters<typeof answer>[0]) => {
        const path = new URL(r.url).pathname;
        if (path === "/v1/admin/library-cards") {
          if (failed) {
            failed = false;
            return { status: 500, body: {} };
          }
          return {
            body: {
              libraries: state.libraries.map((l, i) => ({
                id: l.id,
                kind: l.kind,
                name: l.name,
                items: {},
                pictures: [],
                notes: 0,
                files: 100,
                bytes: 800000,
                problems: i === 0 ? 3 : 0,
              })),
            },
          };
        }
        if (path === "/v1/admin/history/jobs" && mode === "first") {
          return {
            body: [{ at: new Date().toISOString(), queue: "artwork", done: 42, failed: 0 }],
          };
        }
        return answer(r);
      }]),
    ),
    storage: signedInStorage,
  });
  await app.press("id:settings");
  await openArea(app, "Library dashboard");
  return { app, state };
}

test("library issues open the right library and back returns to the dashboard", async () => {
  const { app, state } = await dashboard("busy");
  const id = state.libraries[0].id;
  const plot = "id:library-hours-plot";
  await app.waitFor(plot);
  await app.waitFor("id:need-issues-" + id);
  expect(app.texts()).toContain("3 files are missing or cannot be read");
  await app.press("id:need-issues-" + id);
  await app.waitFor("id:library-tab-issues");
  expect(app.accessibility("id:library-tab-issues")?.selected).toBe(true);
  await app.waitUntil(() => app.requests().some((r) => r.url.includes("/" + id + "/issues")));
  await app.press("id:library-back-to-grid");
  await app.waitFor(plot);
  await app.setViewport(360, 844);
  const bounds = app.layout(plot)!;
  expect(bounds.x + bounds.width).toBeLessThan(360);
  await app.press("id:area-Libraries");
  await app.waitFor("id:add-library");
});

test("a new server leads to setup and has no invented activity", async () => {
  const { app } = await dashboard("empty");
  await app.waitFor("id:library-setup");
  expect(app.shows("id:library-hours-plot")).toBe(false);
  await app.press("id:library-setup");
  await app.waitFor("id:add-library");
});

test("other jobs do not count as library history", async () => {
  const { app } = await dashboard("first");
  await app.waitFor("text:No finished jobs in the last 24 hours.");
  expect(app.shows("id:library-hours-plot")).toBe(false);
});

test("library counts can be retried without losing the job history", async () => {
  const { app, state } = await dashboard("error");
  await app.waitFor("id:library-counts-error");
  await app.waitFor("id:library-hours-plot");
  await app.press("id:library-counts-retry");
  await app.waitFor("id:need-issues-" + state.libraries[0].id);
  expect(app.shows("id:library-counts-error")).toBe(false);
});
