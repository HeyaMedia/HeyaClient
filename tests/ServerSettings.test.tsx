import { reviewQueue } from "../fixtures/matching";
import { expect, open, test } from "nsh/test";
import { network, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

test("admins start at Overview and the same badges follow them to account settings", async () => {
  const state = serverState();
  state.playback.push({ ...state.playback[0], id: "second-device" });
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    network: network(state),
    storage: signedInStorage,
  });
  await app.press("id:settings");
  await app.waitFor("id:now-playing");
  expect(app.accessibility("id:side-Dashboard")?.selected).toBe(true);
  await app.press("id:side-Playback");
  // Two people on three devices and one match to review. Check the actual sidebar rows.
  for (const [area, count] of [["Dashboard", "2"], ["Metadata", "1"]]) {
    const link = app.layout("id:side-" + area)!;
    await app.waitUntil(() => {
      const badge = app.layout("text:" + count);
      return !!badge && badge.y >= link.y && badge.y < link.y + link.height;
    });
  }
  await app.press("id:side-Dashboard");
  await app.press("id:need-jobs");
  expect(app.accessibility("id:area-Activity")?.selected).toBe(true);
});

test("phone admins can return to the menu and an idle server has no playback badge", async () => {
  const state = serverState();
  state.playback.length = 0;
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    network: network(state),
    storage: signedInStorage,
  });
  await app.setViewport(390, 844);
  await app.press("id:settings");
  await app.waitFor("text:Nobody is playing anything.");
  await app.press("id:settings-index");
  await app.waitFor("id:settings-Dashboard");
  expect(app.shows("id:settings-Dashboard >> text:0")).toBe(false);
  await app.press("id:settings-Playback");
  await app.waitFor("id:settings-index");
  expect(app.shows("id:settings-Dashboard")).toBe(false);
});

test("other accounts still open Appearance without reading admin data", async () => {
  const answers = network(serverState());
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    network: Object.fromEntries(
      Object.entries(answers).map(([key, answer]) => [key, (r: Parameters<typeof answer>[0]) => {
        if (r.url.endsWith("/v1/sessions/current")) {
          return { body: { id: "me", username: "guest", admin: false } };
        }
        return answer(r);
      }]),
    ),
    storage: signedInStorage,
  });
  await app.press("id:settings");
  await app.waitUntil(() => !app.shows("id:side-Dashboard"));
  expect(app.accessibility("id:side-Appearance")?.selected).toBe(true);
  expect(app.requests().some((r) => r.url.includes("/v1/admin/playback"))).toBe(false);
});

test("the hourly plot stays put when a long reading wraps", async () => {
  const state = serverState();
  const steps = ["loudness", "levels", "beats", "styles", "clap", "fingerprint"].map((name) => ({
    name,
    done: 99000,
    missing: 1000,
    old: 0,
    waiting: 0,
    failed: 0,
    unknown: 0,
    nothing: 0,
    unfit: 0,
  }));
  Object.assign(state.engine.analysis, {
    steps,
    songs_last_day: 240000,
    failed_songs: 0,
    hours: Array.from({ length: 24 }, (_, i) => ({
      at: new Date(Date.now() - (24 - i) * 3600000).toISOString(),
      songs: 10000,
      steps: Object.fromEntries(steps.map((s) => [s.name, 10000])),
    })),
  });
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1040,
    platform: "macos",
    network: network(state),
    storage: signedInStorage,
  });
  await app.press("id:settings");
  await openArea(app, "Music analysis");
  const plot = "id:music-hours-plot";
  await app.waitFor(plot);
  expect(app.shows("id:description-search")).toBe(false);
  for (const width of [1440, 390]) {
    await app.hover("id:area-Music analysis");
    if (width === 390) {
      await app.setViewport(width, 844);
      await app.scroll(plot, 215);
    }
    const before = app.layout(plot);
    await app.hover(plot);
    await app.waitFor("id:music-hours-value");
    expect(app.layout(plot)).toEqual(before);
  }
});

