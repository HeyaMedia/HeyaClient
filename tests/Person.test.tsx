// The page of an actor, with what the server knows beyond the credits.
import { expect, open, test } from "nsh/test";
import type { Schema } from "../api/client";
import { browseNetwork } from "../fixtures/browse";
import { origin, signedInStorage } from "../fixtures/server";

const mira = "00000000-0000-4000-8000-000000000009";

test("a photo names its source when the source asks for it", async () => {
  const network = browseNetwork({
    libraries: [{ id: "films", name: "Films", kind: "movies", roots: 1 }],
    items: [{
      id: "a",
      title: "Harbor",
      year: 2010,
      kind: "movie",
      library_id: "films",
      children: 0,
      playable: true,
      details: { cast: [{ person: mira, name: "Mira Holt", character: "Ada" }] },
    }],
  }, (r) => {
    if (new URL(r.url).pathname !== "/v1/people/" + mira) return undefined;
    const body: Partial<Schema["Person"]> = {
      state: "ready",
      name: "Mira Holt",
      biography: "Mira Holt acts.",
      photo: "/v1/people/" + mira + "/photos/one",
      photo_credit: { label: "TVmaze", url: "https://www.tvmaze.com/people/123" },
      photos: [],
      known_for: [],
      also_known_as: [],
      links: [],
    };
    return { body };
  });
  network["GET " + origin + "/v1/people/" + mira + "/photos/*"] = () => ({ status: 404 });
  const app = await open("../App.tsx", {
    width: 1360,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  await app.press("id:tab-Movies");
  await app.waitFor("text:Harbor");
  await app.press("text:Harbor");
  await app.waitFor("text:Mira Holt");
  await app.press("text:Mira Holt");
  await app.waitFor("id:person-photo-credit");
  expect(app.texts()).toContain("Photo: TVmaze");
});
