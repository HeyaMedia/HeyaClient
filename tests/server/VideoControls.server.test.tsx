// The video player's keys, menus and fading controls, on a film and a show of a disposable server.
import { expect } from "nsh/test";
import { seededItem, serverApp, serverTarget, serverTest } from "../support/server";
import { type App, device } from "../support/progress";

const slow = { timeout: 15000 };
const name = (app: App, id: string) => app.accessibility("id:" + id)?.name;
const says = (app: App, part: string) => app.texts().some((text) => text.includes(part));
const native = () => serverTarget() === "macos";
// The native player makes no sound.
const shell = () => native() ? "./tests/support/MutedApp.tsx" : "./App.tsx";
const controls = (app: App) => (app.viewStyle("id:play-pause")?.effectiveOpacity ?? 0) > 0;

async function film() {
  const id = seededItem("blade-runner-2049");
  await (await device()).watched(id, false);
  const app = await serverApp(shell(), { platform: native() ? "macos" : "web", width: 1360 });
  await app.waitFor("id:search", slow);
  await app.press("id:search");
  await app.waitFor("id:query", slow);
  await app.type("id:query", "2049");
  await app.waitFor("id:result-" + id, slow);
  await app.press("id:result-" + id);
  await app.waitUntil(() => !!app.layout("id:hero-play"), slow);
  await app.press("id:hero-play");
  await app.waitFor("id:play-pause", slow);
  await app.waitUntil(() => name(app, "play-pause") === "Pause", slow);
  return app;
}
/** The pointer brings the controls back before it presses one. */
async function press(app: App, id: string) {
  await app.hover("id:video-player");
  await app.waitUntil(() => controls(app) && !!app.layout("id:" + id), slow);
  await app.press("id:" + id);
}

serverTest("the list of people comes and goes with the controls", async () => {
  const app = await film();
  await press(app, "cast");
  await app.waitFor("id:on-screen", slow);
  expect(name(app, "cast")).toBe("Hide who is on screen");
  // Statistics take the same corner.
  await press(app, "stats");
  expect(app.shows("id:on-screen")).toBe(false);
  await press(app, "cast");
  expect(app.texts()).not.toContain("STATS FOR NERDS");
  await app.press("id:on-screen-close");
  await app.waitFor("id:on-screen", { state: "gone" });
  await app.keyboard.press("escape");
  await app.waitFor("id:play-pause", { state: "gone", ...slow });
}, 60000);

serverTest("statistics, mute, seek keys and Escape in the video player", async () => {
  const app = await film();
  await press(app, "play-pause");
  await app.waitUntil(() => name(app, "play-pause") === "Play", slow);

  await app.keyboard.press("i");
  await app.waitFor("text:STATS FOR NERDS", slow);
  await app.press("id:close-stats");
  expect(app.texts()).not.toContain("STATS FOR NERDS");
  await press(app, "stats");
  expect(app.accessibility("id:stats")?.selected).toBe(true);
  await app.keyboard.press("i");
  expect(app.texts()).not.toContain("STATS FOR NERDS");

  await app.keyboard.press("home");
  await app.waitUntil(() => app.texts().includes("0:00"), slow);
  await app.keyboard.press("l");
  await app.keyboard.press("l");
  await app.waitUntil(() => app.texts().includes("0:20"), slow);
  await app.keyboard.press("j");
  await app.waitUntil(() => app.texts().includes("0:10"), slow);

  if (!native()) {
    await app.keyboard.press("m");
    expect(name(app, "video-mute")).toBe("Unmute");
    await press(app, "video-mute");
    expect(name(app, "video-mute")).toBe("Mute");
  }

  if (app.shows("id:fullscreen")) {
    await app.keyboard.press("f");
    await app.waitUntil(() => name(app, "fullscreen") === "Exit full screen", slow);
    // Escape leaves full screen first, then closes the player.
    await app.keyboard.press("escape");
    await app.waitUntil(() => name(app, "fullscreen") === "Full screen", slow);
    expect(app.shows("id:play-pause")).toBe(true);
  }
  await app.keyboard.press("escape");
  await app.waitFor("id:play-pause", { state: "gone", ...slow });
  expect(app.shows("id:hero-play")).toBe(true);
}, 60000);

serverTest(
  "the controls hide after three seconds and return on pointer and key input",
  async () => {
    const app = await film();
    await app.hover("id:video-player");
    await app.wait(2000);
    expect(controls(app)).toBe(true);
    await app.waitUntil(() => !controls(app), { timeout: 4000 });
    // Hidden controls keep their names for a screen reader.
    for (const [id, label] of [["play-pause", "Pause"], ["close-player", "Close player"]]) {
      expect(name(app, id!)).toBe(label);
    }

    // An open menu keeps them.
    await app.hover("id:video-player");
    await app.hover("id:video-speed");
    await app.press("id:video-speed", { position: { x: 8, y: 12 } });
    await app.waitFor("id:video-speed-1", slow);
    await app.wait(3500);
    expect(app.shows("id:video-speed-1")).toBe(true);
    await app.keyboard.press("escape");
    await app.waitFor("id:video-speed-1", { state: "gone", ...slow });
    expect(controls(app)).toBe(true);

    // The click that closes a menu does not pause, so the next one waits a moment.
    await app.wait(400);
    // A click on the picture pauses, which keeps the controls. The next one plays.
    await app.press("id:video-player");
    await app.waitUntil(() => name(app, "play-pause") === "Play", slow);
    await app.wait(3500);
    expect(controls(app)).toBe(true);
    await app.press("id:video-player");
    await app.waitUntil(() => name(app, "play-pause") === "Pause", slow);
    await app.waitUntil(() => !controls(app), { timeout: 5000 });
    await app.keyboard.press("x");
    await app.waitUntil(() => controls(app), slow);
  },
  60000,
);