// Each group of controls in the inventory has a menu route and at least one search term.
// Searching uses the real sidebar, including the distinction between personal and server AI.
const routes: [string, string, string[]][] = [
  ["Dashboard", "Dashboard", [
    "Overview",
    "Dashboard",
    "Playing now",
    "Running jobs",
    "Recent activity",
  ]],
  ["Dashboard", "Activity", ["Activity", "Schedules", "Jobs at once", "Failed jobs"]],
  ["Library dashboard", "Library dashboard", ["Libraries"]],
  ["Library dashboard", "Libraries", [
    "Add library",
    "Library folders",
    "Scan options",
    "File issues",
    "Metadata language",
    "SMB",
  ]],
  ["Metadata", "Metadata", ["Matches", "Metadata", "By library"]],
  ["Metadata", "Match choices", ["Choose the right title", "Unmatched files"]],
  ["Metadata", "All matches", ["All matches"]],
  ["Metadata", "Metadata editor", ["Metadata editor", "Edit details"]],
  ["Metadata", "Online lookups", ["Metadata lookups", "Look up everything again"]],
  ["Accounts", "Accounts", [
    "Users",
    "Accounts",
    "Create account",
    "Age limit",
    "Streaming limits",
    "Signed-in devices",
  ]],
  ["Films and TV", "Films and TV", ["Films and TV"]],
  ["Films and TV", "Skip intro/credits", ["Skip intro/credits"]],
  ["Films and TV", "Trickplay", ["Timeline pictures", "Trickplay"]],
  ["Films and TV", "Age ratings", ["Age ratings"]],
  ["Music analysis", "Music analysis", ["Music", "Music analysis"]],
  ["Music analysis", "Music to do", ["Failed songs"]],
  ["Music analysis", "Music models", ["Music analysis models"]],
  ["Music analysis", "Music settings", [
    "Songs at once",
    "Analyze new songs automatically",
    "Recognize songs by sound",
  ]],
  ["AI provider", "AI provider", ["AI provider", "Features"]],
  ["Online services", "Online services", ["Online services", "Subtitle account"]],
  ["Online services", "Music services", ["AcoustID", "Last.fm", "Lyrics translation"]],
  ["Online services", "AI key", ["API key"]],
  ["Streaming", "Streaming", ["Streaming"]],
  ["Streaming", "Conversions", ["Conversions"]],
  ["Streaming", "Hardware", ["Hardware"]],
  ["Network", "Network", ["Network", "Home networks", "Trusted proxies"]],
  ["Network", "Server addresses", ["Server addresses", "Chromecasts"]],
  ["Network", "From outside", [
    "From outside",
    "Certificate",
    "Your own domain",
    "Secure connections",
    "Paused videos",
  ]],
  ["Diagnostics", "Diagnostics", ["Maintenance", "Diagnostics", "Jobs per hour"]],
  ["Diagnostics", "Clean up", ["Clean up", "Missing files", "Trash"]],
  ["Diagnostics", "System", ["System", "Processes"]],
  ["Diagnostics", "Storage", ["Storage", "Free space"]],
  ["Diagnostics", "Database", ["Database", "Database indexes"]],
  ["Diagnostics", "Traffic", ["Traffic", "Server errors"]],
  ["Diagnostics", "Logs", ["Logs"]],
  ["Diagnostics", "Support report", ["Support report"]],
];

test("server settings have a menu route and a search result for every group", async () => {
  const state = serverState();
  const review = reviewQueue(3, 2, 1);
  const answers = network(state);
  const music = state.libraries.find((x) => x.kind === "music")!;
  const path = "/v1/admin/libraries/" + music.id + "/review";
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    network: Object.fromEntries(
      Object.entries(answers).map(([key, answer]) => [key, (r: Parameters<typeof answer>[0]) => {
        const url = new URL(r.url);
        if (url.pathname === path) return { body: review.page(url) };
        return answer(r);
      }]),
    ),
    storage: signedInStorage,
  });
  await app.press("id:settings");
  for (const [parent, area, terms] of routes) {
    await openArea(app, area);
    const current = "id:side-" + parent;
    expect(app.accessibility(current)?.selected).toBe(true);
    if (parent !== area) expect(app.accessibility("id:area-" + area)?.selected).toBe(true);
    for (const name of terms) {
      await app.type("id:settings-search", name);
      await app.waitFor("id:find-" + area + "-" + name);
      await app.clear("id:settings-search");
    }
  }
  await openArea(app, "Metadata");
  await app.waitFor("id:matches-choices");
  await app.press("id:matches-choices");
  expect(app.accessibility("id:area-Match choices")?.selected).toBe(true);
  const six = review.page(new URL("https://example.invalid/?scope=ambiguous&limit=6")).rows;
  expect(six.length).toBe(6);
  for (const item of six) await app.waitFor("id:pick-" + item.id);
  await app.press("id:area-Metadata");
  await app.waitFor("id:matches-failed");
  await app.press("id:matches-failed");
  await app.waitFor("id:lookup-state-failed");
  expect(app.accessibility("id:lookup-state-failed")?.checked).toBe("true");
  await app.type("id:settings-search", "Songs at once");
  await app.press("id:find-Music settings-Songs at once");
  await app.waitFor("id:tracks-at-once-count");
}, 120000);

test("an incomplete step never looks like lost work", async () => {
  const state = serverState();
  const library = state.sonic[0];
  Object.assign(library, { eligible: 385834, analyzed: 80244, counting: true });
  Object.assign(state.engine.analysis, {
    steps: [{
      name: "styles",
      title: "Genres and moods",
      place: "graphics",
      every_song: true,
      done: 80244,
      unknown: 305590,
      old: 0,
      waiting: 0,
      nothing: 0,
      failed: 0,
      missing: 0,
      unfit: 0,
      version: "v2",
      version_in_use: "v1",
      per_hour: 120,
      remaining_seconds: 3600,
    }],
    hours: [],
    songs_last_day: 0,
    failed_songs: 0,
    batch: { songs: 0, paused: false },
  });
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1000,
    platform: "macos",
    network: network(state),
    storage: signedInStorage,
  });
  await app.press("id:settings");
  await openArea(app, "Music analysis");
  await app.waitFor("text:Still counting");
  expect(app.texts().some((s) => s.includes("80,244") || s.includes("20%"))).toBe(false);
  await app.press("id:area-Music models");
  await app.waitFor("id:step-versions");
  expect(app.texts()).toContain("v1");
  expect(app.texts()).toContain("v2");
  await app.press("id:area-Music settings");
  await app.waitFor("id:sonic-table");
  expect(app.texts()).toContain("Still counting");
  expect(app.texts().some((s) => s.includes("80,244"))).toBe(false);
});
