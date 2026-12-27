// The server keeps the exact tracks chosen on a movie's page.
import { expect } from "nsh/test";
import { seededItem, serverApp, serverTest } from "../support/server";
import { choose } from "../support/menu";

const slow = { timeout: 15000 };

serverTest(
  "a track chosen in a movie's bar is kept by the server",
  async () => {
    const app = await serverApp("./tests/support/MutedApp.tsx", { platform: "macos" });
    const name = (id: string) => app.accessibility("id:" + id)?.name ?? "";
    const film = seededItem("two-voices");
    await app.waitFor("id:search", slow);
    await app.press("id:search");
    await app.waitFor("id:query", slow);
    await app.type("id:query", "Two Voices");
    await app.waitFor("id:result-" + film, slow);
    await app.press("id:result-" + film);
    // The page draws once from the search result, and again from its full record.
    await app.waitUntil(() => name("bar-audio") === "Audio: English, AAC · Stereo", slow);
    await app.press("id:bar-audio");
    await choose(app, "Danish");
    await app.waitUntil(() => name("bar-audio").startsWith("Audio: Danish"), slow);
    await app.press("id:bar-subtitles");
    await choose(app, "Off");
    await app.waitUntil(() => name("bar-subtitles") === "Subtitles: Off", slow);
    // Another page and back asks the server again.
    await app.press("id:tab-Home");
    await app.press("id:search");
    await app.waitFor("id:query", slow);
    await app.type("id:query", "Two Voices");
    await app.waitFor("id:result-" + film, slow);
    await app.press("id:result-" + film);
    await app.waitUntil(() => name("bar-audio").startsWith("Audio: Danish"), slow);
    await app.waitUntil(() => name("bar-subtitles") === "Subtitles: Off", slow);
    const kept = app.requests().filter((r) => r.method === "PUT" && r.url.endsWith("/tracks"));
    expect(kept.length).toBe(2);
  },
);
