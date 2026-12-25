// The party's button, menu and chat, against a sample of the server.
import { type App, expect, open as launch, test } from "nsh/test";
import { openSignedIn } from "./fixtures/signedIn";

async function start(size = { width: 1320, height: 880 }, open = openSignedIn) {
  let doing = "";
  const app = await open("./testing/PartyApp.tsx", {
    ...size,
    platform: "macos",
    network: {
      "http://friends.test/": () => {
        const body = doing;
        doing = "";
        return { body };
      },
    },
  });
  return {
    app,
    /** Friends do something, and the app hears of it. */
    friends: async (words: string) => {
      doing = words;
      await app.waitUntil(() => doing === "");
      await app.wait(150);
    },
    asked: () => (app.storage()["test.asked"] ?? "").split("\n"),
  };
}
/** For the film, which the demo library still holds, and for an app without a server. */
const demo: typeof openSignedIn = (file, options) =>
  launch(file, { ...options, storage: { "heya.mode": "fixtures" } });
const name = (app: App, id: string) => app.accessibility("id:" + id)?.name;
const says = (app: App, text: string) => app.texts().some((t) => t.includes(text));

test("without parties on the server there is no button", async () => {
  const app = await demo("./App.tsx", {
    width: 1320,
    height: 880,
    platform: "macos",
  });
  expect(app.shows("id:search")).toBe(true);
  expect(app.shows("id:party")).toBe(false);
});

test("an invitation, the party with its chat, and leaving", async () => {
  const { app, friends, asked } = await start();
  expect(name(app, "party")).toBe("Party and devices");
  await friends("invite");
  expect(name(app, "party")).toBe("Party and devices, you are invited");
  expect(app.shows("id:party-dot")).toBe(true);
  await app.press("id:party-button");
  expect(says(app, "Anna invited you  ·  3 there")).toBe(true);
  await app.press("id:party-join");
  await app.waitFor("id:party-leave");
  // Lea is only invited, so four are there.
  expect(name(app, "party")).toBe("Party and devices, 4 people");
  expect(name(app, "party-member-u-mira")).toBe("Mira, 4 s behind");
  expect(says(app, "Popcorn is ready")).toBe(true);

  await friends("message unknown old loading");
  expect(says(app, "Best sound of the year")).toBe(true);
  expect(says(app, "danced")).toBe(false);
  expect(says(app, "An older state")).toBe(false);
  expect(name(app, "party-member-u-jonas")).toBe("Jonas, Loading");

  await app.type("id:party-write", "See you");
  await app.press("id:party-write-send");
  await app.waitUntil(() => says(app, "See you"));
  expect(asked()).toContain("say See you");

  // Everybody controls it.
  await app.press("id:party-toggle");
  await app.waitUntil(() => says(app, "You paused"));
  expect(name(app, "party-toggle")).toBe("Play for everyone");
  await friends("stall");
  expect(says(app, "Waiting for Mira")).toBe(true);
  await app.press("id:party-go-on");
  await app.waitUntil(() => !app.shows("id:party-waiting"));
  await friends("cut");
  expect(says(app, "This party plays the Extended edition, which your libraries do not have."))
    .toBe(
      true,
    );
  await friends("lock");
  expect(says(app, "Something your account cannot play")).toBe(true);

  await app.press("id:party-leave");
  await app.waitFor("id:party-start");
  expect(asked()).toContain("leave");
});

test("a link that somebody sent leads into the party", async () => {
  const { app } = await start();
  await app.press("id:party-button");
  expect(app.shows("id:party-link-join")).toBe(false);
  await app.type("id:party-link-field", "not a link");
  await app.press("id:party-link-join");
  await app.waitUntil(() => says(app, "Could not join."));
  expect(app.shows("id:party-leave")).toBe(false);
  await app.type("id:party-link-field", "https://heya.test/party/" + "a".repeat(64));
  await app.press("id:party-link-join");
  await app.waitFor("id:party-leave");
});

test("someone who starts a party invites, removes and ends it", async () => {
  const { app, friends, asked } = await start();
  await app.press("id:party-button");
  await app.press("id:party-start");
  await app.waitFor("id:party-invite");
  await app.press("id:party-invite");
  await app.waitFor("id:party-ask-u-anna");
  await app.press("id:party-ask-u-anna");
  await app.waitFor("id:party-member-u-anna");
  await app.press("id:party-link");
  await app.waitUntil(() => asked().includes("link"));
  expect(await app.clipboard()).toContain("/party/");
  await friends("accept");
  await app.press("id:party-member-u-anna");
  await app.press("id:party-remove");
  await app.waitUntil(() => !app.shows("id:party-member-u-anna"));

  // A server that does not answer: the message stays in the field.
  await friends("away");
  await app.type("id:party-write", "Hello");
  await app.press("id:party-write-send");
  await app.waitUntil(() => says(app, "Could not send the message."));
  await friends("back");
  const before = asked().length;
  await app.press("id:party-write-send");
  await app.waitUntil(() => asked().length > before);
  expect(asked().at(-1)).toBe("say Hello");

  await app.press("id:party-ask-u-jonas");
  await friends("accept");
  await app.press("id:party-leave");
  await app.press("id:party-end");
  await app.waitFor("id:party-start");
  expect(asked()).toContain("end");
});

test("messages show over the film without giving it away", async () => {
  const { app, friends, asked } = await start(undefined, demo);
  await friends("invite");
  await app.press("id:party-button");
  await app.press("id:party-join");
  await app.waitFor("id:party-leave");
  await app.keyboard.press("escape");
  await app.press("id:hero-play");
  await app.waitFor("id:video-player");
  // Said before the film opened: only in the panel.
  expect(says(app, "Popcorn is ready")).toBe(false);
  await friends("message paused");
  expect(says(app, "Best sound of the year")).toBe(true);
  expect(says(app, "Anna paused  ·  1:12:04")).toBe(true);
  await friends("far");
  expect(says(app, "What an ending")).toBe(false);

  await app.keyboard.press("t");
  await app.waitFor("id:film-message");
  await app.type("id:film-message", "Watch the sand");
  expect(app.shows("id:video-player")).toBe(true);
  await app.keyboard.press("enter");
  await app.waitUntil(() => says(app, "Watch the sand"));
  expect(app.shows("id:film-message")).toBe(false);
  expect(asked()).toContain("say Watch the sand");
  await app.keyboard.press("t");
  await app.waitFor("id:film-message");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:film-message"));
  expect(app.shows("id:video-player")).toBe(true);

  // The panel says that something lies ahead, and shows it when asked.
  await app.hover("id:video-player");
  await app.press("id:film-party-button");
  await app.waitFor("id:party-chat");
  expect(says(app, "From further ahead. Press to show.")).toBe(true);
  expect(says(app, "What an ending")).toBe(false);
});
