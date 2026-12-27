// New versions of the desktop app, in Settings and in the top bar.
import { expect, open, test } from "nsh/test";
import { changes } from "../shell/updates";

async function start(button: string) {
  const app = await open("./support/UpdatesApp.tsx", { width: 720, height: 860 });
  await app.press("text:" + button);
  return app;
}

test("the app finds and loads a version by itself, and changes on a click", async () => {
  const app = await start("Start");
  await app.waitFor("text:Calls: check, download, wait");
  expect(app.shows("Version 9.0.0 is ready. It opens with the next start of Heya.")).toBe(true);
  expect(app.shows("Plays in the browser.")).toBe(true);
  expect(app.shows("Told in the bar")).toBe(true);
  await app.press("id:update-restart");
  await app.waitFor("text:Calls: check, download, wait, restart");
});

test("with the switch off it only looks when asked, and loads on a click", async () => {
  const app = await start("Start switched off");
  await new Promise((done) => setTimeout(done, 60));
  expect(app.shows("Calls: check")).toBe(false);
  await app.press("id:update-check");
  await app.waitFor("text:Version 9.0.0 is available.");
  expect(app.shows("Calls: check")).toBe(true);
  expect(app.shows("Nothing in the bar")).toBe(true);
  await app.press("id:update-load");
  await app.waitFor("text:Calls: check, download, wait");
});

test("a package of the system only gets the notice", async () => {
  const app = await start("Start in a package");
  await app.waitFor("id:update-page");
  expect(app.shows("Calls: check")).toBe(true);
  expect(app.shows("Told in the bar")).toBe(true);
});

test("a failed check is told only to the person who asked", async () => {
  const app = await start("Start broken");
  await app.waitFor("text:Calls: check");
  expect(app.shows("New versions come from Heya's releases on GitHub.")).toBe(true);
  await app.press("id:update-check");
  await app.waitFor("text:Could not look for a new version. The signature is not valid.");
  expect(app.shows("Nothing in the bar")).toBe(true);
});

test("the changelog becomes headings and entries", () => {
  expect(changes("### Music\n\n- Plays in the **browser**.\n- A long entry\n  goes on.\n")).toEqual(
    [
      { heading: true, text: "Music" },
      { heading: false, text: "Plays in the browser." },
      { heading: false, text: "A long entry goes on." },
    ],
  );
});
