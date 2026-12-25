import { type App, expect, open, test } from "nsh/test";
import { open as demo } from "./fixtures/launch";
import { network, serverState } from "./fixtures/server";
import { openSignedIn } from "./fixtures/signedIn";

// Escape, backdrop presses, shortcuts, tooltips and toasts. The form modal
// and the toast run on a test-only screen (fixtures/overlays.tsx).
const wide = { width: 1360, height: 890, platform: "macos" as const };
const selected = (app: App, id: string) => !!app.accessibility("id:" + id)?.selected;

async function resetModal(app: App) {
  await app.press("id:settings");
  await app.press("id:side-This device");
  await app.press("id:reset-settings");
  expect(app.shows("id:reset-settings-confirm")).toBe(true);
}

test("escape closes the modal and stays on the page; a second escape goes back", async () => {
  const app = await openSignedIn("./App.tsx", wide);
  await resetModal(app);
  await app.keyboard.press("escape");
  expect(app.shows("id:reset-settings-confirm")).toBe(false);
  expect(app.shows("id:reset-settings")).toBe(true);
  expect(selected(app, "side-This device")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("id:reset-settings")).toBe(false);
  expect(selected(app, "settings")).toBe(true);
});

test("a backdrop press closes a modal without inputs", async () => {
  const app = await openSignedIn("./App.tsx", wide);
  await resetModal(app);
  await app.press("id:close-reset-settings-backdrop", { position: { x: 8, y: 400 } });
  expect(app.shows("id:reset-settings-confirm")).toBe(false);
  expect(app.shows("id:reset-settings")).toBe(true);
});

test("a modal without fields focuses its primary action", async () => {
  const app = await openSignedIn("./App.tsx", wide);
  await app.press("id:settings");
  await app.press("id:Ambient artwork");
  expect(selected(app, "Ambient artwork")).toBe(false);
  await app.press("id:side-This device");
  await app.press("id:reset-settings");
  // Return presses the focused control: Reset settings, not Keep.
  await app.keyboard.press("enter");
  expect(app.shows("id:reset-settings-confirm")).toBe(false);
  await app.press("id:side-Appearance");
  expect(selected(app, "Ambient artwork")).toBe(true);
});

test("a form modal ignores the backdrop, focuses its field, and asks before escape discards a change", async () => {
  const app = await open("./fixtures/overlays.tsx", wide);
  await app.press("id:open-form");
  await app.press("id:close-form-backdrop", { position: { x: 8, y: 8 } });
  expect(app.shows("id:form-name")).toBe(true);
  // Unchanged, Escape closes it at once.
  await app.keyboard.press("escape");
  expect(app.shows("id:form-name")).toBe(false);

  await app.press("id:open-form");
  await app.keyboard.press("a");
  expect(app.value("id:form-name")).toBe("a");
  await app.keyboard.press("escape");
  expect(app.shows("id:discard-changes")).toBe(true);
  expect(app.shows("id:form-name")).toBe(true);
  // Escape again keeps editing.
  await app.keyboard.press("escape");
  expect(app.shows("id:discard-changes")).toBe(false);
  expect(app.value("id:form-name")).toBe("a");
  await app.keyboard.press("escape");
  await app.press("id:discard-confirm");
  expect(app.shows("id:form-name")).toBe(false);
  expect(app.shows("id:open-form")).toBe(true);
});

test("an admin form focuses its first field and asks before escape discards it", async () => {
  const app = await openSignedIn("./App.tsx", {
    ...wide,
    network: network(serverState()),
  });
  await app.press("id:settings");
  await app.press("id:side-Accounts");
  await app.waitFor("id:create-user");
  await app.press("id:create-user");
  // The field takes the focus once the modal has mounted.
  await app.waitFor("id:new-username");
  await app.press("id:close-create-user-backdrop", { position: { x: 8, y: 8 } });
  await app.wait(50);
  await app.keyboard.press("r");
  expect(app.value("id:new-username")).toBe("r");
  await app.keyboard.press("escape");
  expect(app.shows("id:discard-changes")).toBe(true);
  await app.press("id:discard-confirm");
  expect(app.shows("id:new-username")).toBe(false);
  expect(selected(app, "side-Accounts")).toBe(true);
});

