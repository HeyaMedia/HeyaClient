// The assistant answers in parts over the open connection, and shows what it found as usual rows.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const slow = { timeout: 8000 };
const catalog = {
  libraries: [
    { id: "m", name: "Movies", kind: "movies", roots: 1 },
    { id: "s", name: "Music", kind: "music", roots: 1 },
    { id: "v", name: "Shows", kind: "tv", roots: 1 },
  ],
  items: [
    {
      id: "lost",
      kind: "tv",
      library_id: "v",
      title: "Lost",
      watched_count: 1,
      total_count: 2,
      last_played_at: "2026-10-01T20:00:00Z",
    },
    {
      id: "lost1",
      kind: "season",
      library_id: "v",
      title: "Season 1",
      number: 1,
      parent_id: "lost",
    },
    {
      id: "e1",
      kind: "episode",
      library_id: "v",
      title: "Pilot",
      number: 1,
      parent_id: "lost1",
      finished: true,
    },
    {
      id: "e2",
      kind: "episode",
      library_id: "v",
      title: "Walkabout",
      number: 2,
      parent_id: "lost1",
    },
    { id: "alien", kind: "movie", library_id: "m", title: "Alien", year: 1979 },
    { id: "ar", kind: "artist", library_id: "s", title: "Paul van Dyk" },
    { id: "al", kind: "album", library_id: "s", title: "Seven Ways", parent_id: "ar", year: 1996 },
    { id: "t1", kind: "track", library_id: "s", title: "Forbidden Fruit", parent_id: "al" },
    { id: "t2", kind: "track", library_id: "s", title: "Beautiful Place", parent_id: "al" },
  ],
} as unknown as Catalog;

async function launch(
  mine: object = {
    on: true,
    may_use_history: false,
    state: "ready",
    tasks: ["assistant", "titles"],
  },
) {
  const lines: string[] = [];
  const answers: { status?: number; body: unknown }[] = [];
  const network = browseNetwork(catalog);
  let whole: object[] = [];
  const app = await open("./support/SocketApp.tsx", {
    width: 1360,
    height: 890,
    platform: "macos",
    storage: signedInStorage,
    network: {
      ["GET " + origin + "/v1/account/ai"]: { body: mine },
      ["POST " + origin + "/v1/assistant/answers"]: () =>
        answers.shift() ?? { status: 202, body: { answer_id: "a1", conversation_id: "c1" } },
      ["GET " + origin + "/v1/assistant/answers/*"]: () => ({
        body: { conversation_id: "c1", parts: whole },
      }),
      ["DELETE " + origin + "/v1/assistant/answers/*"]: { status: 204 },
      ["POST " + origin + "/v1/assistant/titles"]: {
        body: {
          titles: [
            {
              kind: "film",
              id: "alien",
              title: "Alien",
              year: 1979,
              why: "A crew meets a creature.",
            },
            { kind: "film", id: null, title: "Life", year: 2017, why: "Also in space." },
          ],
        },
      },
      ["GET " + origin + "/v1/assistant/people"]: {
        body: { people: [{ id: "u2", name: "Robin" }] },
      },
      ["POST " + origin + "/v1/assistant/tonight"]: {
        body: { titles: [{ kind: "film", id: "alien", begun: false, why: "Short and tense." }] },
      },
      ["POST " + origin + "/v1/assistant/recaps"]: {
        body: { text: "They opened the hatch.", until: { season: 1, episode: 1 } },
      },
      "GET http://socket.test/lines": () => ({ body: lines.join("\n") }),
      "POST http://socket.test/lines": { status: 204 },
      ...network,
    },
  });
  await app.waitFor("id:tab-Movies", slow);
  const part = (number: number, part: object, answer_id = "a1") =>
    lines.push(
      JSON.stringify({ type: "assistant", answer_id, conversation_id: "c1", number, part }),
    );
  const sent = (method: string, path: string) =>
    app.requests().filter((r) => r.method === method && new URL(r.url).pathname === path)
      .map((r) => JSON.parse(r.body || "null"));
  const ask = async (text: string) => {
    await app.type("id:assistant-text", text);
    await app.press("id:assistant-text-send");
  };
  return { app, part, sent, ask, answers, whole: (parts: object[]) => (whole = parts) };
}

