// Two people in one party on a real server. One is the app with its real players,
// muted. The other talks to the server directly, as another app would.
import { expect } from "nsh/test";
import type { components } from "../../api/openapi";
import type { BrowsePage } from "../../api/catalog";
import type { PartyPlay } from "../support/PartyPlayApp";
import {
  accounts,
  attend,
  openSockets,
  seededItem,
  serverApp,
  serverRequest,
  serverTarget,
  serverTest,
} from "../support/server";

type Room = components["schemas"]["Room"];
const slow = { timeout: 20_000 };

serverTest(
  "two people hear a song and see a film together, and the own queue comes back",
  async () => {
    if (serverTarget() !== "macos") return;
    await openSockets();
    const app = await serverApp("./tests/support/PartyPlayApp.tsx");
    const token = app.storage()["heya.token"]!;
    const now = () => JSON.parse(app.storage()["test.party"] ?? "{}") as PartyPlay;
    const until = async (what: string, check: (now: PartyPlay) => boolean, timeout = 20_000) => {
      try {
        await app.waitUntil(() => check(now()), { timeout });
      } catch {
        throw new Error("Not reached: " + what + ". " + JSON.stringify(now()));
      }
    };
    const inTime = (what: string, within: number) =>
      until(what, (n) => n.runs && n.off !== null && Math.abs(n.off) < within);

    const { data: shelf } = await serverRequest<BrowsePage>(
      "GET",
      "/v1/browse?view=library&group=albums&q=Donuts",
      token,
    );
    const album = shelf.items.find((row) => row.kind === "album" && row.title === "Donuts")!;
    await app.waitFor("id:tab-Music", slow);
    await app.press("id:tab-Music");
    await app.waitFor("id:side-Albums", slow);
    await app.press("id:side-Albums");
    await app.waitFor("id:album-" + album.id, slow);
    await app.press("id:album-" + album.id);
    await app.waitFor("id:album-play", slow);
    await app.press("id:album-play");
    await until("the album plays", (n) => n.runs && n.queue === 8);
    const first = now().title;

    // The song goes along into the party.
    await app.press("id:party-button");
    await app.press("id:party-start");
    await until("a party", (n) => n.party);
    await inTime("the song goes on in the party", 100);
    expect(now().title).toBe(first);
    await app.keyboard.press("escape");

    const { admin } = await accounts();
    const { data: session } = await serverRequest<{ token: string }>(
      "POST",
      "/v1/sessions",
      undefined,
      {
        ...admin,
        client_name: "A friend",
      },
    );
    await attend(session.token);
    const friend = async <T,>(method: string, path: string, body?: unknown) => {
      const answer = await serverRequest<T>(method, path, session.token, body);
      if (answer.status >= 300) {
        throw new Error(method + " " + path.split("/").at(-1) + ": " + JSON.stringify(answer));
      }
      return answer.data;
    };
    const { data: mine } = await serverRequest<{ room: Room }>("GET", "/v1/rooms/current", token);
    const at = "/v1/rooms/" + mine.room.id;
    const { data: link } = await serverRequest<{ link: string }>("POST", at + "/link", token);
    await friend("POST", "/v1/rooms/join", { link: link.link });
    await until("two people", (n) => n.people === 2);
    const current = async () => (await friend<{ room: Room }>("GET", "/v1/rooms/current")).room;

    // What the friend does happens here.
    let here = await current();
    await friend("POST", at + "/pause", { entry: here.state.entry });
    await until("a pause", (n) => !n.runs);
    here = await current();
    await friend("POST", at + "/play", { entry: here.state.entry });
    await inTime("the song goes on", 60);

    // A film waits for the friend, and starts when both have it.
    const film = seededItem("blade-runner");
    await friend("POST", at + "/items", { item_ids: [film], after: here.state.entry });
    const { items } = await friend<{ items: { id: string; item?: { id: string } }[] }>(
      "GET",
      at + "/items",
    );
    const entry = items.find((e) => e.item?.id === film)!.id;
    here = await current();
    await friend("POST", at + "/select", { revision: here.revision, entry });
    await until("the film opens", (n) => n.sounds === "film" && n.film);
    await until("the film waits for the friend", (n) => n.waiting && !n.runs);
    const says = async (stalled: boolean, place_ms: number) => {
      const { now: at_ms } = await friend<{ now: number }>("GET", "/v1/time");
      await friend("PUT", at + "/output", {
        device_id: friendDevice,
        entry,
        ready: true,
        stalled,
        place_ms,
        at: Math.round(at_ms),
      });
    };
    await says(false, 0);
    await inTime("the film starts for both", 700);

    // What the friend writes shows over the film, and T answers without leaving it.
    await friend("POST", at + "/messages", { kind: "text", text: "Best sound of the year" });
    await app.waitUntil(
      () => app.texts().some((text) => text.includes("Best sound of the year")),
      slow,
    );
    await app.keyboard.press("t");
    await app.waitFor("id:film-message", slow);
    await app.type("id:film-message", "Watch the sand");
    expect(app.shows("id:video-player")).toBe(true);
    await app.keyboard.press("enter");
    await app.waitFor("id:film-message", { state: "gone", ...slow });
    const { messages } = await friend<{ messages: { text?: string | null }[] }>(
      "GET",
      at + "/messages",
    );
    expect(messages.some((message) => message.text === "Watch the sand")).toBe(true);
    await app.keyboard.press("t");
    await app.waitFor("id:film-message", slow);
    await app.keyboard.press("escape");
    await app.waitFor("id:film-message", { state: "gone", ...slow });
    expect(app.shows("id:video-player")).toBe(true);

    // The friend's film stalls, and this one waits.
    here = await current();
    await says(true, 1000);
    await until("the film waits", (n) => n.waiting && !n.runs);
    await says(false, 1000);
    await inTime("the film goes on", 700);

    // Leaving gives the own queue back, paused.
    await friend("POST", at + "/leave");
    await until("one person", (n) => n.people === 1);
    await serverRequest("DELETE", at, token);
    await until("the own queue", (n) => !n.party && n.queue === 8 && !n.film && !n.runs);
    await app.waitUntil(() => app.texts().includes("The party has ended."), slow);
    expect(now().title).toBe(first);
    app.dispose();
  },
  170_000,
);
const friendDevice = "7d0c1f7e-52b1-4f0e-9a55-0d6a3f1b2c4d";
