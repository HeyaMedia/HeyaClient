import { expect, open, test } from "nsh/test";
import type { Answer } from "../api/facts";
import { actor, album, awards, labelId, list, placeId, records, writerId } from "../fixtures/facts";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { household, openAlbum, playAnswer } from "./support/music";

async function launch(phone = false, language = "en", fontScale = 1) {
  const catalog = household();
  let seriesReads = 0;
  let firstPlaceRead = true;
  catalog.queues = {
    ...catalog.queues,
    ["radio:label:" + labelId]: ["s2"],
    ["radio:place:" + placeId]: [],
    "radio:covers:owned": ["s2"],
  };
  catalog.music = {
    al1: {
      editions: [],
      credits: [],
      tracks: {
        s1: {
          isrcs: [],
          works: [],
          credits: [{
            id: "one",
            ordinal: 0,
            role: "producer",
            name: "Dale Bay",
            label: "Producer",
            scope: "track",
            source: "local",
          }],
        },
      },
    },
  };
  catalog.items.find((item) => item.id === "f2")!.details = {
    cast: [{ person: actor.item, name: actor.name, character: "Paz" }],
  };
  return await open("../App.tsx", {
    width: phone ? 390 : 1540,
    height: phone ? 844 : 1200,
    platform: phone ? "ios" : "macos",
    storage: { ...signedInStorage, "heya.language": language },
    fontScale,
    reducedMotion: true,
    modules: { "heya-native": { "Audio.available": true, "Audio.milkdropPresets": [] } },
    network: browseNetwork(catalog, (r) => {
      const url = new URL(r.url);
      const match = /^\/v1\/(items|people)\/([^/]+)\/facts$/.exec(url.pathname);
      if (match?.[2] === "t1") {
        const body: Answer = seriesReads++ === 0
          ? { state: "pending", retry_after: 1, soundtracks: list(album) }
          : { state: "ready", soundtracks: list(album), awards };
        return { body };
      }
      if (match && records[match[2]]) return { body: records[match[2]] };
      if (url.pathname === "/v1/items" && url.searchParams.get("fact") === "place:" + placeId) {
        if (firstPlaceRead) {
          firstPlaceRead = false;
          return { status: 503, body: { code: "server_error" } };
        }
        const id = url.searchParams.get("offset") === "0" ? "s1" : "s2";
        return { body: catalog.items.filter((item) => item.id === id) };
      }
      if (url.pathname === "/v1/items" && url.searchParams.get("fact") === "covers:owned") {
        return { body: catalog.items.filter((item) => item.id === "s2") };
      }
      if (url.pathname === "/v1/items" && url.searchParams.get("fact") === "label:" + labelId) {
        return { body: catalog.items.filter((item) => item.id === "al1") };
      }
      if (
        url.pathname === "/v1/items" &&
        url.searchParams.get("fact") === "person:" + writerId + ":composer"
      ) {
        return { body: catalog.items.filter((item) => item.id === "s2") };
      }
      return playAnswer(catalog, r);
    }),
  });
}

test("a movie links to an album and back, including label results", async () => {
  const app = await launch();
  await app.waitFor("id:tab-Movies");
  await app.press("id:tab-Movies");
  await app.waitFor("id:recent-f2");
  await app.press("id:recent-f2");
  await app.waitFor("id:fact-soundtracks-0-0");
  expect(app.texts()).toContain("Film register · CC0");
  expect(app.shows("id:fact-filmed_in")).toBe(false);
  expect(app.shows("id:fact-based_on-0-0")).toBe(false);
  expect(app.texts()).toContain("A Paper Moon");
  expect(app.texts()).toContain("Won 3 Oscars, 11 nominations");
  expect(app.shows("id:fact-awards-0-0")).toBe(false);
  await app.press("id:fact-soundtracks-0-0");
  await app.waitFor("id:album-play");
  await app.waitFor("id:fact-labels-0-0");
  expect(app.layout("id:fact-labels")!.x > app.layout("id:track-more-a1/al1/s1")!.x).toBe(true);
  await app.waitFor("id:album-printed-credits");
  await app.press("id:album-printed-credits");
  await app.waitFor("id:album-credits");
  expect(app.texts()).toContain("track 1");
  await app.press("id:fact-labels-0-0");
  await app.waitFor("id:fact-labels-0-0-held-0");
  await app.press("id:fact-credit-composer");
  await app.press("id:fact-credit-composer-0-0");
  await app.waitFor("id:fact-credit-composer-0-0-held-0-play");
  await app.waitFor("id:fact-credit-composer-0-0-held-radio");
  await app.press("id:fact-place-mixed");
  expect(app.texts()).toContain("Pier Studio");
  await app.press("id:fact-soundtrack_of-0-0");
  await app.waitFor("id:fact-awards");
});

