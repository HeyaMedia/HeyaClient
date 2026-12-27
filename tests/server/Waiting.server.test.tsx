// Pages that wait for a server that does not answer, and the way out.
import { expect } from "nsh/test";
import { serverApp, serverTest, setFaults } from "../support/server";

serverTest("a page says that it waits, and asks again on request", async () => {
  const app = await serverApp();
  await app.waitFor("id:tab-Movies", { timeout: 15000 });
  for (const presses of [["id:tab-Movies"], ["id:tab-Music", "id:side-Albums"]]) {
    await setFaults({ path: "/v1/browse*", stall: true });
    for (const press of presses) await app.press(press);
    expect(app.shows("id:browse-late")).toBe(false);
    await app.waitFor("id:browse-late", { timeout: 14000 });
    await setFaults();
    await app.press("id:browse-late-retry");
    await app.waitUntil(() => !app.shows("id:browse-late"), { timeout: 8000 });
  }
}, 60000);
