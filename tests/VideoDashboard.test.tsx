import { expect, open, test } from "nsh/test";
import { network, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

async function films(mode: "work" | "empty" | "error") {
  const state = serverState();
  if (mode === "empty") state.engine.markers.libraries.length = 0;
  const answers = network(state);
  let fail = mode === "error";
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    network: Object.fromEntries(
      Object.entries(answers).map(([key, answer]) => [key, (r: Parameters<typeof answer>[0]) => {
        const path = new URL(r.url).pathname;
        if (path === "/v1/admin/markers" && fail) {
          fail = false;
          return { status: 500, body: {} };
        }
        if (path === "/v1/admin/queues") {
          return {
            body: [
              { name: "markers", running: 2, waiting: 5, discarded: 3 },
              { name: "video_preparation", running: 0, waiting: 4, discarded: 0, paused: true },
              { name: "library", running: 1, waiting: 300, discarded: 1 },
            ],
          };
        }
        if (path === "/v1/admin/history/jobs" && mode === "work") {
          return {
            body: [{
              at: new Date().toISOString(),
              queue: "video_preparation",
              done: 7,
              failed: 0,
            }],
          };
        }
        return answer(r);
      }]),
    ),
    storage: signedInStorage,
  });
  await app.press("id:settings");
  await openArea(app, "Films and TV");
  return app;
}

test("video work counts only video jobs and opens Activity without planning previews", async () => {
  const app = await films("work");
  await app.waitFor("id:video-hours-plot");
  await app.waitFor("id:need-video-markers");
  expect(app.texts()).toContain("Intros and credits found");
  expect(app.texts()).toContain("of 3,196 videos");
  expect(app.texts()).toContain("2,346");
  expect(app.texts()).toContain("3 jobs failed.");
  expect(app.texts()).toContain("9");
  expect(app.shows("id:need-video-video_preparation")).toBe(true);
  expect(app.shows("id:need-video-library")).toBe(false);
  expect(app.requests().some((r) => r.url.includes("/admin/previews"))).toBe(false);
  await app.setViewport(360, 844);
  const found = app.layout("id:video-times-found")!;
  expect(found.width).toBeGreaterThan(300);
  const plot = app.layout("id:video-hours-plot")!;
  expect(plot.x + plot.width).toBeLessThan(360);
  await app.press("id:need-video-markers");
  await app.waitFor("id:activity-jobs");
});

test("a server without video libraries offers setup", async () => {
  const app = await films("empty");
  await app.waitFor("id:video-setup");
  expect(app.shows("id:video-hours-plot")).toBe(false);
  await app.press("id:video-setup");
  await app.waitFor("id:add-library");
});

test("failed skip counts can be retried on a day without video jobs", async () => {
  const app = await films("error");
  await app.waitFor("id:video-times-error");
  await app.press("id:video-times-retry");
  await app.waitUntil(() => !app.shows("id:video-times-error"));
  await app.waitFor("text:No finished jobs in the last 24 hours.");
  await app.press("id:area-Skip intro/credits");
  await app.waitFor("id:online-markers");
});
