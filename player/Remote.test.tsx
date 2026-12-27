import { expect, open, test } from "nsh/test";

test("the queue moves to the device that is picked, which takes over", async () => {
  const app = await open("../tests/support/devices.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
  });
  expect(app.shows("Plays here")).toBe(true);
  await app.press("id:devices");
  expect(app.accessibility("id:device-this")?.selected).toBe(true);
  await app.press("id:device-00000000-0000-4000-8000-000000000002");
  // This device keeps playing until the other one does.
  expect(app.shows("Plays here")).toBe(true);
  await app.press("id:other-plays");
  await app.waitFor("Silent here");
  expect(app.texts()).toContain("Playing on Living room");
});
