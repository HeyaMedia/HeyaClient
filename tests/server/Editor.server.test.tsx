// The metadata editor against the server's own routes.
import { seededItem, serverApp, serverTest } from "../support/server";
import { choose } from "../support/menu";
import { openArea } from "../support/settings";

const slow = { timeout: 15000 };

serverTest("a show is found, renamed and put back in the metadata editor", async () => {
  const app = await serverApp("./App.tsx", { platform: "macos", account: "admin" });
  const series = seededItem("severance");
  const row = (id: string) => app.accessibility("id:tree-" + id)?.name ?? "";
  await app.waitFor("id:settings", slow);
  await app.press("id:settings");
  await openArea(app, "Metadata editor", 15000);
  await app.waitFor("id:editor-search", slow);
  await app.press("id:editor-library");
  await choose(app, "Shows");
  await app.waitFor("id:tree-" + series, slow);
  await app.type("id:editor-search", "Severance");
  await app.waitFor("text:1 found", slow);
  await app.press("id:tree-" + series);
  await app.waitFor("id:edit-title", slow);

  // The files of a show are counted by season, those of an episode one by one.
  await app.press("id:edit-tab-files");
  await app.waitFor("id:files-move", slow);
  await app.press("id:edit-tab-artwork");
  await app.waitFor("id:artwork-slot-poster", slow);
  await app.press("id:edit-tab-details");
  await app.waitFor("id:edit-title", slow);

  // A changed name marks the row, and the catalog's name comes back.
  await app.type("id:edit-title", " again");
  await app.press("id:save-edit");
  await app.waitFor("id:reset-title", slow);
  await app.waitUntil(() => row(series).includes("Changed by hand"), slow);
  await app.press("id:reset-title");
  await app.press("id:save-edit");
  await app.waitUntil(() => !app.shows("id:reset-title"), slow);
  await app.waitUntil(() => !row(series).includes("Changed by hand"), slow);

  // Filters ask the server too.
  await app.press("id:editor-filter");
  await choose(app, "Changed by hand");
  await app.waitFor("text:0 found", slow);
});
