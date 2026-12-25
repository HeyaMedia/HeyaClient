import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const wide = { width: 1360, height: 900 };

async function playbackSettings(app: Awaited<ReturnType<typeof open>>) {
  await app.waitFor("id:settings");
  await app.press("id:settings");
  await app.press("id:side-Playback");
  await app.waitFor("id:subtitle-style-Box");
}

test("subtitle style follows the account independently of subtitle size", async () => {
  const shared: Catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [],
    profile: { preferences: { subtitleSize: "Large", subtitleStyle: "None" } },
  };
  const device = () =>
    open("../App.tsx", {
      ...wide,
      storage: signedInStorage,
      network: browseNetwork(shared),
    });
  const first = await device();
  await playbackSettings(first);
  await first.waitUntil(() => first.accessibility("id:subtitle-style-None")?.selected === true);
  await first.press("id:subtitle-style-Outline");
  await first.waitUntil(() => shared.profile?.preferences?.subtitleStyle === "Outline");
  expect(shared.profile?.preferences?.subtitleSize).toBe("Large");
  first.dispose();

  const second = await device();
  await playbackSettings(second);
  await second.waitUntil(() => second.accessibility("id:subtitle-size-Large")?.selected === true);
  expect(second.accessibility("id:subtitle-style-Outline")?.selected).toBe(true);
  expect(second.requests().some((r) => r.method === "PATCH")).toBe(false);
});

test("subtitle style changes in the open player menu and persists in fixtures", async () => {
  const app = await open("../App.tsx", { ...wide, storage: { "heya.mode": "fixtures" } });
  await playbackSettings(app);
  await app.press("id:subtitle-style-None");
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.press("Dune: Part Two", { position: { x: 12, y: 12 } });
  await app.waitFor("label:Play");
  await app.press("label:Play");
  await app.waitFor("id:captions");
  await app.press("id:captions");
  await app.waitFor("id:subtitle-style-None");
  expect(app.accessibility("id:subtitle-style-None")?.selected).toBe(true);
  await app.press("id:subtitle-size-Large");
  for (const style of ["Outline", "None", "Box"]) {
    const id = "id:subtitle-style-" + style;
    await app.press(id);
    await app.waitUntil(() => app.accessibility(id)?.selected === true);
    expect(app.accessibility("id:subtitle-size-Large")?.selected).toBe(true);
  }
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:subtitle-style-Box"));
  await app.waitUntil(() =>
    JSON.parse(app.storage()["heya.settings"] ?? "{}").subtitleStyle === "Box"
  );
});

test("subtitles have an outline until another style is chosen", async () => {
  const account: Catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [],
    profile: { preferences: { subtitleSize: "Large" } },
  };
  const app = await open("../App.tsx", {
    ...wide,
    storage: signedInStorage,
    network: browseNetwork(account),
  });
  await playbackSettings(app);
  await app.waitUntil(() => app.accessibility("id:subtitle-size-Large")?.selected === true);
  expect(app.accessibility("id:subtitle-style-Outline")?.selected).toBe(true);
  // The default is not a choice, so nothing of it goes to the account.
  expect(account.profile?.preferences?.subtitleStyle).toBe(undefined);
  expect(app.requests().some((r) => r.method === "PATCH")).toBe(false);
});