test("awards open the person and their credited movie", async () => {
  const app = await launch();
  await app.waitFor("id:tab-Movies");
  await app.press("id:tab-Movies");
  await app.waitFor("id:recent-f2");
  await app.press("id:recent-f2");
  await app.waitFor("id:fact-awards");
  await app.press("id:fact-awards");
  await app.press("id:fact-awards-0-0");
  await app.waitUntil(() =>
    app.requests().some((r) => new URL(r.url).pathname === "/v1/people/" + actor.item + "/facts")
  );
  await app.waitFor("id:fact-awards");
  expect(app.layout("id:fact-awards")!.x > 800).toBe(true);
  await app.press("id:fact-awards");
  await app.waitFor("id:fact-awards-0-0");
  await app.press("id:fact-awards-0-0");
  await app.waitFor("id:fact-orders");
  await app.press("id:fact-orders");
  await app.waitFor("id:fact-orders-0-1");
  expect(app.texts()).toContain("Part 2");
  await app.press("id:fact-orders-0-1");
  await app.waitUntil(() =>
    app.requests().some((r) => new URL(r.url).pathname === "/v1/items/f1/facts")
  );
  await app.waitUntil(() => !app.shows("id:fact-orders"));
  expect(app.texts()).toContain("Harbor Lights");
});

test("phone facts open one line at a time and song details link back to the artist", async () => {
  const app = await launch(true);
  await openAlbum(app);
  await app.waitFor("id:fact-labels");
  expect(app.shows("id:fact-labels-0-0")).toBe(false);
  await app.press("id:fact-labels");
  await app.waitFor("id:fact-labels-0-0");
  await app.press("id:track-more-a1/al1/s1");
  await app.press("Song details");
  await app.waitFor("id:fact-covers");
  expect(app.shows("id:fact-covers-0-0")).toBe(false);
  await app.press("id:fact-covers");
  await app.waitFor("id:fact-covers-0-0-play");
  await app.press("id:fact-covers-0-0-by-0");
  await app.waitFor("id:artist-details");
  expect(app.shows("id:fact-members")).toBe(false);
  await app.press("id:artist-details");
  await app.waitFor("id:fact-members");
  expect(app.shows("id:track-details-close")).toBe(false);
  await app.press("id:fact-members");
  expect(app.texts()).toContain("2012–2017 · Drums");
});

test("long lists stay folded and only owned songs offer playback", async () => {
  const app = await launch();
  await openAlbum(app);
  await app.press("id:track-more-a1/al1/s1");
  await app.press("Song details");
  await app.waitFor("id:fact-versions");
  expect(app.texts()).toContain("50 of 128");
  expect(app.shows("Version 50")).toBe(false);
  await app.press("id:fact-versions");
  expect(app.texts()).toContain("Version 50");
  expect(app.shows("id:fact-versions-0-0-play")).toBe(false);
  await app.press("id:fact-covers-0-0-play");
  await app.waitUntil(() =>
    app.requests().some((r) =>
      new URL(r.url).pathname === "/v1/play/audio" && r.body?.includes("s2")
    )
  );
});

test("a series shows the soundtrack while it waits for awards on a tablet", async () => {
  const app = await launch();
  await app.waitFor("id:tab-TV");
  await app.setViewport(820, 1180);
  await app.press("id:tab-TV");
  await app.waitFor("id:recent-t1");
  await app.press("id:recent-t1");
  await app.waitFor("id:fact-soundtracks-0-0");
  expect(app.shows("id:fact-awards")).toBe(false);
  await app.setViewport(1180, 820);
  await app.waitFor("id:fact-awards");
  expect(app.shows("id:fact-soundtracks-0-0")).toBe(true);
});

test("a link in song information leaves both sheets of the phone player", async () => {
  const app = await launch(true);
  await openAlbum(app);
  await app.press("id:album-play");
  await app.waitFor("id:open-now-playing");
  await app.press("id:open-now-playing");
  await app.waitFor("id:track-info");
  await app.press("id:track-info");
  await app.waitFor("id:fact-credit-performer");
  await app.press("id:fact-credit-performer");
  await app.press("id:fact-credit-performer-0-0");
  await app.waitFor("id:artist-details");
  expect(app.shows("id:fact-members")).toBe(false);
  await app.press("id:artist-details");
  await app.waitFor("id:fact-members");
  await app.waitUntil(() => !app.shows("id:phone-player"));
  expect(app.shows("id:track-info-panel")).toBe(false);
});

