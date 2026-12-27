// The first start: a server without a library, for its owner and for a guest.
import { expect } from "nsh/test";
import { serverAction, serverApp, serverTest } from "../support/server";

serverTest("the owner of an empty server is led to adding a library", async () => {
  await serverAction("empty_server");
  const app = await serverApp(undefined, { account: "admin" });
  await app.waitFor("text:Add your first library", { timeout: 15000 });
  for (
    const [tab, text] of [
      ["Movies", "No movies yet"],
      ["TV", "No TV shows yet"],
      ["Music", "No music yet"],
      ["Books", "No books yet"],
    ]
  ) {
    await app.press("id:tab-" + tab);
    await app.waitFor("text:" + text, { timeout: 10000 });
    expect(app.texts().join(" ")).not.toContain("server owner");
    expect(app.texts()).not.toContain("Every title is started");
    expect(app.texts()).not.toContain("Not enough music for this mix yet");
  }
  await app.press("label:Open Libraries");
  await app.waitFor("id:add-library", { timeout: 10000 });
}, 60000);

serverTest("a guest of an empty server learns whom to ask", async () => {
  await serverAction("empty_server");
  const app = await serverApp();
  await app.waitFor("text:No shared libraries", { timeout: 15000 });
  await app.press("id:tab-Movies");
  await app.waitFor("text:No movies shared with you", { timeout: 10000 });
  expect(app.texts()).toContain("Ask the server owner to share a library with movies.");
}, 60000);