serverTest(
  "a click that reaches the picture instead of the top bar goes back or does nothing",
  async () => {
    const app = await film();
    await app.hover("id:video-player");
    await app.waitUntil(() => !!app.layout("id:close-player"), slow);
    // The title bar beside the buttons.
    await app.press("id:video-player", { position: { x: 600, y: 20 } });
    await app.wait(300);
    expect(name(app, "play-pause")).toBe("Pause");
    const back = app.layout("id:close-player")!;
    await app.press("id:video-player", {
      position: { x: back.x + back.width / 2, y: back.y + back.height / 2 },
    });
    await app.waitFor("id:video-player", { state: "gone", ...slow });
  },
);

serverTest("a button's hint shows on hover and stays away from the menu it opened", async () => {
  // A browser shows its own hints, outside the page.
  if (!native()) return;
  const app = await film();
  const named = () => app.texts().filter((line) => line === "Subtitles").length;
  const rest = async () => {
    await app.hover("id:video-player");
    await app.hover("id:captions");
    await app.wait(900);
  };
  await rest();
  expect(named()).toBe(1);
  await app.press("id:captions");
  await app.waitFor("id:subtitle-size-Large", slow);
  await app.wait(900);
  // Only the title of the menu.
  expect(named()).toBe(1);
  await app.keyboard.press("escape");
  await rest();
  expect(named()).toBe(1);
});

serverTest("the subtitle menu returns the focus to its button, and changes the style", async () => {
  const app = await film();
  await press(app, "captions");
  await app.waitFor("id:subtitle-size-Large", slow);
  // Escape closes the menu before the player, and Return opens it again.
  await app.keyboard.press("escape");
  await app.waitFor("id:subtitle-size-Large", { state: "gone", ...slow });
  expect(app.shows("id:close-player")).toBe(true);
  await app.keyboard.press("enter");
  await app.waitFor("id:subtitle-size-Large", slow);

  await app.press("id:subtitle-size-Large");
  for (const style of ["None", "Box", "Outline"]) {
    const id = "id:subtitle-style-" + style;
    await app.press(id);
    await app.waitUntil(() => app.accessibility(id)?.selected === true, slow);
    expect(app.accessibility("id:subtitle-size-Large")?.selected).toBe(true);
  }
  // The style belongs to the account.
  await app.waitUntil(
    () => app.requests().some((r) => r.method !== "GET" && !!r.body?.includes("subtitleStyle")),
    slow,
  );
});

serverTest(
  "the speed menu offers all rates, the next episode keeps the choice, and a new start is at 1×",
  async () => {
    const first = seededItem("severance-s1e1");
    const phone = await device();
    for (const key of ["severance-s1e1", "severance-s1e2"]) {
      await phone.watched(seededItem(key), false);
    }
    const app = await serverApp(shell(), { platform: native() ? "macos" : "web", width: 1360 });
    await app.waitFor("id:search", slow);
    await app.press("id:search");
    await app.waitFor("id:query", slow);
    await app.type("id:query", "Severance");
    await app.waitFor("id:result-" + seededItem("severance"), slow);
    await app.press("id:result-" + seededItem("severance"));
    await app.waitUntil(() => !!app.layout("id:play-" + first), slow);
    await app.press("id:play-" + first);
    await app.waitFor("id:play-pause", slow);
    await press(app, "play-pause");
    await app.waitUntil(() => name(app, "play-pause") === "Play", slow);
    await app.hover("id:video-speed");
    await app.press("id:video-speed", { position: { x: 8, y: 12 } });
    await app.waitFor("id:video-speed-1", slow);
    for (const speed of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) {
      expect(app.shows("id:video-speed-" + speed)).toBe(true);
    }
    expect(app.accessibility("id:video-speed-1")?.checked).toBe("true");
    await app.press("id:video-speed-1.75");
    await app.waitUntil(() => says(app, "1.75×"), slow);
    await press(app, "next-episode");
    await app.waitUntil(() => says(app, "S1 E2"), slow);
    expect(says(app, "1.75×")).toBe(true);
    await press(app, "close-player");
    await app.waitFor("id:video-player", { state: "gone", ...slow });
    await app.waitUntil(() => !!app.layout("id:play-" + first), slow);
    await app.press("id:play-" + first);
    await app.waitFor("id:play-pause", slow);
    await app.waitUntil(() => app.texts().includes("1×"), slow);
  },
  60000,
);
