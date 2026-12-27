// A selection in a list that loads only what it shows.
import { expect } from "nsh/test";
import { serverApp, serverTest } from "../support/server";

serverTest("a range reads the songs that the list has not loaded, in their order", async () => {
  const app = await serverApp("./fixtures/selection.tsx");
  await app.waitFor("text:93 songs");
  await app.press("id:second");
  await app.press("id:near");
  // The first press outside the selection mode only sets the start.
  await app.waitFor("text:4 selected");
  const read = () => app.requests().filter((r) => r.url.includes("/v1/browse?")).length;
  const before = read();
  await app.press("id:far");
  await app.waitFor("text:92 selected");
  expect(app.texts()).toContain("In order");
  expect(read()).toBe(before + 1);
  // Too many songs are refused before anything is read.
  await app.press("id:selection-clear");
  await app.press("id:second");
  await app.press("id:library");
  await app.press("id:far");
  await app.waitFor("text:That is 367,427 songs. Select up to 1,000 at a time.");
  await app.press("id:all");
  await app.waitFor("text:This list has 367,335 songs. Heya selects all of up to 10,000.");
  expect(read()).toBe(before + 1);
});
