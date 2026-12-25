import { expect, test } from "nsh/test";
import { openMusic, playAlbum } from "./testing/music";

const fake = "heya-native/media-session";

test("the system session mirrors music and routes remote next and seek", async () => {
  const app = await openMusic({ clock: {} });
  if (await app.screenshot().then(() => true, () => false)) {
    console.log(
      "Skipping remote media session checks because app.fake() requires the headless harness.",
    );
    return;
  }
  const info = () => app.fake(fake, "info");
  expect(await info()).toBe(null);
  await playAlbum(app);
  expect(await info()).toEqual({
    title: "First Light",
    artist: "The Lanterns",
    album: "Long Evening",
    paused: false,
    position: 0,
    duration: 188,
  });

  await app.press("id:play-pause");
  expect((await info() as { paused: boolean }).paused).toBe(true);
  await app.fake(fake, "next");
  await app.waitFor("text:Harbor Bells >> nth=0");
  expect((await info() as { title: string }).title).toBe("Harbor Bells");

  await app.press("id:play-pause");
  await app.fake(fake, "seek", [42]);
  expect(app.texts()).toContain("0:42");
  expect((await info() as { position: number }).position).toBe(0);
  await app.wait(1000);
  expect((await info() as { position: number }).position).toBe(42);
  await app.press("id:stop");
  expect(await info()).toBe(null);
});
