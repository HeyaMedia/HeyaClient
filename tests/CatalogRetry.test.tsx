import { expect, open, test } from "nsh/test";
import { browseNetwork } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

test("the library opens by itself when the server is back", async () => {
  const network = browseNetwork({
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [
      { id: "m", kind: "movie", title: "Back again", library_id: "l", children: 0, playable: true },
    ],
  });
  const get = network["GET " + origin + "/*"];
  let down = true;
  let asked = 0;
  network["GET " + origin + "/*"] = (r) => {
    if (new URL(r.url).pathname === "/v1/browse") asked++;
    return down ? { status: 503, body: {} } : get(r);
  };
  const app = await open("../App.tsx", {
    width: 1400,
    height: 920,
    storage: signedInStorage,
    network,
  });
  await app.waitFor("id:catalog-retry", { timeout: 5000 });
  expect(app.texts()).toContain("Heya keeps trying until the server answers.");
  await app.waitUntil(() => asked > 1, { timeout: 8000 });
  expect(app.shows("id:catalog-retry")).toBe(true);
  down = false;
  await app.waitFor("id:catalog-retry", { state: "gone", timeout: 12000 });
  await app.waitUntil(() => app.texts().includes("Back again"), { timeout: 5000 });
});