test("escape closes now playing without leaving the album", async () => {
  const app = await demo("./App.tsx", wide);
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.press("id:open-now-playing");
  expect(app.shows("id:close-now-playing")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("id:close-now-playing")).toBe(false);
  expect(app.shows("id:album-play")).toBe(true);
});

test("shortcuts open Settings, Search and the keyboard reference, and wait while typing", async () => {
  const app = await openSignedIn("./App.tsx", wide);
  // Only the web driver has a browser Forward command; at launch it cannot
  // move yet. Any other host that takes a picture is the macOS host.
  const browser = await app.forward().then(() => true, () => false);
  const macHost = !browser && (await app.screenshot().then(() => true, () => false));
  await app.keyboard.press("mod+,");
  expect(selected(app, "settings")).toBe(true);
  await app.keyboard.press("shift+/");
  expect(selected(app, "area-Keyboard")).toBe(true);
  expect(app.shows("id:shortcut-Open Settings")).toBe(true);
  expect(
    app.accessibility("id:shortcut-Go to the action of the latest message, such as Undo")?.name,
  ).toBe(
    "Go to the action of the latest message, such as Undo: F6",
  );
  expect(app.accessibility("id:shortcut-Find")?.name).toBe("Find: / or ⌘ F");
  await app.keyboard.press("/");
  expect(selected(app, "search")).toBe(true);
  // The query has the focus: keys type into it, shortcuts included.
  await app.keyboard.press("d");
  await app.keyboard.press("/");
  expect(app.value("id:query")).toBe("d/");
  // macOS's menu bar takes ⌘, from a text field too, as Mac apps do.
  // Elsewhere the menu and the keymap wait while someone types.
  await app.keyboard.press("mod+,");
  expect(selected(app, "search")).toBe(!macHost);
  expect(selected(app, "settings")).toBe(macHost);
});

test("space plays and pauses music while no control has the focus", async () => {
  const app = await demo("./App.tsx", { ...wide, clock: {} });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
  await app.keyboard.press("space");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  await app.keyboard.press("space");
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
  // A space typed into a field stays there; playback goes on.
  await app.keyboard.press("/");
  await app.type("id:query", "a b");
  expect(app.value("id:query")).toBe("a b");
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
});

test("an icon button shows its name after a short hover", async () => {
  const app = await openSignedIn("./App.tsx", { ...wide, clock: {} });
  expect(app.texts()).not.toContain("Settings");
  await app.hover("id:settings");
  await app.clock!.runFor(600);
  expect(app.texts()).toContain("Settings");
});

test("a toast with an action stays ten seconds, F6 reaches it, and a plain toast goes after four", async () => {
  const app = await open("./fixtures/overlays.tsx", { ...wide, clock: {} });
  await app.press("id:notify");
  expect(app.texts()).toContain("Removed from queue");
  expect(app.accessibility("id:toasts")).toBeTruthy();
  await app.press("label:Undo");
  expect(app.texts()).toContain("Undone 1");
  expect(app.shows("id:toast")).toBe(false);

  // An action leaves time to reach it: ten seconds, not four.
  await app.press("id:notify");
  await app.clock!.runFor(9000);
  expect(app.shows("id:toast")).toBe(true);
  await app.clock!.runFor(1200);
  expect(app.shows("id:toast")).toBe(false);

  // F6 moves the focus to Undo, and the focus holds the toast.
  await app.press("id:notify");
  await app.keyboard.press("f6");
  await app.clock!.runFor(15_000);
  expect(app.shows("id:toast")).toBe(true);
  await app.keyboard.press("enter");
  expect(app.texts()).toContain("Undone 2");
  expect(app.shows("id:toast")).toBe(false);

  // The pointer holds it too.
  await app.press("id:notify");
  await app.hover("id:toast");
  await app.clock!.runFor(12_000);
  expect(app.shows("id:toast")).toBe(true);
  await app.hover("id:open-form");
  await app.clock!.runFor(10_200);
  expect(app.shows("id:toast")).toBe(false);

  // A toast without an action goes after four seconds.
  await app.press("id:notify-plain");
  await app.clock!.runFor(3000);
  expect(app.shows("id:toast")).toBe(true);
  await app.clock!.runFor(1200);
  expect(app.shows("id:toast")).toBe(false);

  await app.press("id:notify");
  await app.press("label:Dismiss notification");
  expect(app.shows("id:toast")).toBe(false);
});
