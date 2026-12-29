import { expect, open, test } from "nsh/test";
import { browseNetwork, type CatalogItem } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";
import { videoAnswer } from "./support/video";

const title = "Harbor Signal";
const playback = "harbor-session";
const person = { id: "avery", name: "Avery Finch", role: "Gatekeeper" };

async function launch(
  width: number,
  height: number,
  { phone = false, allowed = true, tv = false } = {},
) {
  const film: CatalogItem = {
    id: "harbor",
    kind: "movie",
    title,
    library_id: "movies",
    children: 0,
    duration_ms: 60_000,
    runtime_minutes: 1,
    playable: true,
    resume_position: 5_000,
  };
  const lines: string[] = [];
  let started = 0;
  let latest = "";
  const replyTo = (result: object) => {
    const post = {
      type: "assistant",
      answer_id: latest,
      conversation_id: "watch-c",
    };
    lines.push(
      JSON.stringify({ ...post, number: 1, part: { kind: "watch", result } }),
      JSON.stringify({ ...post, number: 2, part: { kind: "finished" } }),
    );
  };
  const answer = videoAnswer(film, 60_000);
  answer.position_ms = 5_000;
  answer.part_position_ms = 5_000;
  const app = await open("./support/WatchVideoFixture.tsx", {
    width,
    height,
    platform: phone ? "ios" : "macos",
    storage: tv ? { ...signedInStorage, "heya.test.tv": "1" } : signedInStorage,
    reducedMotion: true,
    network: {
      "GET http://socket.test/lines": () => ({ body: lines.join("\n") }),
      "POST http://socket.test/lines": { status: 204 },
      ...browseNetwork({
        libraries: [{ id: "movies", name: "Movies", kind: "movies", roots: 1 }],
        items: [film],
      }, (r) => {
        const path = new URL(r.url).pathname;
        if (path === "/v1/account/ai") {
          return { body: { on: allowed, state: "ready", tasks: ["assistant"], watch: allowed } };
        }
        if (path === "/v1/play" && r.method === "POST") return { status: 201, body: answer };
        if (path.startsWith("/v1/playback/")) return { status: 204 };
        if (path === "/v1/assistant/watch/" + playback) {
          return {
            body: {
              title,
              season: null,
              episode: null,
              series: null,
              audio: "English",
              subtitles: "English",
              questions: ["scene", "about", "known_from", "dialogue", "catch_up"],
            },
          };
        }
        if (path === "/v1/assistant/answers") {
          latest = "watch-" + ++started;
          return { status: 202, body: { answer_id: latest, conversation_id: "watch-c" } };
        }
      }),
    },
  });
  await app.waitFor("id:close-player");
  const asks = () =>
    app.requests().filter((r) => r.method === "POST" && r.url === origin + "/v1/assistant/answers")
      .map((request) => JSON.parse(request.body ?? "{}"));
  return { app, replyTo, asks };
}

test("video context and the spoiler confirmation stay in the same assistant run", async () => {
  const { app, replyTo, asks } = await launch(1280, 720);
  await app.waitFor("id:video-ask-heya");
  await app.press("id:video-ask-heya");
  await app.waitFor("id:watch-question-scene");
  await app.press("id:watch-question-scene");
  await app.waitUntil(() => asks().length === 1);
  expect(asks()[0].watch).toEqual({
    playback_id: playback,
    position_ms: 5000,
    intent: "scene",
    share_dialogue: false,
  });
  replyTo({ status: "scene", people: [person] });
  await app.waitFor("text:Avery Finch");
  await app.press("id:watch-later-avery");
  expect(app.shows("id:close-player")).toBe(true);
  await app.type("id:watch-input", "Tell me the ending");
  await app.keyboard.press("left");
  await app.press("id:watch-input-send");
  await app.waitUntil(() => asks().length === 2);
  expect(asks()[1].watch.position_ms).toBe(5000);
  replyTo({ status: "confirm_ending" });
  await app.waitFor("id:watch-confirm-ending");
  await app.press("id:watch-confirm-ending");
  await app.waitUntil(() => asks().length === 3);
  expect(asks()[2].watch.confirm_ending).toBe("watch-2");
  await app.keyboard.press("escape");
  expect(app.shows("id:watch-panel")).toBe(false);
  expect(app.shows("id:close-player")).toBe(true);
  await app.press("id:close-player");
  await app.waitFor("text:Look at Avery Finch later");
});

test("a login with the video assistant off has no button", async () => {
  const { app } = await launch(1280, 720, { allowed: false });
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith("/v1/account/ai")));
  expect(app.shows("id:video-ask-heya")).toBe(false);
});

test("the phone opens the sheet and remembers the pause switch on reopening", async () => {
  const { app } = await launch(390, 844, { phone: true });
  await app.waitFor("id:video-ask-heya");
  await app.press("id:video-ask-heya");
  expect(app.shows("id:watch-pause")).toBe(false);
  await app.press("id:watch-settings");
  await app.waitFor("id:watch-pause");
  await app.press("id:watch-pause");
  expect(app.accessibility("id:watch-pause")?.checked).toBe("true");
  await app.waitUntil(() => app.storage()["heya.video.pause-while-asking"] === "1");
  await app.press("id:watch-close");
  await app.press("id:video-ask-heya");
  await app.press("id:watch-settings");
  await app.waitFor("id:watch-pause");
  expect(app.accessibility("id:watch-pause")?.checked).toBe("true");
});

test("the TV remote can ask a suggested question without opening the keyboard", async () => {
  const { app, asks } = await launch(1280, 720, { tv: true });
  await app.waitFor("id:video-ask-heya");
  await app.press("id:captions");
  await app.keyboard.press("escape");
  await app.keyboard.press("right");
  await app.keyboard.press("enter");
  await app.waitFor("id:watch-question-scene");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  await app.waitUntil(() => asks().length === 1);
  expect(["scene", "about", "known_from", "dialogue", "catch_up"]).toContain(
    asks()[0].watch.intent,
  );
});

test("recap consent is in the answer and retries the original point only after permission", async () => {
  const { app, replyTo, asks } = await launch(1280, 720);
  await app.waitFor("id:video-ask-heya");
  await app.press("id:video-ask-heya");
  await app.waitFor("id:watch-question-catch_up");
  await app.press("id:watch-question-catch_up");
  await app.waitUntil(() => asks().length === 1);
  expect(asks()[0].watch.share_dialogue).toBe(false);
  replyTo({ status: "recap_permission", lines: ["Open the gate."] });
  await app.waitFor("id:watch-share-allow");
  expect(app.shows("id:watch-question-row")).toBe(true);
  await app.press("id:watch-share-allow");
  await app.waitUntil(() => asks().length === 2);
  expect(asks()[1].watch).toMatchObject({
    intent: "catch_up",
    share_dialogue: true,
    position_ms: 5000,
  });
  replyTo({ status: "catch_up", lines: ["Open the gate."] });
  await app.waitFor("text:Open the gate.");
  expect(app.shows("id:watch-share-allow")).toBe(false);
});