test("an answer arrives in parts, and what it found opens and plays", async () => {
  const { app, part, sent, ask } = await launch();
  await app.waitFor("id:assistant", slow);
  await app.wait(300);
  const reads = () => app.requests().filter((r) => r.url.endsWith("/v1/account/ai")).length;
  const before = reads();
  await app.wait(500);
  expect(reads()).toBe(before);
  expect(before).toBeLessThan(4);
  await app.press("id:assistant-button");
  await ask("Something with aliens");
  await app.waitFor("id:assistant-text-stop");
  part(1, { kind: "looking", tool: "find" });
  part(2, { kind: "text", text: "Here " });
  part(3, { kind: "text", text: "you go." });
  part(4, { kind: "found", items: [{ kind: "film", id: "alien" }, { kind: "song", id: "t2" }] });
  part(5, { kind: "finished" });
  await app.waitFor("text:Here you go.", slow);
  await app.waitFor("text:Beautiful Place", slow);
  expect(app.shows("id:assistant-text-stop")).toBe(false);
  // The next question goes on with the same conversation.
  await ask("And older?");
  await app.waitUntil(() => sent("POST", "/v1/assistant/answers").length === 2);
  expect(sent("POST", "/v1/assistant/answers")[1]).toEqual({
    question: "And older?",
    conversation_id: "c1",
  });
  await app.press("id:assistant-text-stop");
  await app.waitFor("text:Stopped.");
  // A title opens its page, and the panel makes room.
  await app.press("id:found-alien");
  await app.waitFor("id:assistant-panel", { state: "gone" });
  await app.waitFor("id:hero-play", slow);
});

test("a missing part is read with the whole answer", async () => {
  const { app, part, ask, whole } = await launch();
  await app.waitFor("id:assistant", slow);
  await app.press("id:assistant-button");
  await ask("Hello");
  whole([{ kind: "text", text: "One, " }, { kind: "text", text: "two." }, { kind: "finished" }]);
  part(2, { kind: "text", text: "two." });
  await app.waitFor("text:One, two.", slow);
});

test("a question mark stays in the panel", async () => {
  const { app, ask } = await launch();
  await app.waitFor("id:assistant", slow);
  await app.press("id:assistant-button");
  // On macOS the page behind the panel hears it from the second question on.
  for (const text of ["Which movie?", "And something scarier?"]) {
    await ask(text);
    await app.waitFor("id:assistant-text-stop");
    await app.press("id:assistant-text-stop");
    await app.waitUntil(() => !app.shows("id:assistant-text-stop"), slow);
  }
  expect(app.texts().includes("Keyboard")).toBe(false);
});

test("a proposed playlist is saved only when somebody presses Save", async () => {
  const { app, part, sent, ask } = await launch();
  await app.waitFor("id:assistant", slow);
  await app.press("id:assistant-button");
  await ask("Calm trance");
  part(1, { kind: "proposal", name: "Calm", song_ids: ["t2", "t1"], why: "It ends quietly." });
  part(2, { kind: "finished" });
  await app.waitFor("text:Forbidden Fruit", slow);
  expect(sent("POST", "/v1/profile/playlists/ops")).toEqual([]);
  await app.press("id:proposal-save");
  await app.waitUntil(() => sent("POST", "/v1/profile/playlists/ops").length === 1);
  expect(sent("POST", "/v1/profile/playlists/ops")[0]).toMatchObject({
    op: "create",
    name: "Calm",
    items: ["t2", "t1"],
  });
});