test("a place retries a failed library list and offers the remaining songs", async () => {
  const app = await launch();
  await openAlbum(app);
  await app.waitFor("id:fact-place-mixed");
  await app.press("id:fact-place-mixed");
  const place = "id:fact-place-mixed-0-0";
  await app.press(place);
  const more = place + "-held-more";
  await app.waitFor(more);
  expect(app.accessibility(more)?.name).toBe("Try again");
  await app.press(more);
  await app.waitFor(place + "-held-0-play");
  expect(app.accessibility(more)?.name).toBe("Show more");
  await app.press(more);
  await app.waitFor(place + "-held-1-play");
  expect(app.shows(more)).toBe(false);
});

test("translated awards and their links fit a narrow phone with larger text", async () => {
  const app = await launch(true, "da", 1.2);
  await app.setViewport(360, 780);
  await app.waitFor("id:open-menu");
  await app.press("id:open-menu");
  await app.waitFor("id:menu-Movies");
  await app.press("id:menu-Movies");
  await app.waitFor("id:recent-f2");
  await app.press("id:recent-f2");
  await app.waitFor("id:fact-awards");
  expect(app.texts()).toContain("Vandt 3 Oscars, 11 nomineringer");
  await app.press("id:fact-awards");
  await app.waitFor("id:fact-awards-0-0");
  for (const id of ["fact-awards", "fact-awards-0-0", "fact-soundtracks"]) {
    const bounds = app.layout("id:" + id)!;
    expect(bounds.height >= 44 && bounds.x >= 0 && bounds.width + bounds.x <= 360).toBe(true);
  }
});

test("a desktop label starts fact radio with the same filter as its list", async () => {
  const app = await launch();
  await openAlbum(app);
  const label = "id:fact-labels-0-0";
  await app.waitFor(label);
  await app.press(label);
  const radio = label + "-held-radio";
  await app.waitFor(radio);
  expect(app.accessibility(radio)?.name).toBe("Play a radio of this");
  await app.press(radio);
  await app.waitUntil(() =>
    app.requests().some((r) =>
      new URL(r.url).pathname === "/v1/play/audio" && r.body?.includes("s2")
    )
  );
  expectRadio(app, "label:" + labelId);
});

test("an empty radio from a studio keeps the song on a phone", async () => {
  const app = await launch(true);
  await openAlbum(app);
  await app.press("id:album-play");
  const audio = () => app.requests().filter((r) => new URL(r.url).pathname === "/v1/play/audio");
  await app.waitUntil(() => audio().length === 1);
  await app.press("id:fact-place-mixed");
  const studio = "id:fact-place-mixed-0-0";
  await app.press(studio);
  const radio = studio + "-held-radio";
  await app.waitFor(studio + "-held-more");
  expect(app.shows(radio)).toBe(false);
  await app.press(studio + "-held-more");
  await app.waitFor(radio);
  expect(app.layout(radio)!.height >= 44).toBe(true);
  await app.press(radio);
  await app.waitFor("There is nothing to play here yet.");
  expectRadio(app, "place:" + placeId);
  expect(audio().length).toBe(1);
});

test("the covers list plays radio from covers of songs you own", async () => {
  const app = await launch();
  await app.waitFor("id:tab-Music");
  await app.press("id:tab-Music");
  await app.press("id:side-Stations");
  await app.press("id:owned-covers");
  const radio = "id:owned-covers-held-radio";
  await app.waitFor(radio);
  await app.press(radio);
  await app.waitUntil(() =>
    app.requests().some((r) =>
      new URL(r.url).pathname === "/v1/play/audio" && r.body?.includes("s2")
    )
  );
  expectRadio(app, "covers:owned");
});

function expectRadio(app: Awaited<ReturnType<typeof launch>>, fact: string) {
  const asks = app.requests().filter((r) => new URL(r.url).pathname === "/v1/music/queue");
  expect(asks.length).toBe(1);
  const query = new URL(asks[0].url).searchParams;
  expect(query.get("mix")).toBe("radio");
  expect(query.get("fact")).toBe(fact);
  expect(query.get("seed_id")).toBe(null);
  expect(query.get("seed_ids")).toBe(null);
}
