import { reviewQueue } from "../fixtures/matching";
import { expect, open, test } from "nsh/test";
import { network, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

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
  ["Libraries", "Libraries", [
    "Libraries",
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
  ["Skip intro/credits", "Skip intro/credits", ["Films and TV", "Skip intro/credits"]],
  ["Skip intro/credits", "Trickplay", ["Timeline pictures", "Trickplay"]],
  ["Skip intro/credits", "Age ratings", ["Age ratings"]],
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
  ["Conversions", "Conversions", ["Streaming", "Conversions"]],
  ["Conversions", "Hardware", ["Hardware"]],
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
