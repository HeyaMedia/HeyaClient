import { expect, open, test } from "./fixtures/launch";

const fake = "heya-native/media-session";

async function openAlbum(manualClock = false) {
  const app = await open("./App.tsx", {
    width: 1360,
    height: 890,
    platform: "macos",
    clock: manualClock ? {} : undefined,
  });
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  return app;
}

test("the system session mirrors music and routes remote next and seek", async () => {
  const app = await openAlbum(true);
  if (await app.screenshot().then(() => true, () => false)) {
    console.log(
      "Skipping remote media session checks because app.fake() requires the headless harness.",
    );
    return;
  }
  const info = () => app.fake(fake, "info");
  expect(await info()).toBe(null);
  await app.press("id:album-play");
  expect(await info()).toEqual({
    title: "Nukegara",
    artist: "Ado",
    album: "Zanmu",
    paused: false,
    position: 0,
    duration: 188,
  });

  await app.press("id:play-pause");
  expect((await info() as { paused: boolean }).paused).toBe(true);
  await app.fake(fake, "next");
  expect(app.texts()).toContain("missing");
  expect((await info() as { title: string }).title).toBe("missing");

  await app.press("id:play-pause");
  await app.fake(fake, "seek", [42]);
  expect(app.texts()).toContain("0:42");
  expect((await info() as { position: number }).position).toBe(0);
  await app.wait(1000);
  expect((await info() as { position: number }).position).toBe(42);
  await app.press("id:stop");
  expect(await info()).toBe(null);
});

test("the system session names a station once and does not seek in it", async () => {
  const app = await open("./App.tsx", { width: 1360, height: 890, platform: "macos" });
  if (await app.screenshot().then(() => true, () => false)) return;
  await app.press("id:tab-Radio");
  await app.press("text:Groove Salad >> nth=0");
  expect(await app.fake(fake, "info")).toEqual({
    title: "Groove Salad",
    artist: "Ambient  ·  United States",
    album: "Groove Salad",
    paused: false,
    position: 0,
    duration: null,
  });
  await app.press("id:stop");
  expect(await app.fake(fake, "info")).toBe(null);
});

test("the system session host starts, pauses, and clears a fixture track", async () => {
  const app = await openAlbum();
  await app.press("id:album-play");
  expect(app.accessibility("id:play-pause")?.name).toBe("Pause");
  await app.press("id:play-pause");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
  await app.press("id:stop");
  expect(app.shows("id:stop")).toBe(false);
});
