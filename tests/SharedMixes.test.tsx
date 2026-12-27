// A mix for two people, and a playlist that changes on chosen days.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const slow = { timeout: 8000 };
const mix = {
  id: "moment",
  mix: "made",
  kind: "moment",
  title: "Metal this evening",
  description: "",
  available: true,
  drawing: false,
  covers: [],
};
const ada = { id: "ada", name: "Ada" };
const catalog = (more: Partial<Catalog> = {}): Catalog => ({
  libraries: [{ id: "s", name: "Music", kind: "music", roots: 1 }],
  items: [
    { id: "ar", library_id: "s", kind: "artist", title: "Nightwish", children: 1 },
    { id: "al", library_id: "s", kind: "album", title: "Once", parent_id: "ar", children: 1 },
    { id: "t1", library_id: "s", kind: "track", title: "Nemo", parent_id: "al", children: 0 },
  ],
  mixes: [mix as never],
  ...more,
});
async function music(of: Catalog) {
  const app = await open("../App.tsx", {
    width: 1440,
    height: 1100,
    storage: { ...signedInStorage, "heya.sidebar.closed": '{"Your library":false}' },
    network: browseNetwork(of),
  });
  await app.waitFor("id:tab-Music", slow);
  await app.press("id:tab-Music");
  return app;
}

test("two people share a mix after both agreed, and either can end it", async () => {
  const of = catalog({ blends: { blends: [], people: [ada] } });
  const app = await music(of);
  await app.waitFor("id:blend-open", slow);
  await app.press("id:blend-open");
  await app.press("id:blend-ask-ada");
  await app.waitFor("text:Has not answered yet", slow);
  expect(app.shows("id:blend-open-ada")).toBe(false);
  await app.press("id:blend-end-ada");
  await app.waitFor("id:blend-ask-ada", slow);
});

test("a question from somebody shows on the button, and the mix opens once agreed", async () => {
  const of = catalog({
    blends: { blends: [{ id: "b", with: ada, state: "waiting", mix_id: "blend-b" }], people: [] },
  });
  const app = await music(of);
  await app.waitFor("text:Ada wants to share a mix", slow);
  await app.press("id:blend-open");
  // The server draws the mix as soon as both agree.
  of.mixes = [
    ...of.mixes!,
    { ...mix, id: "blend-b", kind: "blend", title: "You and Ada" } as never,
  ];
  await app.press("id:blend-agree-ada");
  await app.waitFor("id:blend-open-ada", slow);
  expect(app.shows("text:You share a mix")).toBe(true);
  await app.press("id:blend-open-ada");
  await app.waitFor("text:MIX  ·  SHARED", slow);
});

test("an older server has no shared mixes", async () => {
  const app = await music(catalog());
  await app.waitFor("id:new-mixes", slow);
  await app.wait(300);
  expect(app.shows("id:blend-open")).toBe(false);
});

test("a playlist draws from several sources and changes on the chosen days", async () => {
  const app = await music(catalog({ lists: { "smart:rules": ["t1"] } }));
  const sent = () =>
    app.requests().map((r) => new URL(r.url)).filter((u) =>
      u.pathname === "/v1/browse" && u.searchParams.get("rules")
    ).map((u) => JSON.parse(u.searchParams.get("rules")!));
  await app.press("id:side-Playlists");
  await app.press("id:new-smart-playlist");
  await app.press("id:smart-start-monday");
  await app.waitFor("id:smart-copy", slow);
  const shares = {
    favorites: 40,
    not_heard_lately: 30,
    near_taste: 30,
    never_played: 0,
    new_in_library: 0,
  };
  expect(sent().at(-1)).toEqual({ match: "all", rules: [], mix: { shares, days: [1] }, limit: 50 });
  expect(app.shows("text:about 20 songs")).toBe(true);
  expect(app.shows("id:smart-sort")).toBe(false);
  await app.press("id:share-more-never_played");
  await app.press("id:mix-day-5");
  await app.waitUntil(() => sent().at(-1).mix.days.length === 2, slow);
  expect(sent().at(-1).mix).toEqual({ shares: { ...shares, never_played: 10 }, days: [1, 5] });
  // Without a day the server cannot take it.
  await app.press("id:mix-day-1");
  await app.press("id:mix-day-5");
  await app.waitFor("text:Choose at least one day.");
  expect(app.accessibility("id:smart-save")?.disabled).toBe(true);
});
