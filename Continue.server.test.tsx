// Continue on Home and the Movies dashboard against a disposable server. The server picks the
// entries, their order and the episode each series resumes; the client
// renders them and writes the viewer's changes back.
import { expect } from "nsh/test";
import type { BrowsePage } from "./api/catalog";
import { seededItem, serverApp, serverTest, setFaults } from "./testing/server";
import { type App, device, shown, writes } from "./testing/progress";

const card = (key: string) => "id:resume-" + seededItem(key);
const name = (app: App, key: string) => app.accessibility(card(key))?.name ?? "";
const path = (id: string, action: string) => "/v1/items/" + id + "/" + action;
const count = (n: number) => "id:watching-heading >> text:" + n;

serverTest(
  "after S1E2 finishes, Continue shows S1E3 on deck, and a new session reads the same shelf",
  async () => {
    const phone = await device();
    await phone.watched(seededItem("severance"), false);
    await phone.watched(seededItem("severance-s1e1"), true);
    await phone.progress(seededItem("severance-s1e2"), 600_000);

    const app = await serverApp();
    await app.waitFor(card("severance"), { timeout: 10000 });
    expect(name(app, "severance")).toMatch(/^Severance, S1 E2 {2}· {2}Half Loop, \d+ min left$/);
    // The ledger names the server's episode, not a parsed subtitle.
    expect(shown(app, "S1 E2")).toBe(true);

    await app.rightClick(card("severance"));
    await app.press("id:action-Mark as watched");
    await app.waitUntil(() => name(app, "severance").includes("S1 E3"), { timeout: 10000 });
    expect(name(app, "severance")).toBe("Severance, S1 E3  ·  Episode 3, Up next");
    expect(writes(app)).toContainEqual({
      method: "PUT",
      path: path(seededItem("severance-s1e2"), "watched?return_item=true"),
      body: { finished: true },
    });
    expect((await phone.item(seededItem("severance"))).next?.id).toBe(seededItem("severance-s1e3"));

    const again = await serverApp();
    await again.waitFor(card("severance"), { timeout: 10000 });
    expect(name(again, "severance")).toBe("Severance, S1 E3  ·  Episode 3, Up next");
    again.dispose();
  },
);

serverTest(
  "Clear progress takes the series out of Continue, and Undo puts back its place from the server",
  async () => {
    const phone = await device();
    const episode = seededItem("severance-s1e1");
    await phone.watched(seededItem("severance"), false);
    await phone.progress(episode, 240_000);
    const app = await serverApp();
    await app.waitFor(card("severance"), { timeout: 10000 });
    expect(name(app, "severance")).toMatch(
      /^Severance, S1 E1 {2}· {2}Good News About Hell, \d+ min left$/,
    );
    await app.rightClick(card("severance"));
    await app.press("id:action-Clear progress");
    expect(shown(app, "Cleared progress for Severance")).toBe(true);
    await app.waitFor(card("severance"), { state: "gone", timeout: 10000 });
    await app.press("label:Undo");
    await app.waitFor(card("severance"), { timeout: 10000 });
    expect(name(app, "severance")).toMatch(/, \d+ min left$/);
    const sent = writes(app).filter((w) => w.path.startsWith(path(episode, "watched")));
    expect(sent.map((w) => [w.method, w.path])).toEqual([
      ["PUT", path(episode, "watched?return_item=true")],
      ["POST", path(episode, "watched/undo")],
    ]);
    expect(sent[0].body).toEqual({ finished: false });
    expect(sent[1].body.undo).toMatch(/^[0-9a-f-]{36}$/);
    expect((await phone.item(episode)).resume_position).toBe(240_000);
  },
);

serverTest(
  "Continue holds the server's movies, episodes and books, without the hidden ones",
  async () => {
    const phone = await device();
    await phone.progress(seededItem("blade-runner"), 1_800_000);
    await phone.progress(seededItem("blade-runner-2049"), 600_000);
    await phone.call("PUT", path(seededItem("blade-runner-2049"), "continue"), { hidden: true });
    await phone.watched(seededItem("battlestar-1978"), false);
    await phone.progress(seededItem("battlestar-1978-s1e1"), 30_000);
    await phone.call("PUT", path(seededItem("name-of-the-wind"), "progress"), {
      unit: "page",
      position: 1,
    });

    const app = await serverApp();
    await app.waitFor(card("blade-runner"), { timeout: 10000 });
    for (const key of ["battlestar-1978", "name-of-the-wind"]) {
      expect(app.shows(card(key))).toBe(
        true,
      );
    }
    expect(app.shows(card("blade-runner-2049"))).toBe(false);
    expect(name(app, "name-of-the-wind")).toMatch(/, Page 1$/);
    expect(name(app, "battlestar-1978")).toMatch(
      /^Battlestar Galactica, S1 E1 {2}· {2}.+, 2 min left$/,
    );
  },
);