test("a refusal says who can help, and a forgotten conversation starts anew", async () => {
  const { app, sent, ask, answers, part } = await launch();
  await app.waitFor("id:assistant", slow);
  await app.press("id:assistant-button");
  answers.push({ status: 409, body: { code: "limit_reached" } });
  await ask("Hello");
  await app.waitFor("text:This server has used its money for AI this month.");
  await ask("Again");
  await app.waitFor("id:assistant-text-stop");
  part(1, { kind: "finished" });
  await app.waitUntil(() => !app.shows("id:assistant-text-stop"), slow);
  answers.push({ status: 404, body: { code: "conversation_gone" } });
  await ask("Still there?");
  await app.waitUntil(() => sent("POST", "/v1/assistant/answers").length === 4);
  expect(sent("POST", "/v1/assistant/answers")[3]).toEqual({ question: "Still there?" });
});

test("a description finds titles, also those that are not here", async () => {
  const { app, sent } = await launch();
  await app.waitFor("id:assistant", slow);
  await app.press("id:assistant-button");
  await app.press("id:assistant-tab-titles");
  await app.type("id:titles-text", "a creature on a ship");
  await app.press("id:titles-text-send");
  await app.waitFor("text:A crew meets a creature.");
  expect(sent("POST", "/v1/assistant/titles")).toEqual([{ description: "a creature on a ship" }]);
  expect(app.texts().some((text) => text.includes("Not in your library"))).toBe(true);
  await app.press("id:idea-0");
  await app.waitFor("id:hero-play", slow);
});

test("tonight asks for what fits the time, the wish and the company", async () => {
  const { app, sent } = await launch({
    on: true,
    may_use_history: true,
    state: "ready",
    tasks: ["tonight"],
  });
  await app.waitFor("id:assistant", slow);
  await app.press("id:assistant-button");
  await app.press("id:tonight-of-films");
  await app.press("id:tonight-time-90");
  await app.press("id:tonight-with-u2");
  await app.type("id:tonight-mood", "something tense");
  await app.press("id:tonight-mood-send");
  await app.waitFor("text:Short and tense.", slow);
  expect(sent("POST", "/v1/assistant/tonight")).toEqual([
    { of: "films", minutes: 90, mood: "something tense", with: "u2" },
  ]);
  await app.press("id:tonight-alien");
  await app.waitFor("id:hero-play", slow);
});

test("a show that was left for weeks offers its story so far", async () => {
  const { app, sent } = await launch({
    on: true,
    may_use_history: true,
    state: "ready",
    tasks: ["recap"],
  });
  await app.waitFor("id:tab-TV", slow);
  await app.press("id:tab-TV");
  await app.press("id:side-Library");
  await app.press("id:result-lost");
  await app.waitFor("id:recap", slow);
  expect(sent("POST", "/v1/assistant/recaps")).toEqual([]);
  await app.press("id:recap");
  await app.waitFor("text:They opened the hatch.", slow);
  expect(sent("POST", "/v1/assistant/recaps")).toEqual([{ show: "lost", language: "en" }]);
  expect(app.texts().some((text) => text.startsWith("Up to season 1, episode 1."))).toBe(true);
});

test("local title search stays available without an AI provider", async () => {
  const { app, sent } = await launch({
    on: true,
    may_use_history: false,
    state: "off",
    tasks: ["assistant", "titles", "tonight"],
  });
  await app.waitFor("id:assistant", slow);
  await app.press("id:assistant-button");
  await app.waitFor("id:titles-text");
  expect(app.shows("id:assistant-tab-tonight")).toBe(false);
  expect(app.texts().some((text) => text.includes("AI provider"))).toBe(false);
  await app.type("id:titles-text", "the lighthouse on the hill");
  await app.press("id:titles-text-send");
  await app.waitUntil(() => sent("POST", "/v1/assistant/titles").length === 1);
  expect(sent("POST", "/v1/assistant/answers")).toEqual([]);
});

test("without AI there is no button", async () => {
  const { app } = await launch({ on: true, may_use_history: false, state: "off", tasks: [] });
  await app.wait(400);
  expect(app.shows("id:assistant")).toBe(false);
});
