import { expect, open, test } from "nsh/test";
import { network, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

async function streaming(mode: "full" | "empty" | "error") {
  const state = serverState();
  if (mode === "full") {
    state.hardware.cooling_down = 1;
    state.engine.conversions.video_jobs = 1;
  } else {
    state.playback.length = 0;
    state.engine.conversions.active_jobs = 0;
  }
  let fail = mode === "error";
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    network: Object.fromEntries(
      Object.entries(network(state)).map((
        [key, answer],
      ) => [key, (r: Parameters<typeof answer>[0]) => {
        if (new URL(r.url).pathname === "/v1/admin/history") {
          if (fail) {
            fail = false;
            return { status: 500, body: {} };
          }
          if (mode === "empty") return { body: { step_seconds: 900, points: [] } };
        }
        return answer(r);
      }]),
    ),
    storage: signedInStorage,
  });
  await app.press("id:settings");
  await openArea(app, "Streaming");
  return app;
}

test("streaming shows both histories and links to the limit and the hardware", async () => {
  const app = await streaming("full");
  await app.waitFor("id:stream-history-count-plot");
  await app.waitFor("id:stream-history-jobs-plot");
  await app.waitFor("id:need-capacity");
  expect(app.texts()).toContain("1 of 1");
  // The last saved sample in the fixture has zero of both. The charts end at the live reading.
  expect(app.accessibility("id:stream-history-count")?.label).toContain("Streams: 2,");
  expect(app.accessibility("id:stream-history-jobs")?.label).toContain("Conversions: 1,");
  expect(app.texts()).toContain(
    "A video conversion failed. Heya will try that method again later.",
  );
  expect(app.shows("id:video-jobs-3")).toBe(false);
  await app.press("id:need-capacity");
  await app.waitFor("id:video-jobs-3");
  await app.press("id:area-Streaming");
  await app.waitFor("id:need-hardware");
  await app.setViewport(360, 844);
  for (const id of ["stream-history-count", "stream-history-jobs", "attention"]) {
    const bounds = app.layout("id:" + id)!;
    expect(bounds.x + bounds.width).toBeLessThan(360);
  }
  await app.press("id:need-hardware");
  await app.waitFor("id:hardware-about");
});

test("streaming shows an empty day without drawing a trend", async () => {
  const app = await streaming("empty");
  await app.waitFor("text:Nothing is recorded for this time yet. Heya adds one value a minute.");
  expect(app.shows("id:stream-history-count")).toBe(false);
  expect(app.shows("id:need-capacity")).toBe(false);
  expect(app.shows("id:need-hardware")).toBe(false);
  expect(app.shows("text:Waiting after a fault")).toBe(false);
});

test("a failed history can be retried while the streaming controls stay available", async () => {
  const app = await streaming("error");
  await app.waitFor("id:stream-history-error");
  expect(app.shows("id:area-Conversions")).toBe(true);
  await app.press("id:stream-history-retry");
  await app.waitFor("id:stream-history-count-plot");
  expect(app.shows("id:stream-history-error")).toBe(false);
});