serverTest(
  "Remove from Continue keeps the progress, Undo restores the card, and a reload agrees",
  async () => {
    const phone = await device();
    await phone.progress(seededItem("zebra"), 40_000);
    await phone.call("PUT", path(seededItem("name-of-the-wind"), "progress"), {
      unit: "page",
      position: 1,
    });
    const { home } = await phone.call<BrowsePage>("GET", "/v1/browse?view=home");
    const total = home!.sections.find((section) => section.id === "watching")!.total;

    const app = await serverApp();
    await app.waitFor(card("zebra"), { timeout: 10000 });
    await app.rightClick(card("zebra"));
    for (const label of ["Mark as watched", "Remove from Continue", "Clear progress"]) {
      expect(app.shows("id:action-" + label)).toBe(true);
    }
    await app.press("id:action-Remove from Continue");
    expect(app.shows(card("zebra"))).toBe(false);
    expect(shown(app, "Removed Zebra Crossing from Continue")).toBe(true);
    await app.waitFor(count(total - 1), { timeout: 10000 });
    await app.press("label:Undo");
    expect(app.shows(card("zebra"))).toBe(true);
    const hidden = (id: string) =>
      writes(app).filter((w) => w.path === path(id, "continue")).map((w) => w.body);
    await app.waitFor(count(total), { timeout: 10000 });
    await app.waitFor(card("name-of-the-wind"), { timeout: 10000 });

    await app.rightClick(card("name-of-the-wind"));
    await app.press("id:action-Remove from Continue");
    expect(app.shows(card("name-of-the-wind"))).toBe(false);
    await app.waitUntil(() => hidden(seededItem("name-of-the-wind")).length === 1);
    expect(hidden(seededItem("zebra"))).toEqual([{ hidden: true }, { hidden: false }]);
    expect(hidden(seededItem("name-of-the-wind"))).toEqual([{ hidden: true }]);
    // The progress stays on the server.
    expect((await phone.item(seededItem("name-of-the-wind"))).position).toBe(1);

    const again = await serverApp();
    await again.waitFor(card("zebra"), { timeout: 10000 });
    expect(again.shows(card("name-of-the-wind"))).toBe(false);
    again.dispose();
  },
  60000,
);

serverTest("a failed removal puts the card back beside the server's error", async () => {
  const phone = await device();
  await phone.progress(seededItem("hdr-crossing"), 10);
  await phone.progress(seededItem("zebra"), 50_000);
  const app = await serverApp();
  await app.waitFor(card("zebra"), { timeout: 10000 });
  // Below 30 seconds, or 5% of a short movie, the server does not count it as started.
  expect(app.shows(card("hdr-crossing"))).toBe(false);
  await setFaults({ method: "PUT", path: path(seededItem("zebra"), "continue"), status: 500 });
  try {
    await app.rightClick(card("zebra"));
    await app.press("id:action-Remove from Continue");
    await app.waitFor("label:Dismiss", { timeout: 10000 });
    expect(app.shows(card("zebra"))).toBe(true);
  } finally {
    await setFaults();
  }
});

serverTest(
  "Movies Continue keeps a removal and its Undo visible while its own shelf reloads",
  async () => {
    const phone = await device();
    const id = seededItem("zebra");
    await phone.call("PUT", path(id, "continue"), { hidden: false });
    await phone.progress(id, 50_000);
    await phone.progress(seededItem("blade-runner"), 1_800_000);
    const { dashboard } = await phone.call<BrowsePage>(
      "GET",
      "/v1/browse?view=dashboard&group=movies",
    );
    const total = dashboard!.sections.find((section) => section.id === "watching")!.total;
    const slow = { timeout: 15000 };
    const app = await serverApp();
    await app.waitFor("id:tab-Movies", slow);
    await app.press("id:tab-Movies");
    await app.waitFor("id:dashboard-rows", slow);
    await app.waitFor(card("zebra"), slow);
    const reads = () =>
      app.requests().filter((request) => {
        const url = new URL(request.url);
        // The dashboard itself, not a rail's later section pages.
        return url.pathname === "/v1/browse" && url.searchParams.get("view") === "dashboard" &&
          !url.searchParams.has("section");
      }).length;
    const before = reads();
    await setFaults(
      { path: path(id, "continue"), method: "PUT", delay: 500, times: 2 },
      { path: "/v1/browse", query: { view: "dashboard", group: "movies" }, delay: 1500, times: 1 },
    );
    try {
      await app.rightClick(card("zebra"));
      await app.press("id:action-Remove from Continue");
      expect(app.shows(card("zebra"))).toBe(false);
      await app.waitUntil(() => reads() > before, slow);
      expect(app.shows(card("zebra"))).toBe(false);
      await app.waitFor(count(total - 1), slow);
      await app.press("label:Undo");
      expect(app.shows(card("zebra"))).toBe(true);
      await app.waitFor(count(total), slow);
      expect(app.shows(card("zebra"))).toBe(true);
      expect((await phone.item(id)).resume_position).toBe(50_000);
    } finally {
      await setFaults();
    }
  },
  60000,
);
